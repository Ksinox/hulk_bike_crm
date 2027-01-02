import type { FastifyInstance } from "fastify";
import { and, ne, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import { activityLog, saleDeals, buyoutDeals, serviceOrders, rentals, damageReports, debtors } from "../db/schema.js";
import { categoryCondition, dealSection, journalLinks, journalQuery, journalSubject } from "../services/journal.js";
import { paymentPeriods } from "../services/paymentPeriods.js";
import { saleInJournal } from "../services/journalSale.js";
import { isDirectorSession } from "./approvals.js";

type LogRow = typeof activityLog.$inferSelect;

// Для прежних операций используем только однозначную связь с проведённым
// платежом. Не меняем историю и не выдаём менеджеру снимки отката.


// Запрос и решение могут оказаться на разных страницах или вне выбранного
// периода. Показываем оба в деталях без подмены выдачи самого фильтра.
async function enrich(rows: LogRow[], director:boolean) {
  if(!rows.length) return [];
  const ids = sql.join(rows.map(r=>sql`${r.id}::bigint`),sql`,`);
  const result = await db.execute<{id:number; links:Record<string,unknown>}>(sql`
    select l.id, jsonb_strip_nulls(jsonb_build_object(
      'rentalId',l.rental_id,'clientId',l.client_id,'dealId',l.sale_id,'buyoutId',l.buyout_id,
      'debtorId',l.debtor_id,'caseNumber',l.case_number,'reportId',l.report_id,
      'receipt',case when l.receipt_id is not null and l.client_id is not null then (
        select jsonb_agg(jsonb_build_object('id',p.id,'caseNumber',d.case_number,
          'amount',p.meta->'amount','cash',p.meta->'cash','transfer',p.meta->'transfer') order by p.id)
        from activity_log p join debtors d on p.entity_id=d.id and d.client_id=l.client_id
        where p.entity='debtor' and p.action='payment_received'
          and p.meta->>'receiptId'=l.receipt_id and jsonb_typeof(p.meta->'amount')='number'
        having count(*)>1
      ) end,
      'initialPayment',case when l.entity='buyout' and l.action='signed' then (
        select jsonb_build_object('amount',max(p.amount),'cash',max(p.cash_amount),
          'transfer',max(p.transfer_amount),'depositSpent',max(p.deposit_spent))
        from buyout_payments p where p.deal_id=l.buyout_id and p.kind='down_payment' and p.amount>0
        having count(*)=1
      ) end,
      'approval',case when l.entity='approval' then (
        select jsonb_agg(jsonb_build_object('id',p.id,'action',p.action,'userName',p.user_name,
          'userRole',p.user_role,'createdAt',p.created_at) order by p.created_at,p.id)
        from activity_log p where p.entity='approval' and p.entity_id=l.entity_id
      ) end
    )) links from (${journalLinks(sql`a.id in (${ids})`)}) l
  `);
  const byId = new Map(result.map(r=>[Number(r.id),r.links]));
  return (await paymentPeriods(rows)).map(item=>{
    const links=byId.get(item.id);
    if (item.entity==="sale_deal" || item.entity==="sale_manager") {
      return {...item,links,...saleInJournal(item,director)};
    }
    return {...item,links};
  });
}

export async function activityRoutes(app: FastifyInstance) {
  app.get("/", async (req,reply)=>{
    const parsed=journalQuery.safeParse(req.query);
    if(!parsed.success) return reply.code(400).send({error:"invalid_activity_filters"});
    const q=parsed.data;
    // Старые перемещения оставляем в базе, но не включаем в журнал и счётчики.
    const conds:SQL[]=[ne(activityLog.action,"note_moved")];
    if (q.section) conds.push(dealSection(q.section, q.subject === "deal" ? q.subjectId : undefined));
    if(q.subject && q.subject !== "deal" && q.subjectId) conds.push(journalSubject(q.subject,q.subjectId));
    if(q.from) conds.push(gte(activityLog.createdAt,new Date(q.from+"T00:00:00+03:00")));
    if(q.to) conds.push(lt(activityLog.createdAt,new Date(Date.parse(q.to+"T00:00:00+03:00")+86400000)));
    if(q.category) conds.push(categoryCondition(q.category));
    if(q.role) conds.push(q.role==="system"?isNull(activityLog.userRole):eq(activityLog.userRole,q.role));
    if(q.actor) conds.push(eq(activityLog.userId,q.actor));
    // Фиксируем границу выборки, чтобы новые действия не сдвигали следующие страницы.
    const through=q.through??Number((await db.select({id:activityLog.id}).from(activityLog).orderBy(desc(activityLog.id)).limit(1))[0]?.id??0);
    conds.push(lte(activityLog.id,through));
    const condition=and(...conds);
    const sort=q.order==="asc"?asc:desc;
    const [rows,count,director]=await Promise.all([
      db.select().from(activityLog).where(condition).orderBy(sort(activityLog.createdAt),sort(activityLog.id)).limit(q.limit??50).offset(q.offset??0),
      db.select({n:sql<number>`count(*)::int`}).from(activityLog).where(condition),
      req.perms?.["data.profit"] ? isDirectorSession(req) : false,
    ]);
    return {items:await enrich(rows,director),total:count[0]?.n??0,through};
  });

  /**
   * v0.4.5: «лента событий» по сущности — для табов «История» в карточках
   * аренды/скутера/клиента. Возвращает связанные записи activity_log,
   * включая косвенные (например для скутера — все аренды и их события).
   *
   * GET /api/activity/timeline?entity=rental&id=42
   * GET /api/activity/timeline?entity=scooter&id=7
   * GET /api/activity/timeline?entity=client&id=15
   *
   * Сортировка: новые сверху. limit по умолчанию 200.
   */
  app.get<{ Querystring: { entity?: string; id?: string; limit?: string } }>(
    "/timeline",
    async (req, reply) => {
      const Q = z.object({
        entity: z.enum(["rental", "scooter", "client"]),
        id: z.coerce.number().int().positive(),
        limit: z.coerce.number().int().min(1).max(500).optional(),
      });
      const parsed = Q.safeParse(req.query);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: "validation", issues: parsed.error.issues });
      }
      const { entity, id } = parsed.data;
      const limit = parsed.data.limit ?? 200;

      // Соберём множества id, по которым ищем activity_log:
      //  - rentalIds — ВСЕ аренды цепочки (для rental — корень+потомки;
      //                для скутера — все аренды на этот скутер;
      //                для клиента — все его аренды).
      //  - damageReportIds — все акты по этим арендам.
      //  - paymentIds — все платежи (для активити-логов о подтверждениях).
      const rentalIds = new Set<number>();
      const damageReportIds = new Set<number>();
      const debtorIds = new Set<number>();
      const directEntityFilter: Array<{ entity: string; id: number }> = [];

      if (entity === "rental") {
        // Поднимаемся к корню по parentRentalId, потом обходим потомков.
        // Делаем двумя простыми запросами вместо рекурсивного CTE — кейсов
        // с глубиной >5 в проде не бывает.
        let cursorId: number | null = id;
        const visited = new Set<number>();
        // вверх до корня
        while (cursorId != null && !visited.has(cursorId)) {
          visited.add(cursorId);
          const [r] = await db
            .select({ id: rentals.id, parent: rentals.parentRentalId })
            .from(rentals)
            .where(eq(rentals.id, cursorId));
          if (!r) break;
          rentalIds.add(r.id);
          cursorId = r.parent ?? null;
        }
        // вниз — все где parent IN rentalIds (1 уровень потомков, повторяем
        // пока есть новые)
        let frontier = Array.from(rentalIds);
        for (let i = 0; i < 8 && frontier.length; i++) {
          const children = await db
            .select({ id: rentals.id })
            .from(rentals)
            .where(inArray(rentals.parentRentalId, frontier));
          const next: number[] = [];
          for (const c of children) {
            if (!rentalIds.has(c.id)) {
              rentalIds.add(c.id);
              next.push(c.id);
            }
          }
          frontier = next;
        }
        directEntityFilter.push({ entity: "rental", id });
      } else if (entity === "scooter") {
        const rs = await db
          .select({ id: rentals.id })
          .from(rentals)
          .where(eq(rentals.scooterId, id));
        for (const r of rs) rentalIds.add(r.id);
        directEntityFilter.push({ entity: "scooter", id });
      } else if (entity === "client") {
        const rs = await db
          .select({ id: rentals.id })
          .from(rentals)
          .where(eq(rentals.clientId, id));
        for (const r of rs) rentalIds.add(r.id);
        // v0.6: дела-должники клиента — их события (заведение, платежи,
        // смена стадии, закрытие) показываем в истории клиента. Так директор
        // видит в карточке, что клиент был в «Должниках» и как с ним работали.
        const ds = await db
          .select({ id: debtors.id })
          .from(debtors)
          .where(eq(debtors.clientId, id));
        for (const d of ds) debtorIds.add(d.id);
        directEntityFilter.push({ entity: "client", id });
      }

      // Подтягиваем damage_reports по найденным арендам — чтобы пройти
      // их activity_log тоже (entity='damage_report').
      if (rentalIds.size > 0) {
        const dReports = await db
          .select({ id: damageReports.id })
          .from(damageReports)
          .where(inArray(damageReports.rentalId, Array.from(rentalIds)));
        for (const d of dReports) damageReportIds.add(d.id);
      }

      // Сборка WHERE для activity_log:
      //   entity in ('rental') AND entityId IN rentalIds
      //   OR
      //   entity in ('damage_report') AND entityId IN damageReportIds
      //   OR
      //   directEntityFilter (rental/scooter/client с переданным id —
      //   на случай событий с прямым match)
      const orParts = [];
      if (rentalIds.size > 0) {
        orParts.push(
          and(
            eq(activityLog.entity, "rental"),
            inArray(activityLog.entityId, Array.from(rentalIds)),
          ),
        );
      }
      if (damageReportIds.size > 0) {
        orParts.push(
          and(
            eq(activityLog.entity, "damage_report"),
            inArray(
              activityLog.entityId,
              Array.from(damageReportIds),
            ),
          ),
        );
      }
      if (debtorIds.size > 0) {
        orParts.push(
          and(
            eq(activityLog.entity, "debtor"),
            inArray(activityLog.entityId, Array.from(debtorIds)),
          ),
        );
      }
      // В ленте клиента показываем факт покупки без внутренних затрат
      // и комиссий из директорского журнала. По технике уже есть смена статуса.
      const purchases = entity !== "client" ? [] : await db.select({
        id:saleDeals.id, name:saleDeals.scooterName, price:saleDeals.price, deposit:saleDeals.depositSpent,
      }).from(saleDeals).where(and(eq(saleDeals.clientId,id),isNotNull(saleDeals.signedAt)));
      if (purchases.length) orParts.push(and(eq(activityLog.entity,"sale_deal"),
        inArray(activityLog.entityId,purchases.map(s=>s.id)),inArray(activityLog.action,["signed","cancelled"])));
      if (entity === "client") {
        // Один платёж через дело уже есть в ленте должника.
        orParts.push(and(eq(activityLog.entity,"buyout"),
          inArray(activityLog.entityId,db.select({id:buyoutDeals.id}).from(buyoutDeals).where(eq(buyoutDeals.clientId,id))),
          inArray(activityLog.action,["signed","payment","closed","schedule_corrected"]),
          sql`coalesce(${activityLog.meta}->>'source','') <> 'debtors'`));
        orParts.push(and(eq(activityLog.entity,"service_order"),
          inArray(activityLog.entityId,db.select({id:serviceOrders.id}).from(serviceOrders).where(eq(serviceOrders.clientId,id))),
          or(inArray(activityLog.action,["service_order_advance","service_order_paid","service_order_refund","service_order_payment_undone"]),
            and(eq(activityLog.action,"service_order_created"),sql`${activityLog.meta}->>'advance' IS NOT NULL`))));
      }
      for (const f of directEntityFilter) {
        if(f.entity==="client") {
          // У заявки entityId содержит её номер, а не идентификатор клиента.
          orParts.push(sql`${activityLog.entity}='client' and (
            (${activityLog.action} not in ('application_submitted','application_deleted') and ${activityLog.entityId}=${id})
            or (${activityLog.action} in ('application_submitted','application_deleted') and
              (${activityLog.entityId} in (select id from client_applications where client_id=${id})
               or ${activityLog.meta}->>'clientId'=${String(id)}::text)))`);
          continue;
        }
        orParts.push(
          and(
            eq(activityLog.entity, f.entity),
            eq(activityLog.entityId, f.id),
          ),
        );
      }

      // Поломка относится к исходному скутеру даже после замены в той же аренде.
      const key = entity === "scooter" ? "scooterId" : entity === "client" ? "clientId" : "rentalId";
      orParts.push(and(inArray(activityLog.entity,["repair_job","scooter"]),
        inArray(activityLog.action,["breakdown_registered","rental_service_requested"]),
        sql`${activityLog.meta}->>${key}::text = ${String(id)}::text`));
      if (orParts.length === 0) return { items: [] };
      const rows = await db
        .select()
        .from(activityLog)
        .where(and(or(...orParts), isNotNull(activityLog.entityId), ne(activityLog.action,"note_moved")))
        // Постановка и оплата в одной транзакции имеют одинаковое время.
        // При откате последним должен идти платёж, как при проверке по id в rentals.
        .orderBy(desc(activityLog.createdAt), desc(activityLog.id))
        .limit(limit);
      // В старых событиях ремонта нет разбивки. Принимаем только оплату этого
      // наряда по её ID или единственный аванс при оформлении с той же суммой.
      const legacy = rows.filter(r=>r.entity==="service_order" &&
        ["service_order_paid","service_order_advance","service_order_created"].includes(r.action) &&
        (r.meta as {cash?:number}|null)?.cash == null);
      const receipts = new Map<number,Record<string,unknown>>();
      if (legacy.length) {
        const ids=sql.join(legacy.map(r=>sql`${r.id}::bigint`),sql`,`);
        const found=await db.execute<{id:number;receipt:Record<string,unknown>}>(sql`
          select l.id, jsonb_build_object('amount',max(p.amount),'method',max(p.method),
            'cash',max(p.cash_amount),'transfer',max(p.transfer_amount),'depositSpent',max(p.deposit_spent)) as receipt
          from activity_log l join service_order_payments p on p.order_id=l.entity_id
          where l.id in (${ids}) and (
            (l.action='service_order_created' and p.kind='advance' and p.note='аванс при приёме'
              and p.amount::text=l.meta->>'advance')
            or (p.id::text=l.meta->>'paymentId' and p.kind=case when l.action='service_order_paid' then 'payment' else 'advance' end))
          group by l.id having count(*)=1
        `);
        for (const r of found) receipts.set(Number(r.id),r.receipt);
      }
      return {
        items: (await paymentPeriods(rows)).map(row=>{
          const meta = (row.meta ?? {}) as Record<string,unknown>;
          // Передаём только поля расчёта. В исходном событии есть внутренняя прибыль и комиссии.
          const paymentMeta = (amount:unknown) => {
            const m=receipts.get(row.id) ?? meta;
            const data = Object.fromEntries(["cash","transfer","cashPart","transferPart","depositSpent","left"]
              .filter(k=>typeof m[k]==="number").map(k=>[k,m[k]]));
            const method = typeof m.method==="string" && ["cash","transfer","mixed","deposit","card"].includes(m.method)
              ? m.method : undefined;
            return {...data,method,amount:typeof amount==="number"?amount:m.amount};
          };
          const rub = (n: unknown) => typeof n==="number"?n.toLocaleString("ru-RU")+" ₽":"";
          const deposit = typeof meta.depositSpent==="number"&&meta.depositSpent>0?" · с депозита "+rub(meta.depositSpent):"";
          if(row.entity==="buyout"){
            if(row.action==="schedule_corrected") return {...row,meta:null};
            const label="Аренда с выкупом №"+String(row.entityId).padStart(4,"0");
            const payment=row.action==="signed"
              ? "Договор на "+rub(meta.total)+(meta.downPayment?" · взнос "+rub(meta.downPayment):"")
              : [row.action==="closed"?"Закрыта":"Платёж",rub(meta.amount),typeof meta.left==="number"?"остаток "+rub(meta.left):""].filter(Boolean).join(" · ");
            return {...row,meta:{...paymentMeta(meta.amount),downPayment:meta.downPayment},summary:label+" · "+payment+deposit};
          }
          if(row.entity==="service_order"){
            const incoming=["service_order_paid","service_order_advance","service_order_created"].includes(row.action);
            return {...row,meta:incoming ? paymentMeta(meta.advance ?? meta.amount) : null,summary:row.action==="service_order_created"
              ?"Ремонт №"+row.entityId+" · аванс "+rub(meta.advance)+deposit:row.summary};
          }
          if(row.entity!=="sale_deal")return row;
          const sale=purchases.find(s=>s.id===row.entityId)!;
          const name=sale.name??"Скутер";
          return {...row,meta:row.action==="signed" ? {...paymentMeta(sale.price),price:meta.price??sale.price} : null,summary:row.action==="cancelled"
            ? "Отменена продажа №"+sale.id+" · "+name+(sale.deposit?" · на депозит возвращено "+rub(sale.deposit):"")
            : "Покупка · "+name+" · "+rub(meta.price??sale.price)+" · сделка №"+sale.id+deposit};
        }),
        rentalIds: Array.from(rentalIds),
        damageReportIds: Array.from(damageReportIds),
      };
    },
  );
}
