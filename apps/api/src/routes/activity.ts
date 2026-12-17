import type { FastifyInstance } from "fastify";
import {
  and,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import {
  activityLog,
  saleDeals,
  rentals,
  damageReports,
  payments,
  debtors,
} from "../db/schema.js";

/**
 * Категории фильтра «Весь журнал» → условие по action/entity. Ключи совпадают
 * с фронтом (ActivityFeed.tsx JOURNAL_CATEGORIES). Ущерб ловим и по entity
 * (damage_report), т.к. его action='created'.
 */
function categoryCondition(cat: string): SQL | undefined {
  const A = activityLog.action;
  const E = activityLog.entity;
  switch (cat) {
    case "created":
      return and(eq(E, "rental"), eq(A, "created"));
    case "payment":
      return or(ilike(A, "%payment%"), ilike(A, "%paid%"), eq(A, "debt_payment"),
        and(eq(E, "buyout"), eq(A, "closed"), sql`(${activityLog.meta}->>'amount') ~ '^[1-9][0-9]*$'`));
    case "parking":
      return or(ilike(A, "parking%"), sql`${activityLog.meta}->>'kind' LIKE 'parking%'`,
        sql`${activityLog.meta}->>'type' = 'parking'`);
    case "extend":
      return ilike(A, "%extend%");
    case "swap":
      return ilike(A, "%swap%");
    case "equipment":
      return ilike(A, "%equipment%");
    case "damage":
      return or(
        eq(E, "damage_report"),
        ilike(A, "%damage%"),
        ilike(A, "%debt%"),
        ilike(A, "%overdue%"),
        and(ilike(A, "%forgiv%"), sql`${A} <> 'parking_forgiven'`),
      );
    case "complete":
      return or(ilike(A, "%complet%"), ilike(A, "%status%"), and(eq(E, "buyout"), eq(A, "closed")));
    case "rollback":
      return or(ilike(A, "%rolled_back%"), eq(A, "revert_completion"));
    case "scooter":
      /**
       * Правка 31.08: «Техника» — все действия со скутерами в одном месте
       * (задача заказчика после инцидента с «пропавшим» скутером).
       * Ловим и события самой техники (добавление, архив, удаление,
       * смена статуса, правка VIN/рамы/двигателя), и те действия из аренд,
       * которые МЕНЯЮТ технику: замена скутера в аренде переводит снятый в
       * другой статус — без неё картина неполная.
       */
      return or(
        eq(E, "scooter"),
        ilike(A, "%scooter%"),
      );
    case "approved":
      // Пункт 2: фильтр «подтверждено ключом директора» — сами события
      // очереди подтверждений + действия, выполненные с подтверждением
      // (meta.directorApproved = true).
      return or(
        eq(E, "approval"),
        sql`(${activityLog.meta} ->> 'directorApproved')::boolean IS TRUE`,
      );
    default:
      return undefined;
  }
}

/** Выбираем записи по связям с сущностями, а не по вхождению номера в текст.
 * Номера клиента, аренды и выкупа могут совпасть. Продления одной аренды
 * объединены так же, как в её истории. Соседние аренды клиента не попадают. */
function journalSubject(kind: "client" | "rental", id: number): SQL {
  const client = kind === "client" ? id : null;
  const seed = kind === "client" ? sql`r.client_id = ${id}` : sql`r.id = ${id}`;
  return sql`${activityLog.id} IN (
    WITH RECURSIVE linked(id, client_id, parent_rental_id) AS (
      SELECT r.id, r.client_id, r.parent_rental_id FROM rentals r WHERE ${seed}
      UNION
      SELECT r.id, r.client_id, r.parent_rental_id
        FROM rentals r JOIN linked l ON r.client_id = l.client_id
        AND (r.id = l.parent_rental_id OR r.parent_rental_id = l.id)
    ), reports AS (
      SELECT id FROM damage_reports WHERE rental_id IN (SELECT id FROM linked)
    ), buyouts AS (
      SELECT id FROM buyout_deals WHERE client_id = ${client}::bigint
    ), sales AS (
      SELECT id FROM sale_deals WHERE client_id = ${client}::bigint
    ), cases AS (
      SELECT id FROM debtors WHERE client_id = ${client}::bigint
        OR related_rental_id IN (SELECT id FROM linked)
        OR damage_report_id IN (SELECT id FROM reports)
        OR buyout_deal_id IN (SELECT id FROM buyouts)
    ), requests AS (
      SELECT id, payload_json->>'u' AS path FROM approval_requests
    ), decisions AS (
      SELECT id FROM requests WHERE
        substring(path from '^/api/rentals/([0-9]+)(?:/|$)') IN (SELECT id::text FROM linked)
        OR substring(path from '^/api/clients/([0-9]+)(?:/|$)') = ${client}::text
        OR substring(path from '^/api/buyout/deals/([0-9]+)(?:/|$)') IN (SELECT id::text FROM buyouts)
        OR substring(path from '^/api/sales/deals/([0-9]+)(?:/|$)') IN (SELECT id::text FROM sales)
        OR substring(path from '^/api/debtors/([0-9]+)(?:/|$)') IN (SELECT id::text FROM cases)
    )
    SELECT a.id FROM activity_log a WHERE
         (a.entity='client' AND a.entity_id = ${client}::bigint)
      OR (a.entity='rental' AND a.entity_id IN (SELECT id FROM linked))
      OR (a.entity='damage_report' AND a.entity_id IN (SELECT id FROM reports))
      OR (a.entity='debtor' AND a.entity_id IN (SELECT id FROM cases))
      OR (a.entity='payment' AND a.entity_id IN (SELECT id FROM payments WHERE rental_id IN (SELECT id FROM linked)))
      OR (a.entity='buyout' AND a.entity_id IN (SELECT id FROM buyouts))
      OR (a.entity='sale_deal' AND a.entity_id IN (SELECT id FROM sales))
      OR (a.entity='approval' AND a.entity_id IN (SELECT id FROM decisions))
      OR (a.entity='scooter' AND (a.meta->>'buyoutId' IN (SELECT id::text FROM buyouts)
        OR a.meta->>'dealId' IN (SELECT id::text FROM sales)))
      OR a.meta->>'rentalId' IN (SELECT id::text FROM linked)
      OR a.meta->>'clientId' = ${client}::text
  )`;
}

/**
 * GET /api/activity?limit=50&offset=0&from=YYYY-MM-DD&to=YYYY-MM-DD&category=...
 * Лента последних действий. Видна всем авторизованным ролям.
 * Возвращает items + total чтобы UI мог пагинировать полный журнал.
 * from/to/category — серверная фильтрация для модалки «Весь журнал»
 * (фильтровать надо ДО пагинации, поэтому на сервере, не на клиенте).
 */
export async function activityRoutes(app: FastifyInstance) {
  app.get<{
    Querystring: {
      limit?: string;
      offset?: string;
      from?: string;
      to?: string;
      category?: string;
      role?: string;
      subject?: "client" | "rental";
      subjectId?: string;
    };
  }>("/", async (req, reply) => {
    const Q = z.object({
      limit: z.coerce.number().int().min(1).max(500).optional(),
      offset: z.coerce.number().int().min(0).optional(),
      from: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      to: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      category: z
        .enum([
          "created",
          "payment",
          "parking",
          "extend",
          "swap",
          "equipment",
          "damage",
          "complete",
          "rollback",
          "scooter",
          // Пункт 2: действия, подтверждённые ключом директора.
          "approved",
        ])
        .optional(),
      // Фильтр по исполнителю (роли): director / admin / creator / mechanic / accountant.
      role: z.string().max(40).optional(),
      subject: z.enum(["client","rental"]).optional(),
      subjectId: z.coerce.number().int().positive().safe().optional(),
    });
    const parsed = Q.safeParse(req.query);
    if (!parsed.success || !!parsed.data.subject !== !!parsed.data.subjectId) {
      return reply.code(400).send({ error: "invalid_activity_filters" });
    }
    const data = parsed.data;
    const limit = data.limit ?? 50;
    const offset = data.offset ?? 0;

    const conds: SQL[] = [];
    if (data.subject && data.subjectId) conds.push(journalSubject(data.subject, data.subjectId));
    // Даты журнала — календарные сутки CRM по Москве, включая 00:00–02:59.
    if (data.from) {
      conds.push(gte(activityLog.createdAt, new Date(`${data.from}T00:00:00.000+03:00`)));
    }
    if (data.to) {
      const t = new Date(`${data.to}T00:00:00.000+03:00`);
      t.setUTCDate(t.getUTCDate() + 1); // включительно по конец дня
      conds.push(lt(activityLog.createdAt, t));
    }
    if (data.category) {
      const c = categoryCondition(data.category);
      if (c) conds.push(c);
    }
    if (data.role) {
      conds.push(eq(activityLog.userRole, data.role));
    }
    const whereCond = conds.length ? and(...conds) : undefined;

    const [rows, totalRow] = await Promise.all([
      db
        .select()
        .from(activityLog)
        .where(whereCond)
        .orderBy(desc(activityLog.createdAt), desc(activityLog.id))
        .limit(limit)
        .offset(offset),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(activityLog)
        .where(whereCond),
    ]);

    return { items: rows, total: totalRow[0]?.count ?? 0 };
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
        id:saleDeals.id, name:saleDeals.scooterName, price:saleDeals.price,
      }).from(saleDeals).where(and(eq(saleDeals.clientId,id),eq(saleDeals.urgent,false),isNotNull(saleDeals.signedAt)));
      if (purchases.length) orParts.push(and(eq(activityLog.entity,"sale_deal"),
        inArray(activityLog.entityId,purchases.map(s=>s.id)),inArray(activityLog.action,["signed","cancelled"])));
      for (const f of directEntityFilter) {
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
        .where(and(or(...orParts), isNotNull(activityLog.entityId)))
        // Постановка и оплата в одной транзакции имеют одинаковое время.
        // При откате последним должен идти платёж, как при проверке по id в rentals.
        .orderBy(desc(activityLog.createdAt), desc(activityLog.id))
        .limit(limit);
      // Доп.инфа в meta — добавим связанный rentalId/scooterId/clientId
      // на клиенте по контексту, тут отдаём как есть.
      void payments; // payments-events идут через rental-связь
      return {
        items: rows.map(row=>{
          if(row.entity!=="sale_deal")return row;
          const sale=purchases.find(s=>s.id===row.entityId)!;
          const name=sale.name??"Скутер";
          return {...row,meta:null,summary:row.action==="cancelled"
            ? `Отменена продажа №${sale.id} · ${name}`
            : `Покупка · ${name} · ${sale.price.toLocaleString("ru-RU")} ₽ · сделка №${sale.id}`};
        }),
        rentalIds: Array.from(rentalIds),
        damageReportIds: Array.from(damageReportIds),
      };
    },
  );
}
