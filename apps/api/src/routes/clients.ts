import { registerSurplus } from "../services/walletSurplus.js";
import { readDeposit } from "../services/depositTerms.js";
import { requireDirectorApproval } from "./approvals.js";
import { localDay } from "../services/overdueBill.js";
import { mayManageResidence, residenceInput, saveResidence } from "../services/clientResidence.js";
import type { FastifyInstance } from "fastify";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import { loadCaseFinance } from "../services/debtorFinance.js";
import {
  clients,
  rentals,
  clientDocuments,
  damageReports,
  debtorPayments,
  debtors,
  payments,
  scooters,
} from "../db/schema.js";
import { logActivity } from "../services/activityLog.js";
import {
  loadStatementBundle,
  renderStatementHtml,
  renderStatementHtmlForWord,
} from "../documents/statement-document.js";

const ClientSourceEnum = z.enum(["avito", "repeat", "ref", "maps", "other"]);

/** Поля, которые можно прислать при создании клиента. */
export const CreateClientBody = z
  .object({
    name: z.string().min(1).max(200),
    phone: z.string().min(1).max(30),
    extraPhone: z.string().max(30).optional().nullable(),
    rating: z.number().int().min(0).max(100).optional(),
    source: ClientSourceEnum.optional(),
    /** Если предустановленные варианты не подходят — текст руками. */
    sourceCustom: z.string().max(100).optional().nullable(),
    /** Иностранный гражданин — паспорт в свободной форме. */
    isForeigner: z.boolean().optional(),
    passportRaw: z.string().max(2000).optional().nullable(),
    comment: z.string().max(500).optional().nullable(),
    blacklisted: z.boolean().optional(),
    blacklistReason: z.string().optional().nullable(),

    birthDate: z.string().optional().nullable(),
    passportSeries: z.string().optional().nullable(),
    passportNumber: z.string().optional().nullable(),
    passportIssuedOn: z.string().optional().nullable(),
    passportIssuer: z.string().optional().nullable(),
    passportDivisionCode: z.string().optional().nullable(),
    passportRegistration: z.string().optional().nullable(),
    liveAddress: residenceInput,
    licenseNumber: z.string().optional().nullable(),
    licenseCategories: z.string().optional().nullable(),
    licenseIssuedOn: z.string().optional().nullable(),
    licenseExpiresOn: z.string().optional().nullable(),
  })
  .strict();

/** Поля, которые можно патчить. Все опциональны. */
const PatchClientBody = CreateClientBody.partial().extend({
  unreachable: z.boolean().optional(),
});

/** Краткая сводка по делу-должнику для карточки клиента. */
export type DebtorCaseSummary = {
  comment:string|null; relatedRentalId:number|null; damageReportId:number|null;
  id: number;
  caseNumber: string;
  type: string;
  stage: string;
  totalAmount: number;
  paid: number;
  progressPercent: number;
  active: boolean;
  problem: boolean;
  closedAt: string | null;
  closedReason: string | null;
  createdAt: string;
};

const debtorStageIsClosed = (s: string) => s.startsWith("closed_");

/**
 * Партия 23.10: долг по ущербу теперь живёт делом в «Должниках». Для метки
 * клиента/предупреждения при новой аренде — остаток открытых дел ущерба.
 */
const openDamageCasesLeft = (cases: DebtorCaseSummary[] | undefined) =>
  (cases ?? [])
    .filter((c) => c.type === "damage" && c.active)
    .reduce((s, c) => s + Math.max(0, c.totalAmount - c.paid), 0);
/** Проблемное дело (угон/невозврат/криминал) — зеркало lib/debtors/types. */
const debtorIsProblem = (type: string, stage: string) =>
  type === "theft" || stage === "police" || stage === "criminal_case";

/**
 * Дела-должники по клиентам: clientId → массив сводок.
 * `clientIds === null` → все дела с привязкой к клиенту (для списка).
 * Активные дела идут первыми, внутри — по дате создания (новые сверху).
 */
