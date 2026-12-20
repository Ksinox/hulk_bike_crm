import type { FastifyInstance } from "fastify";
import { and, ne, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import { activityLog, saleDeals, buyoutDeals, serviceOrders, rentals, damageReports, debtors } from "../db/schema.js";
import { categoryCondition, dealSection, journalLinks, journalQuery, journalSubject } from "../services/journal.js";
import { historicalBackdate, type HistoricalPayment } from "../services/historicalBackdate.js";
import { saleInJournal } from "../services/journalSale.js";
import { isDirectorSession } from "./approvals.js";

type LogRow = typeof activityLog.$inferSelect;

// Для прежних операций используем только однозначную связь с проведённым
// платежом. Не меняем историю и не выдаём менеджеру снимки отката.
async function paymentPeriods(rows: LogRow[]) {
  const relevant = rows.filter(row => {
    const m = row.meta as Record<string,unknown> | null;
    return row.entity === "rental" && !m?.backdate && !m?.paidPeriod && !m?.depositSpent &&
      (row.action === "rental_extended" || (row.action === "debt_payment" && (m?.kind === "overdue_days_payment" || m?.kind === "overdue_fine_payment")));
  });
  if (!relevant.length) return rows;
  const ids = sql.join(relevant.map(r=>sql`${r.id}::bigint`),sql`,`);
  const result = await db.execute<{id:number; period:unknown; audit:HistoricalPayment|null}>(sql`
    with matches as (
      select l.id, l.created_at, l.entity_id, l.action, l.meta,
        p.id as payment_id, p.type, p.amount, p.rollback_snapshot as snap,
        (l.created_at at time zone 'Europe/Moscow')::date as entered_on,
        (p.paid_at at time zone 'Europe/Moscow')::date as paid_on,
        count(*) over (partition by l.id) as candidates
      from activity_log l
      join payments p on p.rental_id=l.entity_id and p.paid and p.paid_at is not null
        and p.created_at between l.created_at - interval '2 seconds' and l.created_at
      where l.id in (${ids}) and (l.meta->>'paymentId' is null or l.meta->>'paymentId'=p.id::text)
        -- Обратная однозначность тоже важна. Дубликат события может быть на
        -- соседней странице, поэтому сверяем его независимо от фильтра ленты.
        and not exists (
          select 1 from activity_log other where other.entity='rental' and other.entity_id=l.entity_id
            and other.action=l.action and other.id<>l.id
            and other.created_at between p.created_at and p.created_at+interval '2 seconds'
            and other.meta->>'kind' is not distinct from l.meta->>'kind'
            and other.meta->>'amount' is not distinct from l.meta->>'amount'
            and other.meta#>>'{diff,endPlannedAt,from}' is not distinct from l.meta#>>'{diff,endPlannedAt,from}'
        )
        and (
        (p.type='fine' and l.action='debt_payment' and l.meta->>'kind'='overdue_fine_payment'
          and p.rollback_snapshot->>'payKind'='overdue_fine'
          and p.amount::text=l.meta->>'amount' and exists (
            select 1 from debt_entries e where e.rental_id=l.entity_id
              and e.id::text=p.rollback_snapshot->>'debtEntryId'
              and e.kind='overdue_fine_payment' and e.amount=p.amount))
        or (p.type='rent' and l.action='rental_extended' and p.rollback_snapshot is null
          and (p.paid_at at time zone 'Europe/Moscow')::date < (l.created_at at time zone 'Europe/Moscow')::date
          and p.amount=(l.meta#>>'{diff,sum,to}')::numeric-(l.meta#>>'{diff,sum,from}')::numeric)
        or (p.type='rent' and p.rollback_snapshot->>'endPlannedAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' and (
          (l.action='debt_payment' and l.meta->>'kind'='overdue_days_payment' and p.rollback_snapshot->>'payKind'='overdue_days'
           and (l.meta->>'endPlannedShift')::int>0
           and exists (select 1 from debt_entries e where e.rental_id=l.entity_id
            and e.id::text=p.rollback_snapshot->>'debtEntryId' and e.amount::text=l.meta->>'amount'
            and e.kind='overdue_days_payment' and coalesce(e.fine_basis->>'dayDelta','0')='0'
            and (e.amount=p.amount or (
              e.amount>p.amount and p.rollback_snapshot->>'residualToDeposit'=(e.amount-p.amount)::text
              and l.meta->>'residualToDeposit'=(e.amount-p.amount)::text
            ) or (
              -- Раньше остаток суммы мог пойти на штраф той же операцией.
              -- Требуем однозначную пару и запись переноса именно за оплаченные дни.
              e.amount>p.amount and p.rollback_snapshot->>'residualToDeposit'='0'
              and exists (select 1 from debt_entries c where c.rental_id=p.rental_id
                and c.id::text=p.rollback_snapshot->>'carryEntryId' and c.kind='overdue_fine_carry'
                and c.fine_basis->>'days'=l.meta->>'endPlannedShift')
              and 1=(select count(*) from payments f join debt_entries fe
                on fe.rental_id=f.rental_id and fe.id::text=f.rollback_snapshot->>'debtEntryId'
                and fe.kind='overdue_fine_payment' and fe.amount=f.amount
                where f.rental_id=p.rental_id and f.type='fine' and f.paid and f.paid_at=p.paid_at
                  and f.created_at between l.created_at - interval '2 seconds' and l.created_at
                  and f.method=p.method and f.amount=e.amount-p.amount)
            ))))
          or (l.action='rental_extended' and p.rollback_snapshot->>'kind'='extend'
           and p.rollback_snapshot->>'endPlannedAt'=l.meta#>>'{diff,endPlannedAt,from}'
           and p.rollback_snapshot->>'extraDays'=l.meta->>'extraDays'
           and p.amount=(l.meta#>>'{diff,sum,to}')::numeric-(l.meta#>>'{diff,sum,from}')::numeric)
        ))
      )
    ), unique_match as (
      select *, case when action='debt_payment' and type='rent'
        then (meta->>'amount')::numeric-amount-coalesce((snap->>'residualToDeposit')::numeric,0)
        else 0 end as paired_fine
      from matches where candidates=1
    )
    select m.id, case when m.type='rent' and m.snap is not null then jsonb_build_object(
      'endBefore', ((m.snap->>'endPlannedAt')::timestamptz at time zone 'Europe/Moscow')::date,
      'paidOn', m.paid_on, 'amount', m.amount, 'finePaid', m.paired_fine,
      'days', coalesce(m.meta->'endPlannedShift',m.meta->'extraDays')
    ) end as period,
    case when m.paid_on<m.entered_on and m.paired_fine>=0 then jsonb_build_object(
      'paymentId', m.payment_id, 'enteredOn', m.entered_on, 'paidOn', m.paid_on,
      'rentPaid', case when m.type='rent' then m.amount else 0 end,
      'finePaid', case when m.type='fine' then m.amount else m.paired_fine end,
      'snapshot', case when m.snap is not null then jsonb_build_object(
        'kind',m.snap->'kind', 'payKind',m.snap->'payKind', 'endPlannedAt',m.snap->'endPlannedAt',
        'debtEntryId',m.snap->'debtEntryId', 'carryEntryId',m.snap->'carryEntryId',
        'rate',m.snap->'rate','rateUnit',m.snap->'rateUnit','equipmentJson',m.snap->'equipmentJson'
      ) end,
      'ledger', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id',e.id,'createdAt',e.created_at,'kind',e.kind,'amount',e.amount,
          'appliedToEndPlanned',e.applied_to_endplanned,'fineBasis',e.fine_basis
        ) order by e.id)
        from debt_entries e where e.rental_id=m.entity_id and e.created_at<=m.created_at
          and e.kind::text like 'overdue_%' and m.type='rent'
      ),'[]'::jsonb)
    ) end as audit
    from unique_match m
  `);
  const periods = new Map(result.map(r=>[Number(r.id),r]));
  return rows.map(row=>{
    const matched = periods.get(row.id);
    if (!matched) return row;
    const meta = row.meta as object;
    const backdate = matched.audit && historicalBackdate(matched.audit,meta);
    if (!matched.period && !backdate) return row;
    return {...row,meta:{...meta,...(matched.period ? {paidPeriod:matched.period}:{}),...(backdate ? {backdate}:{})}};
  });
}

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
          inArray(activityLog.action,["signed","payment","closed"]),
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

      if (orParts.length === 0) return { items: [] };
      const rows = await db
        .select()
        .from(activityLog)
        .where(and(or(...orParts), isNotNull(activityLog.entityId), ne(activityLog.action,"note_moved")))
        // Постановка и оплата в одной транзакции имеют одинаковое время.
        // При откате последним должен идти платёж, как при проверке по id в rentals.
        .orderBy(desc(activityLog.createdAt), desc(activityLog.id))
        .limit(limit);
      return {
        items: (await paymentPeriods(rows)).map(row=>{
          const meta = (row.meta ?? {}) as Record<string,unknown>;
          const rub = (n: unknown) => typeof n==="number"?n.toLocaleString("ru-RU")+" ₽":"";
          const deposit = typeof meta.depositSpent==="number"&&meta.depositSpent>0?" · с депозита "+rub(meta.depositSpent):"";
          if(row.entity==="buyout"){
            const label="Аренда с выкупом №"+String(row.entityId).padStart(4,"0");
            const payment=row.action==="signed"
              ? "Договор на "+rub(meta.total)+(meta.downPayment?" · взнос "+rub(meta.downPayment):"")
              : [row.action==="closed"?"Закрыта":"Платёж",rub(meta.amount),typeof meta.left==="number"?"остаток "+rub(meta.left):""].filter(Boolean).join(" · ");
            return {...row,meta:null,summary:label+" · "+payment+deposit};
          }
          if(row.entity==="service_order"){
            return {...row,meta:null,summary:row.action==="service_order_created"
              ?"Ремонт №"+row.entityId+" · аванс "+rub(meta.advance)+deposit:row.summary};
          }
          if(row.entity!=="sale_deal")return row;
          const sale=purchases.find(s=>s.id===row.entityId)!;
          const name=sale.name??"Скутер";
          return {...row,meta:null,summary:row.action==="cancelled"
            ? "Отменена продажа №"+sale.id+" · "+name+(sale.deposit?" · на депозит возвращено "+rub(sale.deposit):"")
            : "Покупка · "+name+" · "+rub(meta.price??sale.price)+" · сделка №"+sale.id+deposit};
        }),
        rentalIds: Array.from(rentalIds),
        damageReportIds: Array.from(damageReportIds),
      };
    },
  );
}