async function debtorCasesByClient(
  clientIds: number[] | null,
): Promise<Map<number, DebtorCaseSummary[]>> {
  const map = new Map<number, DebtorCaseSummary[]>();
  if (clientIds && clientIds.length === 0) return map;

  const dRows = await db
    .select()
    .from(debtors)
    .where(
      clientIds
        ? inArray(debtors.clientId, clientIds)
        : sql`${debtors.clientId} IS NOT NULL`,
    );
  if (dRows.length === 0) return map;

  // Партия 23.10: деньги по делу — общий расчёт (у дела ущерба — по акту).
  const fin = await loadCaseFinance(dRows);

  for (const d of dRows) {
    if (d.clientId == null) continue;
    const f = fin.get(d.id);
    const total = f?.total ?? d.totalAmount;
    const paid = f?.paid ?? 0;
    const closed = debtorStageIsClosed(d.stage);
    const summary: DebtorCaseSummary = {
      id: d.id,
      caseNumber: d.caseNumber,
      comment:d.comment, relatedRentalId:d.relatedRentalId, damageReportId:d.damageReportId,
      type: d.type,
      stage: d.stage,
      totalAmount: total,
      paid,
      progressPercent:
        total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0,
      // «Должник» = дело не закрыто И ещё не погашено полностью.
      active: !closed && paid < total,
      problem: debtorIsProblem(d.type, d.stage),
      closedAt: d.closedAt ? d.closedAt.toISOString() : null,
      closedReason: d.closedReason ?? null,
      createdAt: d.createdAt.toISOString(),
    };
    const arr = map.get(d.clientId) ?? [];
    arr.push(summary);
    map.set(d.clientId, arr);
  }

  for (const arr of map.values()) {
    arr.sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }
  return map;
}

export async function clientsRoutes(app: FastifyInstance) {
  // В уведомлениях нет адресов, паспортных данных и телефонов.
  app.get("/missing-residences", async (req, reply) => {
    if (!mayManageResidence(req.user.role)) return reply.code(403).send({ error: "forbidden" });
    const items = await db.execute(sql`
      SELECT c.id::int AS id, c.name
      FROM client_residence_status s JOIN clients c ON c.id = s.client_id
      WHERE s.address IS NULL
      ORDER BY c.name, c.id
    `);
    return { items };
  });

  app.get<{ Params: { id: string } }>("/:id/residence", async (req, reply) => {
    if (!mayManageResidence(req.user.role)) return reply.code(403).send({ error: "forbidden" });
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return reply.code(400).send({ error: "bad id" });
    const [info] = await db.execute(sql`
      SELECT c.id::int AS id, c.name, c.passport_registration AS registration,
             s.address, s.application_id::int AS "applicationId", s.recorded_at AS "recordedAt"
      FROM client_residence_status s JOIN clients c ON c.id = s.client_id
      WHERE s.client_id = ${id}
    `);
    if (!info) return reply.code(404).send({ error: "not_found" });
    return info;
  });

  // GET /api/clients
  // v0.5.6: дополнительно агрегируем долг по ущербу клиента из ВСЕХ его
  // аренд (включая завершённые). Поле `unpaidDamageDebt` используется
  // фронтом для метки «опасный клиент» в пикере при создании новой
  // аренды + для плашки на карточке клиента «висит долг X ₽».
  app.get("/", async () => {
    const rows = await db.select().from(clients).orderBy(clients.name);
    // Один SQL-запрос: для каждого клиента считаем сумму
    // (damage_reports.total − depositCovered − Σ paid damage payments).
    // GROUP BY clients.id, JOIN с rentals → damage_reports → payments.
    const debtsRaw = await db.execute(sql`
      SELECT
        r.client_id AS "clientId",
        COALESCE(SUM(
          GREATEST(
            0,
            dr.total - dr.deposit_covered - COALESCE((
              SELECT SUM(p.amount)
                FROM payments p
               WHERE p.damage_report_id = dr.id
                 AND p.type = 'damage'
                 AND p.paid = true
            ), 0)
          )
        ), 0)::int AS "unpaidDamageDebt"
      FROM damage_reports dr
      JOIN rentals r ON r.id = dr.rental_id
      WHERE NOT EXISTS (
        SELECT 1 FROM debtors db WHERE db.related_rental_id = r.id
            AND db.stage::text NOT LIKE 'closed_%'
      )
        AND NOT EXISTS (SELECT 1 FROM debtors dc WHERE dc.damage_report_id = dr.id)
      GROUP BY r.client_id
    `);
    const debtRows = (debtsRaw as unknown as { rows?: Array<{ clientId: number; unpaidDamageDebt: number }> }).rows
      ?? (debtsRaw as unknown as Array<{ clientId: number; unpaidDamageDebt: number }>);
    const debtMap = new Map<number, number>(
      (Array.isArray(debtRows) ? debtRows : []).map((d) => [
        Number(d.clientId),
        Number(d.unpaidDamageDebt),
      ]),
    );
    // Спискам нужен только ключ фотографии. Как и в карточке, берём первое
    // фото по id, в том числе во время замены. Остальные документы не читаем.
    const [debtorMap, photos] = await Promise.all([
      debtorCasesByClient(rows.map(r => r.id)),
      db.selectDistinctOn([clientDocuments.clientId], {
        id: clientDocuments.clientId, key: clientDocuments.fileKey,
      }).from(clientDocuments).where(eq(clientDocuments.kind, "photo"))
        .orderBy(clientDocuments.clientId, clientDocuments.id),
    ]);
    const photoKeys = new Map(photos.map(p => [p.id, p.key]));
    return {
      items: rows.map((r) => ({
        ...r,
        photoKey: photoKeys.get(r.id) ?? null,
        unpaidDamageDebt:
          (debtMap.get(r.id) ?? 0) + openDamageCasesLeft(debtorMap.get(r.id)),
        debtorCases: debtorMap.get(r.id) ?? [],
      })),
    };
  });

  // GET /api/clients/:id
  // v0.5.6: тот же агрегат unpaidDamageDebt что в /api/clients.
  app.get<{ Params: { id: string } }>("/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return reply.code(400).send({ error: "bad id" });
    }
    const [row] = await db.select().from(clients).where(eq(clients.id, id));
    if (!row) return reply.code(404).send({ error: "not found" });
    const debtRaw = await db.execute(sql`
      SELECT COALESCE(SUM(
        GREATEST(
          0,
          dr.total - dr.deposit_covered - COALESCE((
            SELECT SUM(p.amount)
              FROM payments p
             WHERE p.damage_report_id = dr.id
               AND p.type = 'damage'
               AND p.paid = true
          ), 0)
        )
      ), 0)::int AS "unpaidDamageDebt"
      FROM damage_reports dr
      JOIN rentals r ON r.id = dr.rental_id
      WHERE r.client_id = ${id}
        AND NOT EXISTS (
          SELECT 1 FROM debtors db WHERE db.related_rental_id = r.id
            AND db.stage::text NOT LIKE 'closed_%'
        )
        AND NOT EXISTS (SELECT 1 FROM debtors dc WHERE dc.damage_report_id = dr.id)
    `);
    const debtRow = ((debtRaw as unknown as { rows?: Array<{ unpaidDamageDebt: number }> }).rows
      ?? (debtRaw as unknown as Array<{ unpaidDamageDebt: number }>))?.[0];
    const debtorMap = await debtorCasesByClient([id]);
    return {
      ...row,
      unpaidDamageDebt:
        Number(debtRow?.unpaidDamageDebt ?? 0) +
        openDamageCasesLeft(debtorMap.get(id)),
      debtorCases: debtorMap.get(id) ?? [],
    };
  });

  // GET /api/clients/:id/debt-sources — ИСТОЧНИКИ незакрытого долга клиента
  // по арендам (F3): по какой аренде, какой скутер/период, сколько и за что.
  // Сейчас покрываем долг по УЩЕРБУ (он «переезжает» с клиентом после возврата
  // и не виден в активных арендах). Совпадает с формулой unpaidDamageDebt:
  // суммируем по арендам клиента, кроме тех, где уже заведено дело должника.
  app.get<{ Params: { id: string } }>(
    "/:id/debt-sources",
    async (req, reply) => {
      const id = Number(req.params.id);
      if (!Number.isFinite(id))
        return reply.code(400).send({ error: "bad id" });
      const raw = await db.execute(sql`
        SELECT
          dr.id AS "drId",
          dr.rental_id::int AS "rentalId",
          dr.total::int AS "total",
          dr.deposit_covered::int AS "depositCovered",
          dr.note AS "note",
          r.scooter_id::int AS "scooterId",
          r.status AS "status",
          r.archived_at AS "archivedAt",
          r.start_at AS "startAt",
          r.end_planned_at AS "endPlannedAt",
          COALESCE((
            SELECT SUM(p.amount) FROM payments p
             WHERE p.damage_report_id = dr.id
               AND p.type = 'damage' AND p.paid = true
          ), 0)::int AS "paidDamage"
        FROM damage_reports dr
        JOIN rentals r ON r.id = dr.rental_id
        WHERE r.client_id = ${id}
          AND NOT EXISTS (
            SELECT 1 FROM debtors db WHERE db.related_rental_id = r.id
            AND db.stage::text NOT LIKE 'closed_%'
          )
        AND NOT EXISTS (SELECT 1 FROM debtors dc WHERE dc.damage_report_id = dr.id)
      `);
      type Row = {
        drId: number;
        rentalId: number;
        total: number;
        depositCovered: number;
        note: string | null;
        scooterId: number | null;
        status: string;
        archivedAt: string | null;
        startAt: string | Date;
        endPlannedAt: string | Date;
        paidDamage: number;
      };
      const list = ((raw as unknown as { rows?: Row[] }).rows ??
        (raw as unknown as Row[])) as Row[];
      // Группируем по аренде (на одной аренде может быть несколько актов).
      const byRental = new Map<
        number,
        {
          rentalId: number;
          scooterId: number | null;
          status: string;
          archived: boolean;
          startAt: string | Date;
          endPlannedAt: string | Date;
          amount: number;
          notes: string[];
        }
      >();
      for (const d of Array.isArray(list) ? list : []) {
        const debt = Math.max(
          0,
          d.total - d.depositCovered - d.paidDamage,
        );
        if (debt <= 0) continue;
        const ex = byRental.get(d.rentalId) ?? {
          rentalId: d.rentalId,
          scooterId: d.scooterId,
          status: d.status,
          archived: !!d.archivedAt,
          startAt: d.startAt,
          endPlannedAt: d.endPlannedAt,
          amount: 0,
          notes: [],
        };
        ex.amount += debt;
        if (d.note && d.note.trim()) ex.notes.push(d.note.trim());
        byRental.set(d.rentalId, ex);
      }
      const items = [...byRental.values()];
      const scIds = items
        .map((i) => i.scooterId)
        .filter((x): x is number => typeof x === "number");
      const scs = scIds.length
        ? await db
            .select({ id: scooters.id, name: scooters.name })
            .from(scooters)
            .where(inArray(scooters.id, scIds))
        : [];
      const scName = new Map(scs.map((s) => [s.id, s.name]));
      return {
        items: items.map((i) => ({
          rentalId: i.rentalId,
          scooterName: i.scooterId
            ? (scName.get(i.scooterId) ?? `#${i.scooterId}`)
            : "—",
          status: i.status,
          archived: i.archived,
          startIso:
            typeof i.startAt === "string"
              ? i.startAt
              : new Date(i.startAt).toISOString(),
          endPlannedIso:
            typeof i.endPlannedAt === "string"
              ? i.endPlannedAt
              : new Date(i.endPlannedAt).toISOString(),
          type: "damage" as const,
          amount: i.amount,
          label: i.notes.length ? `Ущерб: ${i.notes.join("; ")}` : "Ущерб",
        })),
      };
    },
  );

  // POST /api/clients/:id/pay-damage-debt — принять оплату по СКВОЗНОМУ долгу
  // клиента (ущерб с прошлых аренд, который «переехал» за клиентом). Сумму
  // распределяем по незакрытым актам клиента (старые — первыми), записывая
  // damage-платежи. Фильтр актов — тот же, что в debt-sources (кроме аренд с
  // активным делом должника). Рубль-в-рубль: долг акта = total − depositCovered
  // − Σ(damage-платежи), формулы не меняем — просто гасим существующий долг.
  const PayDamageDebtBody = z.object({
    paidAt: z.string().datetime().optional(),
    rentalIds: z.array(z.number().int().positive()).nonempty().optional(),
    amount: z.number().int().positive(),
    method: z.enum(["cash", "card", "transfer"]).optional(),
  });
  app.post<{ Params: { id: string } }>(
    "/:id/pay-damage-debt",
    async (req, reply) => {
      const id = Number(req.params.id);
      if (!Number.isFinite(id))
        return reply.code(400).send({ error: "bad id" });
      const parsed = PayDamageDebtBody.safeParse(req.body);
      if (!parsed.success)
        return reply
          .code(400)
          .send({ error: "validation", issues: parsed.error.issues });
      const method = parsed.data.method ?? "cash";
      const paidAt = parsed.data.paidAt ? new Date(parsed.data.paidAt) : new Date();
      if (localDay(paidAt) > localDay(new Date())) return reply.code(400).send({error:"future_date"});
      return db.transaction(async tx => {
        await tx.select({id: clients.id}).from(clients).where(eq(clients.id,id)).for("update");
        let remaining = parsed.data.amount;
        const raw = await tx.execute(sql`
          SELECT dr.id AS "drId", dr.rental_id::int AS "rentalId",
                 dr.total::int AS "total",
                 dr.deposit_covered::int AS "depositCovered",
                 COALESCE((
                   SELECT SUM(p.amount) FROM payments p
                    WHERE p.damage_report_id = dr.id
                      AND p.type = 'damage' AND p.paid = true
                 ), 0)::int AS "paidDamage"
          FROM damage_reports dr
          JOIN rentals r ON r.id = dr.rental_id
          WHERE r.client_id = ${id}
            AND NOT EXISTS (
              SELECT 1 FROM debtors db WHERE db.related_rental_id = r.id
                AND db.stage::text NOT LIKE 'closed_%'
            )
          AND NOT EXISTS (SELECT 1 FROM debtors dc WHERE dc.damage_report_id = dr.id)
          ORDER BY dr.created_at ASC, dr.id ASC
        `);
        type Row = {
          drId: number;
          rentalId: number;
          total: number;
          depositCovered: number;
          paidDamage: number;
        };
        const rows = ((raw as unknown as { rows?: Row[] }).rows ??
          (raw as unknown as Row[])) as Row[];
        const userId =
          (req as unknown as { user?: { userId?: number } }).user?.userId ?? null;
        const applied: { drId: number; rentalId: number; amount: number }[] = [];
        for (const row of Array.isArray(rows) ? rows : []) {
          if (remaining <= 0) break;
          if (parsed.data.rentalIds && !parsed.data.rentalIds.includes(row.rentalId)) continue;
          const debt = Math.max(
            0,
            row.total - row.depositCovered - row.paidDamage,
          );
          if (debt <= 0) continue;
          const pay = Math.min(debt, remaining);
          await tx.insert(payments).values({
            rentalId: row.rentalId,
            type: "damage",
            amount: pay,
            method,
            paid: true,
            paidAt,
            note: "Погашение долга по ущербу (с прошлых аренд)",
            receivedByUserId: userId,
            damageReportId: row.drId,
          });
          applied.push({ drId: row.drId, rentalId: row.rentalId, amount: pay });
          remaining -= pay;
        }
        const paidTotal = parsed.data.amount - remaining;
        if (paidTotal > 0) {
          await logActivity(req, {
            entity: "client",
            entityId: id,
            action: "payment",
            summary: `Погашение сквозного долга по ущербу ${paidTotal} ₽`,
            meta: { amount: paidTotal, applied, method, paidOn: localDay(paidAt) },
          }, tx);
        }
        return { paid: paidTotal, applied };
      });
    },
  );

  // POST /api/clients
  app.post("/", async (req, reply) => {
    const parsed = CreateClientBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "validation", issues: parsed.error.issues });
    }
    const { liveAddress, ...fields } = parsed.data;
    if (liveAddress !== undefined && !mayManageResidence(req.user.role))
      return reply.code(403).send({ error: "forbidden" });
    const row = await db.transaction(async tx => {
      const [created] = await tx.insert(clients).values({
        ...fields, source: fields.source ?? "other", rating: fields.rating ?? 80,
      }).returning();
      if (created) await saveResidence(tx, created.id, liveAddress);
      return created;
    });
    if (!row) return reply.code(500).send({ error: "insert failed" });

    await logActivity(req, {
      entity: "client",
      entityId: row.id,
      action: "created",
      summary: `Добавлен клиент «${row.name}» · ${row.phone}`,
    });
    return reply.code(201).send(row);
  });

  // PATCH /api/clients/:id
  app.patch<{ Params: { id: string } }>("/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return reply.code(400).send({ error: "bad id" });
    }
    const parsed = PatchClientBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "validation", issues: parsed.error.issues });
    }
    const { liveAddress, ...fields } = parsed.data;
    if (liveAddress !== undefined && !mayManageResidence(req.user.role))
      return reply.code(403).send({ error: "forbidden" });
    const row = await db.transaction(async tx => {
      const [updated] = await tx.update(clients)
        .set({ ...fields, updatedAt: sql`now()` })
        .where(eq(clients.id, id)).returning();
      if (updated) await saveResidence(tx, id, liveAddress);
      return updated;
    });
    if (!row) return reply.code(404).send({ error: "not found" });

    // Отдельные сообщения для значимых флагов
    let summary = `Обновлена карточка клиента «${row.name}»`;
    if (liveAddress !== undefined) {
      summary = (liveAddress ? "Уточнён адрес проживания клиента «" : "Адрес проживания нужно уточнить у клиента «") + row.name + "»";
    }
    if (parsed.data.blacklisted === true) {
      summary = `Клиент «${row.name}» добавлен в чёрный список${parsed.data.blacklistReason ? `: ${parsed.data.blacklistReason}` : ""}`;
    } else if (parsed.data.blacklisted === false) {
      summary = `Клиент «${row.name}» убран из чёрного списка`;
    } else if (parsed.data.unreachable === true) {
      summary = `Клиент «${row.name}» помечен «не выходит на связь»`;
    } else if (parsed.data.unreachable === false) {
      summary = `С клиентом «${row.name}» снова на связи`;
    }

    await logActivity(req, {
      entity: "client",
      entityId: id,
      action: "updated",
      summary,
    });
    return row;
  });

  /**
   * GET /api/clients/:id/statement?format=html|docx
   * Финансовая выписка по клиенту: все аренды, платежи, акты ущерба,
   * история частичных оплат, остатки долга. Для суда и претензий.
   */
  app.get<{
    Params: { id: string };
    Querystring: { format?: string };
  }>("/:id/statement", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id))
      return reply.code(400).send({ error: "bad id" });
    const bundle = await loadStatementBundle(id);
    if (!bundle) return reply.code(404).send({ error: "not found" });
    const format = req.query.format === "docx" ? "docx" : "html";
    if (format === "html") {
      const html = renderStatementHtml(bundle);
      reply
        .header("Content-Type", "text/html; charset=utf-8")
        .removeHeader("X-Frame-Options")
        .header(
          "Content-Security-Policy",
          "frame-ancestors 'self' https://crm.hulkbike.ru https://crm.104-128-128-96.sslip.io",
        );
      return reply.send(html);
    }
    const wordHtml = renderStatementHtmlForWord(bundle);
    const filename = `Финансовая выписка ${bundle.client.name}.doc`;
    reply
      .header("Content-Type", "application/msword; charset=utf-8")
      .header(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      );
    return reply.send(wordHtml);
  });

  /* ============================================================
   *  v0.3.9 — баланс депозита клиента (charge / spend / get).
   *
   *  Депозит — неиспользованные средства, которые автоматически
   *  подтянутся в счёт следующей оплаты аренды. Не путать с залогом
   *  под скутер (rentals.deposit).
   * ============================================================ */

  app.get<{ Params: { id: string } }>("/:id/deposit", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const wallet = await readDeposit(db, id);
    if (!wallet) return reply.code(404).send({ error: "not found" });
    return wallet;
  });

  /** Зачислить средства на депозит (например — переплата при оплате). */
  app.post<{
    Params: { id: string };
    Body: { amount: number; comment?: string; rentalId?: number };
  }>("/:id/deposit/charge", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const Body = z.object({
      source:z.literal("prepayment").default("prepayment"),
      amount: z.number().int().positive(),
      paidAt: z.string().datetime().optional(),
      method: z.enum(["cash","transfer","mixed"]).optional(),
      split: z.object({cash:z.number().int().positive(),transfer:z.number().int().positive()}).optional(),
      expectedBalance: z.number().int().nonnegative().optional(),
      comment: z.string().max(500).optional(),
      rentalId: z.number().int().positive().optional(),
    });
    const parsed = Body.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "validation", issues: parsed.error.issues });
    }
    const {amount, method, split, rentalId, expectedBalance, source} = parsed.data;
    if(!method)return reply.code(400).send({error:"payment_method_required",message:"Укажите способ внесения предоплаты."});
    const paidAt = parsed.data.paidAt ? new Date(parsed.data.paidAt) : new Date();
    if (localDay(paidAt) > localDay(new Date()) || (method === "mixed") !== !!split ||
        (split && split.cash + split.transfer !== amount)) return reply.code(400).send({error:"validation"});
    return db.transaction(async tx => {
      const [policy]=await tx.execute(sql`SELECT value FROM app_settings WHERE key='deposit_topup' FOR SHARE`);
      if(policy?.value!=="true")return reply.code(403).send({error:"topup_disabled",message:"Директор отключил пополнение депозита вручную."});
      if (rentalId) {
        const [r] = await tx.select({clientId:rentals.clientId,startAt:rentals.startAt}).from(rentals)
          .where(eq(rentals.id,rentalId)).for("update");
        if (!r || r.clientId !== id || localDay(paidAt) < localDay(r.startAt))
          return reply.code(409).send({error:"invalid_rental",message:"Проверьте клиента и дату платежа."});
      }
      const [row] = await tx
        .update(clients)
        .set({depositBalance:sql`${clients.depositBalance} + ${amount}`})
        .where(and(eq(clients.id,id), expectedBalance == null ? undefined : eq(clients.depositBalance,expectedBalance)))
        .returning({id:clients.id,balance:clients.depositBalance,name:clients.name});
      if (!row) return reply.code(409).send({error:"balance_changed",message:"Остаток изменился. Обновите карточку."});
      const lot=await registerSurplus(tx,id,rentalId??null,amount,"prepayment");
      await logActivity(req, {
        entity: "client", entityId:id, action:"deposit_charged",
        summary: `Депозит +${amount} ₽: ${row.name}${parsed.data.comment ? ` (${parsed.data.comment})` : ""}`,
        meta: {rentalId,amount,method,split,source,surplusId:lot.id,expiresAt:lot.expiresAt,paidOn:localDay(paidAt),paidAt:paidAt.toISOString()},
      },tx);
      return row;
    });
  });

  // Отдельное списание без платежа обходило правила директора и не позволяло отменить операцию целиком.
  app.post("/:id/deposit/spend", async (_req, reply) => reply.code(409).send({
    error: "payment_required",
    message: "Выберите депозит в форме оплаты. Сумма спишется вместе с платежом.",
  }));

  /**
   * Выдать депозит клиенту (вернуть наличными). v0.6.51: депозит — это
   * «лишние» деньги клиента (переплаты, излишки коррекций). Оператор может
   * выдать их клиенту целиком или частично. Дебетует depositBalance, выдача
   * капается остатком (нельзя выдать больше, чем лежит).
   */
  app.post<{
    Params: { id: string };
    Body: { amount: number; comment?: string };
  }>("/:id/deposit/payout", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const Body = z.object({
      amount: z.number().int().positive(),
      comment: z.string().max(500).optional(),
    });
    const parsed = Body.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "validation", issues: parsed.error.issues });
    }
    const [before] = await db
      .select({ balance: clients.depositBalance, name: clients.name })
      .from(clients)
      .where(eq(clients.id, id));
    if (!before) return reply.code(404).send({ error: "not found" });
    const payout = parsed.data.amount;
    if (payout <= 0) {
      return reply.code(400).send({ error: "no_balance" });
    }
    if (!await requireDirectorApproval(app, req, reply, "wallet_payout", () => ({
      summary: "Выдать с депозита · " + before.name,
      facts: [{label:"Клиент",value:before.name},{label:"Доступно",value:before.balance+" ₽"},
        {label:"Выдать",value:payout+" ₽"},{label:"Останется",value:(before.balance-payout)+" ₽"}],
    }))) return;
    return db.transaction(async tx => {
    const [row] = await tx
      .update(clients)
      .set({
        depositBalance: sql`${clients.depositBalance} - ${payout}`,
      })
      .where(and(eq(clients.id, id), eq(clients.depositBalance,before.balance), sql`${clients.depositBalance} >= ${payout}`))
      .returning({ id: clients.id, balance: clients.depositBalance, name: clients.name });
    if (!row) return reply.code(409).send({ error: "no_balance", message: "Недостаточно средств на депозите. Обновите карточку." });
    await logActivity(req, {
      entity: "client",
      entityId: id,
      action: "deposit_paid_out",
      summary: `Депозит выдан клиенту −${payout} ₽: ${before.name}${parsed.data.comment ? ` (${parsed.data.comment})` : ""}`,
      meta:{amount:payout,before:before.balance,after:row.balance},
    },tx);
    return row;
    });
  });
}
