import { reservedIncomeName, saleIncome } from "../services/saleIncome.js";
import { isDirectorSession, requireDirectorApproval } from "./approvals.js";
import { lockBonuses, payrollResult, publicPayroll, registerBonus } from "./payrollBonus.js";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  debtorPayments, debtors, payments, buyoutDeals, buyoutPayments,
  billingPeriodAnchors,
  financeCategories,
  financeEntries,
  financePayroll,
  financePeople,
  financeRecurring,
  saleDeals,
} from "../db/schema.js";
import { logActivity, type DiffPayload } from "../services/activityLog.js";
import { requirePermission } from "../auth/plugin.js";
import {
  periodFor,
  toISODate,
  type BillingAnchorRow,
} from "../services/billingPeriod.js";

/**
 * Блок «Финансы» (задание заказчика 20.09) — форма ДДС.
 *
 * Зачем: видеть, откуда деньги приходят и куда уходят, и сравнивать периоды,
 * чтобы усиливать сильные направления и резать слабые места.
 *
 * Три договорённости, на которых стоит блок:
 *
 * 1. Продажи учитываем при чтении по дате подписания. Второй записи
 *    в finance_entries нет. Аренда и ремонт пока вносятся вручную.
 * 2. **Период — общий.** Берём расчётный период CRM (у заказчика с 15-го по
 *    15-е). Своего календаря у блока нет, иначе в системе будет два разных
 *    «месяца». Ключ периода (`periodKey`) — дата первого дня, YYYY-MM-DD.
 * 3. Ручная строка редактируется на месте, удаление мягкое
 *    и возвращается кнопкой «Отменить»; постоянные издержки и ФОТ правятся
 *    в своём периоде, не задевая прошлые.
 *
 * Постоянные издержки: шаблон (`finance_recurring`) сам разворачивается в
 * запись периода при первом открытии этого периода — без крона и без
 * «забыли перенести». Повтор защищён уникальным индексом
 * (recurring_id, period_key).
 */

const financeOnly = requirePermission("data.finance");

/* ──────────────── период ──────────────── */

async function anchors(): Promise<BillingAnchorRow[]> {
  const rows = await db
    .select()
    .from(billingPeriodAnchors)
    .orderBy(asc(billingPeriodAnchors.effectiveFrom));
  return rows.map((r) => ({
    id: r.id,
    effectiveFrom:
      typeof r.effectiveFrom === "string"
        ? r.effectiveFrom
        : toISODate(r.effectiveFrom as unknown as Date),
    ruleStartDay: r.ruleStartDay,
    kind: r.kind as "regular" | "transition",
    transitionEndDate: r.transitionEndDate
      ? typeof r.transitionEndDate === "string"
        ? r.transitionEndDate
        : toISODate(r.transitionEndDate as unknown as Date)
      : null,
  }));
}

function businessDate(at = new Date()): Date {
  return parseISO(at.toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" }));
}

function parseISO(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
}

/** Ключ периода, в который попадает дата. */
function keyOf(date: Date, a: BillingAnchorRow[]): string {
  return toISODate(periodFor(date, a).start);
}

/** Границы периода по его ключу: [начало, конец включительно]. */
function boundsOf(key: string, a: BillingAnchorRow[]): { from: string; to: string } {
  const p = periodFor(parseISO(key), a);
  const lastDay = new Date(p.end.getTime() - 86_400_000);
  return { from: toISODate(p.start), to: toISODate(lastDay) };
}

/** Ключи N последних периодов, начиная с того, где сейчас `from`. */
function keysBack(from: Date, n: number, a: BillingAnchorRow[]): string[] {
  const out: string[] = [];
  let cur = periodFor(from, a);
  for (let i = 0; i < n; i++) {
    out.push(toISODate(cur.start));
    cur = periodFor(new Date(cur.start.getTime() - 86_400_000), a);
  }
  return out;
}

/* ──────────────── развёртка постоянных издержек и ФОТ ──────────────── */

/**
 * Разворачивает в период всё, что должно там быть само: постоянные издержки
 * и строки ФОТ по активным людям. Идемпотентно — повторный вызов ничего не
 * добавляет. Будущие периоды не трогаем: деньги за них ещё не тратились.
 */
async function materialize(periodKey: string, a: BillingAnchorRow[]): Promise<void> {
  const { from } = boundsOf(periodKey, a);
  if (periodKey > toISODate(businessDate())) return;

  const templates = await db
    .select()
    .from(financeRecurring)
    .where(and(eq(financeRecurring.active, true), isNull(financeRecurring.archivedAt)));
  // Удалённая вручную строка не должна воскресать после обновления экрана.
  const existing = new Set((await db.select({ id: financeEntries.recurringId })
    .from(financeEntries).where(eq(financeEntries.periodKey, periodKey))).map(r => r.id));
  for (const t of templates) {
    if (existing.has(t.id)) continue;
    if (t.startPeriod > periodKey) continue;
    await db
      .insert(financeEntries)
      .values({
        kind: t.kind,
        categoryId: t.categoryId,
        name: t.name,
        amount: t.amount,
        at: from,
        periodKey,
        source: "recurring",
        recurringId: t.id,
        note: t.note,
      })
      .onConflictDoNothing();
  }

  // Не переносим сегодняшнюю привязку в старые ведомости. Чтение сотрудника
  // и вставка атомарны относительно его исключения из ФОТ.
  const { to } = boundsOf(periodKey,a);
  const current = keyOf(businessDate(),a);
  await db.execute(sql`
    INSERT INTO finance_payroll (period_key,person_id,person_name,salary,sales_pct,sale_manager_id)
    SELECT ${periodKey},id,name,salary_default,sales_pct,
      CASE WHEN ${periodKey}::text = ${current}::text THEN sale_manager_id END
    FROM finance_people WHERE active AND archived_at IS NULL
      AND (created_at AT TIME ZONE 'Europe/Moscow')::date <= ${to}::date
    FOR SHARE ON CONFLICT DO NOTHING
  `);
}

/* ──────────────── схемы тела запросов ──────────────── */

// Старые просмотры отчёта создавали оклады до появления сотрудника.
// Не удаляем историю и никогда не прячем записи с ручными изменениями.
async function actualPayroll(items: (typeof financePayroll.$inferSelect)[], a: BillingAnchorRow[]) {
  const people = await db.select().from(financePeople);
  const started = new Map(people.map(p => [p.id, keyOf(businessDate(p.createdAt), a)]));
  return items.filter(row => !row.personId || row.periodKey >= (started.get(row.personId) ?? "") ||
    row.createdAt.getTime() !== row.updatedAt.getTime() || row.salesBase || row.salesBonus || row.note);
}

const automaticSale = {
  error: "sale_income",
  message: "Продажи, выкуп и погашения долгов учитываются автоматически. Откройте исходную операцию.",
};

// Единый список для дат, расчётных периодов, детализации, графиков и сравнений.
// Выборка без соединений с платежами, файлами, менеджерами или комплектацией.
async function entriesBetween(from: string, to: string, a: BillingAnchorRow[]) {
  const [category] = await db.select({ id: financeCategories.id }).from(financeCategories)
    .where(eq(financeCategories.systemKey, "sale"));
  if (!category) throw new Error("Не настроена категория продаж техники");
  const [manual, sales] = await Promise.all([
    db.select().from(financeEntries).where(and(
      isNull(financeEntries.deletedAt), gte(financeEntries.at, from), lte(financeEntries.at, to),
    )),
    db.select({
      id: saleDeals.id, price: saleDeals.price, urgent: sql<boolean>`false`,
      scooterName: saleDeals.scooterName, modelName: saleDeals.modelName,
      payCash: saleDeals.payCash, payTransfer: saleDeals.payTransfer,
      at: sql<string>`to_char(${saleDeals.soldAt} at time zone 'Europe/Moscow', 'YYYY-MM-DD')`,
      createdAt: saleDeals.soldAt,
    }).from(saleDeals).where(and(
      eq(saleDeals.status, "signed"),
      sql`${saleDeals.soldAt} >= (${from}::date::timestamp at time zone 'Europe/Moscow')`,
      sql`${saleDeals.soldAt} < ((${to}::date + 1)::timestamp at time zone 'Europe/Moscow')`,
    )),
  ]);
  const [debtCategory] = await db.select({id:financeCategories.id}).from(financeCategories).where(eq(financeCategories.systemKey,"debtor"));
  if (!debtCategory) throw new Error("Не настроена категория погашения долгов");
  // Кассовый приход отображаем один раз на всю операцию, независимо от числа оснований.
  const receipts = await db.select({
    id:sql<number>`min(${debtorPayments.id})`.mapWith(Number),
    debtorId:sql<number>`min(${debtors.id})`.mapWith(Number),
    name:sql<string>`string_agg(${debtors.caseNumber}, ', ' ORDER BY ${debtors.id})`,
    at:sql<string>`to_char(min(${debtorPayments.paidAt}) at time zone 'Europe/Moscow','YYYY-MM-DD')`,
    createdAt:sql<string>`min(${debtorPayments.paidAt})`,
    amount:sql<number>`sum(${debtorPayments.paidAmount})`.mapWith(Number),
    cash:sql<number>`sum(case when ${debtorPayments.paidMethod}='cash' then ${debtorPayments.paidAmount} else coalesce(${debtorPayments.cashAmount},0) end)`.mapWith(Number),
  }).from(debtorPayments).innerJoin(debtors,eq(debtors.id,debtorPayments.debtorId)).where(and(
    sql`${debtorPayments.receiptId} is not null`,
    sql`${debtorPayments.paidAt} >= (${from}::date::timestamp at time zone 'Europe/Moscow')`,
    sql`${debtorPayments.paidAt} < ((${to}::date + 1)::timestamp at time zone 'Europe/Moscow')`,
  )).groupBy(debtorPayments.receiptId);
  // Деньги по открытому делу могут принять и в карточке аренды. Учитываем их
  // по id исходного платежа один раз. Обратные строки от /debtors/receipt
  // уже вошли в receipts. Старые операции без распределения не переклассифицируем.
  const rentalReceipts = await db.selectDistinctOn([payments.id], {
    id: debtorPayments.id,
    debtorId: debtors.id,
    name: debtors.caseNumber,
    at: sql<string>`to_char(${payments.paidAt} at time zone 'Europe/Moscow','YYYY-MM-DD')`,
    createdAt: sql<string>`${payments.paidAt}::text`,
    amount: payments.amount,
    cash: sql<number>`case when ${payments.method}='cash' then ${payments.amount} else 0 end`.mapWith(Number),
  }).from(debtorPayments)
    .innerJoin(debtors, eq(debtors.id, debtorPayments.debtorId))
    .innerJoin(payments, eq(payments.id, debtorPayments.sourcePaymentId))
    .where(and(
      isNull(debtorPayments.receiptId), isNull(payments.debtorReceiptId),
      sql`${debtorPayments.scheduleAllocations} is not null`,
      eq(payments.paid,true), eq(payments.excludedFromRevenue,false),
      sql`${payments.amount} > 0 and ${payments.method} <> 'deposit'`,
      sql`${payments.paidAt} >= ${debtors.createdAt}`,
      sql`${payments.paidAt} >= (${from}::date::timestamp at time zone 'Europe/Moscow')`,
      sql`${payments.paidAt} < ((${to}::date + 1)::timestamp at time zone 'Europe/Moscow')`,
    )).orderBy(payments.id,desc(debtors.createdAt),desc(debtorPayments.id));
  const income = [...receipts,...rentalReceipts].map(r=>({
    ...r, id: -10_000_000_000-r.id, kind:"income" as const, categoryId:debtCategory.id,source:"debtor" as const,
    name:"Погашение долга · "+r.name, periodKey:toISODate(periodFor(new Date(r.at+"T12:00:00"),a).start),
    recurringId:null,note:null,transfer:r.amount-r.cash,
  }));
  const direct = await db.select({id:buyoutPayments.id, buyoutDealId:buyoutPayments.dealId,
    categoryId:financeCategories.id, name:buyoutDeals.scooterName,
    at:sql<string>`to_char(${buyoutPayments.paidAt} at time zone 'Europe/Moscow','YYYY-MM-DD')`,
    createdAt:buyoutPayments.paidAt, amount:buyoutPayments.amount, cash:buyoutPayments.cashAmount,
    transfer:buyoutPayments.transferAmount,
  }).from(buyoutPayments).innerJoin(buyoutDeals,eq(buyoutDeals.id,buyoutPayments.dealId))
    .innerJoin(financeCategories,eq(financeCategories.systemKey,"buyout")).where(and(
      eq(buyoutPayments.directReceipt,true),
      sql`${buyoutPayments.paidAt} >= (${from}::date::timestamp at time zone 'Europe/Moscow')`,
      sql`${buyoutPayments.paidAt} < ((${to}::date + 1)::timestamp at time zone 'Europe/Moscow')`,
    ));
  const buyouts = direct.map(r=>({...r, id:-20_000_000_000-r.id,kind:"income" as const,
    source:"buyout" as const, name:"Выкуп №"+r.buyoutDealId+" · "+(r.name ?? "Платёж"),
    periodKey:toISODate(periodFor(new Date(r.at+"T12:00:00"),a).start), recurringId:null,note:null,
  }));
  return [...manual, ...income, ...buyouts, ...sales.map(d => ({ ...saleIncome(d, category.id, a), createdAt: d.createdAt }))]
    .sort((x, y) => y.at.localeCompare(x.at) || Math.abs(y.id) - Math.abs(x.id));
}

async function automaticCategory(id: number | null | undefined) {
  if (!id) return false;
  const [c] = await db.select({ systemKey: financeCategories.systemKey }).from(financeCategories)
    .where(eq(financeCategories.id, id));
  return c?.systemKey != null;
}

async function validCategories(rows: { kind: string; categoryId?: number | null }[]) {
  const cats = await db.select().from(financeCategories).where(isNull(financeCategories.archivedAt));
  return rows.every(row => cats.some(c => c.kind === row.kind && c.id === row.categoryId));
}

const CategoryBody = z
  .object({
    kind: z.enum(["income", "expense"]),
    name: z.string().trim().min(1).max(120),
    monthlyBudget: z.number().int().min(0).max(1000000000).nullable().optional(),
    fixed: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(9999).optional(),
  })
  .strict();

const EntryBody = z
  .object({
    separateFromSale: z.number().int().positive().optional(),
    kind: z.enum(["income", "expense"]),
    categoryId: z.number().int().positive().nullable().optional(),
    name: z.string().trim().min(1).max(200),
    amount: z.number().int().min(0).max(1_000_000_000),
    at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    note: z.string().max(500).nullable().optional(),
  })
  .strict();

// Разные поступления могут совпасть по дате и сумме. Требуем явного подтверждения
// для конкретной продажи, но не удаляем и не объединяем операции по совпадению.
async function saleConflict(rows: {
  kind: string; at: string; amount: number; separateFromSale?: number;
}[]) {
  const dates = [...new Set(rows.filter(r => r.kind === "income").map(r => r.at))];
  if (!dates.length) return null;
  const day = sql<string>`to_char(${saleDeals.soldAt} at time zone 'Europe/Moscow', 'YYYY-MM-DD')`;
  const signed = await db.select({
    id: saleDeals.id, price: saleDeals.price, cash: saleDeals.payCash, transfer: saleDeals.payTransfer, day,
  }).from(saleDeals).where(and(eq(saleDeals.status, "signed"), inArray(day, dates)))
    .orderBy(desc(saleDeals.id));
  const conflicts = rows.flatMap((r, index) => {
    if (r.kind !== "income" || r.amount <= 0) return [];
    const found = signed.find(d => d.day === r.at && (r.amount === d.price ||
      (d.cash + d.transfer === d.price && (r.amount === d.cash || r.amount === d.transfer))));
    return !found || r.separateFromSale === found.id ? [] : [{ index, id: found.id, at: r.at, amount: r.amount }];
  });
  return conflicts.length ? {
    error: "sale_overlap", conflicts, message: "Такая сумма уже учтена в продажах. Проверьте поступление.",
  } : null;
}

const RecurringBody = z
  .object({
    kind: z.enum(["income", "expense"]).optional(),
    categoryId: z.number().int().positive().nullable().optional(),
    name: z.string().trim().min(1).max(200),
    amount: z.number().int().min(0).max(1_000_000_000),
    startPeriod: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    active: z.boolean().optional(),
    note: z.string().max(500).nullable().optional(),
  })
  .strict();

const PersonBody = z
  .object({
    name: z.string().trim().min(1).max(120),
    role: z.string().max(120).nullable().optional(),
    salaryDefault: z.number().int().min(0).max(100_000_000).optional(),
    salesPct: z.number().int().min(0).max(100).optional(),
    active: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(9999).optional(),
  })
  .strict();

const PayrollBody = z
  .object({
    rememberSalary: z.boolean().optional(),
    salary: z.number().int().min(0).max(100_000_000).optional(),
    salesBonus: z.number().int().min(0).max(100_000_000).optional(),
    note: z.string().max(500).nullable().optional(),
  })
  .strict();

const money = (n: number) => `${n.toLocaleString("ru-RU")} ₽`;
const kindWord = (k: string) => (k === "income" ? "приход" : "расход");

export async function financeRoutes(app: FastifyInstance) {
  app.addHook("preHandler", financeOnly);
  registerBonus(app, async () => {
    const a = await anchors();
    return {current:keyOf(businessDate(),a),bounds:key=>boundsOf(key,a)};
  });

  /* ── категории ── */

  app.get("/categories", async () => {
    const items = await db
      .select()
      .from(financeCategories)
      .where(isNull(financeCategories.archivedAt))
      .orderBy(asc(financeCategories.kind), asc(financeCategories.sortOrder), asc(financeCategories.id));
    return { items };
  });

  app.post("/categories", async (req, reply) => {
    const parsed = CategoryBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "bad_request" });
    if (parsed.data.kind === "income" && reservedIncomeName(parsed.data.name)) return reply.code(409).send(automaticSale);
    const [row] = await db.insert(financeCategories).values(parsed.data).returning();
    await logActivity(req, {
      entity: "finance",
      entityId: row!.id,
      action: "created",
      summary: `Финансы: добавлена категория «${row!.name}» (${kindWord(row!.kind)})`,
    });
    return reply.code(201).send({ item: row });
  });

  app.patch<{ Params: { id: string } }>("/categories/:id", async (req, reply) => {
    const id = Number(req.params.id);
    const parsed = CategoryBody.partial().safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "bad_request" });
    const [before] = await db.select().from(financeCategories).where(eq(financeCategories.id, id));
    if (!before) return reply.code(404).send({ error: "not_found" });
    if (before.systemKey != null || ((parsed.data.kind ?? before.kind) === "income" &&
        reservedIncomeName(parsed.data.name ?? before.name))) return reply.code(409).send(automaticSale);
    const [row] = await db
      .update(financeCategories)
      .set(parsed.data)
      .where(eq(financeCategories.id, id))
      .returning();
    const diff: DiffPayload = {};
    if (parsed.data.name && parsed.data.name !== before.name) {
      diff.name = { label: "Название", from: before.name, to: parsed.data.name, kind: "text" };
    }
    if (parsed.data.monthlyBudget !== undefined && parsed.data.monthlyBudget !== before.monthlyBudget) {
      diff.budget = { label: "Бюджет на месяц", from: before.monthlyBudget == null ? "Без лимита" : money(before.monthlyBudget),
        to: parsed.data.monthlyBudget == null ? "Без лимита" : money(parsed.data.monthlyBudget), kind: "text" };
    }
    if (parsed.data.fixed !== undefined && parsed.data.fixed !== before.fixed) {
      diff.fixed = {
        label: "Постоянная категория",
        from: before.fixed ? "да" : "нет",
        to: parsed.data.fixed ? "да" : "нет",
        kind: "text",
      };
    }
    await logActivity(req, {
      entity: "finance",
      entityId: id,
      action: "updated",
      summary: `Финансы: категория «${before.name}» изменена`,
      diff: Object.keys(diff).length ? diff : undefined,
    });
    return { item: row };
  });

  app.delete<{ Params: { id: string } }>("/categories/:id", async (req, reply) => {
    const id = Number(req.params.id);
    const [before] = await db.select().from(financeCategories).where(eq(financeCategories.id, id));
    if (!before) return reply.code(404).send({ error: "not_found" });
    if (before.systemKey != null) return reply.code(409).send(automaticSale);
    const [linked] = await db.select({name:financeRecurring.name}).from(financeRecurring)
      .where(and(eq(financeRecurring.categoryId,id),isNull(financeRecurring.archivedAt))).limit(1);
    if (linked) return reply.code(409).send({error:"category_in_use",
      message:"Сначала смените категорию у постоянного платежа «"+linked.name+"»."});
    const usedRows = await db
      .select({ used: sql<number>`count(*)::int` })
      .from(financeEntries)
      .where(and(eq(financeEntries.categoryId, id), isNull(financeEntries.deletedAt)));
    const used = usedRows[0]?.used ?? 0;
    await db
      .update(financeCategories)
      .set({ archivedAt: new Date() })
      .where(eq(financeCategories.id, id));
    await logActivity(req, {
      entity: "finance",
      entityId: id,
      action: "deleted",
      summary: `Финансы: категория «${before.name}» убрана из списка${used ? ` (движений с ней: ${used} — они остались)` : ""}`,
    });
    return { ok: true, used };
  });

  /* ── движения денег ── */

  app.get<{ Querystring: { period?: string; back?: string; from?: string; to?: string } }>(
    "/entries",
    async (req) => {
    const a = await anchors();
    const periodKey = req.query.period ?? keyOf(businessDate(), a);
    const back = Math.min(36, Math.max(1, Number(req.query.back ?? 13)));
    // Свой диапазон дат (правка 20.09): смотрим «за своё», а не только за
    // расчётный период. Разворачиваем постоянные издержки во всех периодах,
    // которые диапазон задевает, — иначе в «своём» периоде их не будет.
    if (req.query.from && req.query.to) {
      const from = req.query.from;
      const to = req.query.to;
      const keys: string[] = [];
      let cur = periodFor(parseISO(from), a);
      while (cur.start.getTime() <= parseISO(to).getTime()) {
        const k = toISODate(cur.start);
        keys.push(k);
        await materialize(k, a);
        cur = periodFor(new Date(cur.end.getTime() + 1), a);
        if (keys.length > 60) break;
      }
      const items = await entriesBetween(from, to, a);
      return { items, periodKey: keys[0] ?? periodKey, periods: [...keys].reverse(), bounds: { from, to } };
    }
    await materialize(periodKey, a);
    const keys = keysBack(parseISO(periodKey), back, a);
    const oldest = keys[keys.length - 1]!;
    const { to } = boundsOf(periodKey, a);
    const items = await entriesBetween(boundsOf(oldest, a).from, to, a);
    return { items, periodKey, periods: keys, bounds: boundsOf(periodKey, a) };
  },
  );

  app.post("/entries", async (req, reply) => {
    const parsed = EntryBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "bad_request" });
    if (await automaticCategory(parsed.data.categoryId)) return reply.code(409).send(automaticSale);
    if (!await validCategories([parsed.data])) return reply.code(400).send({ error: "category", message: "Выберите категорию операции" });
    const conflict = await saleConflict([parsed.data]);
    if (conflict) return reply.code(409).send(conflict);
    const { separateFromSale: _sale, ...entry } = parsed.data;
    const a = await anchors();
    const periodKey = keyOf(parseISO(parsed.data.at), a);
    const [row] = await db
      .insert(financeEntries)
      .values({
        ...entry,
        periodKey,
        createdBy: req.user?.userId ?? null,
      })
      .returning();
    await logActivity(req, {
      entity: "finance",
      entityId: row!.id,
      action: "created",
      summary: `Финансы: ${kindWord(row!.kind)} «${row!.name}» ${money(row!.amount)} от ${row!.at}`,
    });
    return reply.code(201).send({ item: row });
  });

  /**
   * Пачка строк из окна ввода (правка 20.09): оператор набирает несколько
   * движений подряд и отправляет их одной кнопкой. Пишем разом — и в журнал
   * одной записью, иначе хронология забивается десятком одинаковых строк.
   */
  app.post("/entries/bulk", async (req, reply) => {
    const parsed = z
      .object({ items: z.array(EntryBody).min(1).max(100) })
      .strict()
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "bad_request" });
    const auto = await db.select({ id: financeCategories.id }).from(financeCategories)
      .where(inArray(financeCategories.systemKey, ["sale","debtor","buyout"]));
    if (parsed.data.items.some(r => auto.some(c=>c.id === r.categoryId))) return reply.code(409).send(automaticSale);
    if (!await validCategories(parsed.data.items)) return reply.code(400).send({ error: "category", message: "Выберите категорию операции" });
    const conflict = await saleConflict(parsed.data.items);
    if (conflict) return reply.code(409).send(conflict);
    const a = await anchors();
    const rows = await db
      .insert(financeEntries)
      .values(
        parsed.data.items.map(({ separateFromSale: _sale, ...it }) => ({
          ...it,
          periodKey: keyOf(parseISO(it.at), a),
          createdBy: req.user?.userId ?? null,
        })),
      )
      .returning();
    const total = rows.reduce((s, r) => s + r.amount, 0);
    const kinds = new Set(rows.map((r) => r.kind));
    const word = kinds.size === 1 ? kindWord([...kinds][0]!) : "движения";
    await logActivity(req, {
      entity: "finance",
      entityId: rows[0]!.id,
      action: "created",
      summary: `Финансы: внесено ${word} — ${rows.length} ${rows.length === 1 ? "строка" : "строк"} на ${money(total)}`,
      meta: { items: rows.map((r) => ({ name: r.name, amount: r.amount, at: r.at })) },
    });
    return reply.code(201).send({ items: rows });
  });

  /** Откат пачки: кнопка «Отменить» в тосте убирает все внесённые строки. */
  app.post("/entries/bulk-delete", async (req, reply) => {
    const parsed = z
      .object({ ids: z.array(z.number().int().positive()).min(1).max(100) })
      .strict()
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "bad_request" });
    const rows = await db.select().from(financeEntries)
      .where(and(inArray(financeEntries.id, parsed.data.ids), isNull(financeEntries.deletedAt)))
      .orderBy(asc(financeEntries.id));
    if (rows.length !== new Set(parsed.data.ids).size)
      return reply.code(409).send({ error: "refresh_entries" });
    if (!await requireDirectorApproval(app, req, reply, "finance_delete", () => ({
      summary: "Удалить операции · " + rows.length,
      facts: ["income", "expense"].map(kind => {
        const batch = rows.filter(r => r.kind === kind);
        return { label: kindWord(kind) + " · " + batch.length,
          value: money(batch.reduce((sum, r) => sum + r.amount, 0)) };
      }).concat([{ label: "Операции", value: rows.map(r => "№" + r.id).join(", ") }]),
    }))) return;
    await db
      .update(financeEntries)
      .set({ deletedAt: new Date() })
      .where(inArray(financeEntries.id, parsed.data.ids));
    await logActivity(req, {
      entity: "finance",
      entityId: parsed.data.ids[0]!,
      action: "deleted",
      summary: `Финансы: отменено внесение — убрано ${parsed.data.ids.length} строк`,
    });
    return { ok: true };
  });

  app.patch<{ Params: { id: string } }>("/entries/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (id < 0) return reply.code(409).send(automaticSale);
    const parsed = EntryBody.partial().safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "bad_request" });
    const [before] = await db.select().from(financeEntries).where(eq(financeEntries.id, id));
    if (!before || before.deletedAt) return reply.code(404).send({ error: "not_found" });
    // Старый ручной приход остаётся доступен для исправления, перенести сюда другую строку нельзя.
    if (parsed.data.categoryId !== before.categoryId && await automaticCategory(parsed.data.categoryId))
      return reply.code(409).send(automaticSale);
    if ((parsed.data.categoryId !== undefined || parsed.data.kind) && !await validCategories([{ ...before, ...parsed.data }]))
      return reply.code(400).send({ error: "category", message: "Выберите категорию операции" });
    const { separateFromSale, ...patch } = parsed.data;
    const updated = { ...before, ...patch };
    if (updated.amount !== before.amount || updated.at !== before.at || updated.kind !== before.kind) {
      const conflict = await saleConflict([{ ...updated, separateFromSale }]);
      if (conflict) return reply.code(409).send(conflict);
    }
    const a = await anchors();
    const next: Record<string, unknown> = { ...patch, updatedAt: new Date() };
    if (parsed.data.at) next.periodKey = keyOf(parseISO(parsed.data.at), a);
    const diff: DiffPayload = {};
    if (parsed.data.amount !== undefined && parsed.data.amount !== before.amount) {
      diff.amount = {
        label: "Сумма",
        from: money(before.amount),
        to: money(parsed.data.amount),
        kind: "text",
      };
    }
    if (parsed.data.name && parsed.data.name !== before.name) {
      diff.name = { label: "Наименование", from: before.name, to: parsed.data.name, kind: "text" };
    }
    if (parsed.data.at && parsed.data.at !== before.at) {
      diff.at = { label: "Дата", from: before.at, to: parsed.data.at, kind: "text" };
    }
    if (
      parsed.data.categoryId !== undefined &&
      parsed.data.categoryId !== before.categoryId
    ) {
      const names = await db
        .select({ id: financeCategories.id, name: financeCategories.name })
        .from(financeCategories);
      const nm = (cid: number | null) => names.find((n) => n.id === cid)?.name ?? "без категории";
      diff.categoryId = {
        label: "Категория",
        from: nm(before.categoryId),
        to: nm(parsed.data.categoryId ?? null),
        kind: "text",
      };
    }
    if (parsed.data.kind && parsed.data.kind !== before.kind)
      diff.kind = { label: "Тип операции", from: kindWord(before.kind), to: kindWord(parsed.data.kind), kind: "text" };
    if (parsed.data.note !== undefined && parsed.data.note !== before.note)
      diff.note = { label: "Комментарий", from: before.note ?? "—", to: parsed.data.note ?? "—", kind: "text" };
    if (!await requireDirectorApproval(app, req, reply, "finance_edit", () => ({
      summary: "Изменить " + kindWord(before.kind) + " «" + before.name + "»",
      facts: [{ label: "Операция №" + id, value: before.at + " · " + money(before.amount) },
        ...Object.values(diff).map(f => ({ label: f.label, from: String(f.from), to: String(f.to) }))],
    }))) return;
    const [row] = await db
      .update(financeEntries)
      .set(next)
      .where(and(eq(financeEntries.id, id), isNull(financeEntries.deletedAt)))
      .returning();
    if (!row) return reply.code(409).send({ error: "refresh_entries" });
    await logActivity(req, {
      entity: "finance",
      entityId: id,
      action: "updated",
      summary: `Финансы: правка — ${kindWord(before.kind)} «${before.name}»`,
      diff: Object.keys(diff).length ? diff : undefined,
    });
    return { item: row };
  });

  /** Мягкое удаление: строка возвращается кнопкой «Отменить». */
  app.delete<{ Params: { id: string } }>("/entries/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (id < 0) return reply.code(409).send(automaticSale);
    const [before] = await db.select().from(financeEntries).where(eq(financeEntries.id, id));
    if (!before || before.deletedAt) return reply.code(404).send({ error: "not_found" });
    if (!await requireDirectorApproval(app, req, reply, "finance_delete", () => ({
      summary: "Удалить " + kindWord(before.kind) + " «" + before.name + "»",
      facts: [{ label: "Операция №" + id, value: before.at }, { label: before.name, value: money(before.amount) }],
    }))) return;
    await db
      .update(financeEntries)
      .set({ deletedAt: new Date() })
      .where(eq(financeEntries.id, id));
    await logActivity(req, {
      entity: "finance",
      entityId: id,
      action: "deleted",
      summary: `Финансы: удалён ${kindWord(before.kind)} «${before.name}» ${money(before.amount)}`,
    });
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>("/entries/:id/restore", async (req, reply) => {
    const id = Number(req.params.id);
    if (id < 0) return reply.code(409).send(automaticSale);
    const [before] = await db.select().from(financeEntries).where(eq(financeEntries.id, id));
    if (!before) return reply.code(404).send({ error: "not_found" });
    await db
      .update(financeEntries)
      .set({ deletedAt: null })
      .where(eq(financeEntries.id, id));
    await logActivity(req, {
      entity: "finance",
      entityId: id,
      action: "restored",
      summary: `Финансы: возвращён ${kindWord(before.kind)} «${before.name}» ${money(before.amount)}`,
    });
    return { ok: true };
  });

  /* ── постоянные издержки ── */

  app.get("/recurring", async () => {
    const items = await db
      .select()
      .from(financeRecurring)
      .where(isNull(financeRecurring.archivedAt))
      .orderBy(asc(financeRecurring.name));
    return { items };
  });

  app.post("/recurring", async (req, reply) => {
    const parsed = RecurringBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "bad_request" });
    if (await automaticCategory(parsed.data.categoryId)) return reply.code(409).send(automaticSale);
    const [row] = await db.insert(financeRecurring).values(parsed.data).returning();
    const a = await anchors();
    await materialize(keyOf(businessDate(), a), a);
    await logActivity(req, {
      entity: "finance",
      entityId: row!.id,
      action: "created",
      summary: `Финансы: постоянная издержка «${row!.name}» ${money(row!.amount)} — повторяется каждый период`,
    });
    return reply.code(201).send({ item: row });
  });

  /**
   * Правка шаблона меняет запись текущего периода (и будущих), прошлые
   * периоды остаются как были — иначе история задним числом «поедет».
   */
  app.patch<{ Params: { id: string } }>("/recurring/:id", async (req, reply) => {
    const id = Number(req.params.id);
    const parsed = RecurringBody.partial().safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "bad_request" });
    const [before] = await db.select().from(financeRecurring).where(eq(financeRecurring.id, id));
    if (!before) return reply.code(404).send({ error: "not_found" });
    if (await automaticCategory(parsed.data.categoryId ?? before.categoryId)) return reply.code(409).send(automaticSale);
    if (!await requireDirectorApproval(app, req, reply, "finance_edit", () => ({
      summary: "Изменить постоянный расход · " + before.name,
      facts: [
        {label:"Платёж",value:parsed.data.name ?? before.name},
        {label:"За период",from:money(before.amount),to:money(parsed.data.amount ?? before.amount)},
        {label:"Повтор",value:(parsed.data.active ?? before.active)?"Включён":"На паузе"},
      ],
    }))) return;
    const [row] = await db
      .update(financeRecurring)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(financeRecurring.id, id))
      .returning();
    const a = await anchors();
    const cur = keyOf(businessDate(), a);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (parsed.data.name !== undefined) patch.name = parsed.data.name;
    if (parsed.data.amount !== undefined) patch.amount = parsed.data.amount;
    if (parsed.data.categoryId !== undefined) patch.categoryId = parsed.data.categoryId;
    if (Object.keys(patch).length > 1) {
      await db
        .update(financeEntries)
        .set(patch)
        .where(
          and(
            eq(financeEntries.recurringId, id),
            gte(financeEntries.periodKey, cur),
            isNull(financeEntries.deletedAt),
          ),
        );
    }
    const diff: DiffPayload = {};
    if (parsed.data.amount !== undefined && parsed.data.amount !== before.amount) {
      diff.amount = { label: "Сумма", from: money(before.amount), to: money(parsed.data.amount), kind: "text" };
    }
    if (parsed.data.active !== undefined && parsed.data.active !== before.active) {
      diff.active = {
        label: "Повторяется",
        from: before.active ? "да" : "нет",
        to: parsed.data.active ? "да" : "нет",
        kind: "text",
      };
    }
    await logActivity(req, {
      entity: "finance",
      entityId: id,
      action: "updated",
      summary: `Финансы: постоянный платёж «${row!.name}» · ${money(row!.amount)} · ${row!.active?"повтор включён":"на паузе"}`,
      diff: Object.keys(diff).length ? diff : undefined,
    });
    return { item: row };
  });

  /** Снять с повтора: прошлые записи остаются, новые не создаются. */
  app.delete<{ Params: { id: string } }>("/recurring/:id", async (req, reply) => {
    const id = Number(req.params.id);
    const [before] = await db.select().from(financeRecurring).where(eq(financeRecurring.id, id));
    if (!before) return reply.code(404).send({ error: "not_found" });
    if (!await requireDirectorApproval(app, req, reply, "finance_delete", () => ({
      summary: "Остановить постоянный расход · " + before.name,
      facts: [{ label: before.name, value: money(before.amount) }],
    }))) return;
    await db
      .update(financeRecurring)
      .set({ archivedAt: new Date(), active: false })
      .where(eq(financeRecurring.id, id));
    await logActivity(req, {
      entity: "finance",
      entityId: id,
      action: "deleted",
      summary: `Финансы: «${before.name}» снята с повтора — в следующем периоде не появится`,
    });
    return { ok: true };
  });

  /* ── ФОТ ── */

  app.get("/people", async () => {
    const items = await db
      .select()
      .from(financePeople)
      .where(isNull(financePeople.archivedAt))
      .orderBy(asc(financePeople.sortOrder), asc(financePeople.id));
    return { items };
  });

  app.post("/people", async (req, reply) => {
    const parsed = PersonBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "bad_request" });
    const [same] = await db.select().from(financePeople).where(and(isNull(financePeople.archivedAt),
      sql`lower(trim(${financePeople.name})) = lower(trim(${parsed.data.name}))`));
    if (same) return reply.code(409).send({ error: "duplicate", message: "Сотрудник уже в ФОТ. Для тёзки добавьте фамилию." });
    const [row] = await db.insert(financePeople).values(parsed.data).returning();
    const a = await anchors();
    await materialize(keyOf(businessDate(), a), a);
    await logActivity(req, {
      entity: "finance",
      entityId: row!.id,
      action: "created",
      summary: `Финансы, ФОТ: добавлен ${row!.name}${row!.salaryDefault ? ` · оклад ${money(row!.salaryDefault)}` : ""}`,
    });
    return reply.code(201).send({ item: row });
  });

  app.patch<{ Params: { id: string } }>("/people/:id", async (req, reply) => {
    const id = Number(req.params.id);
    const parsed = PersonBody.partial().safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "bad_request" });
    const [before] = await db.select().from(financePeople).where(eq(financePeople.id, id));
    if (!before) return reply.code(404).send({ error: "not_found" });
    const [row] = await db
      .update(financePeople)
      .set(parsed.data)
      .where(eq(financePeople.id, id))
      .returning();
    await logActivity(req, {
      entity: "finance",
      entityId: id,
      action: "updated",
      summary: `Финансы, ФОТ: ${before.name} — правка карточки`,
    });
    return { item: row };
  });

  app.delete<{ Params: { id: string } }>("/people/:id", async (req, reply) => {
    const id = Number(req.params.id);
    const [before] = await db.select().from(financePeople).where(eq(financePeople.id, id));
    if (!before) return reply.code(404).send({ error: "not_found" });
    const a = await anchors();
    const cur = keyOf(businessDate(), a);
    const [current] = await db.select().from(financePayroll)
      .where(and(eq(financePayroll.personId,id),eq(financePayroll.periodKey,cur)));
    if (current?.bonusApproval) return reply.code(409).send({error:"approved",message:"Сначала отмените подтверждение премии."});
    if (!await requireDirectorApproval(app, req, reply, "finance_delete", () => ({
      summary: "Убрать сотрудника из ФОТ · " + before.name,
      facts: [{label:"Будет снято за текущий период",value:money(current ? current.salary+current.salesBonus : 0)},
        {label:"Начисления в новых периодах",value:"Прекратятся"}],
    }))) return;
    const removed = await db.transaction(async tx => {
      await lockBonuses(tx);
      const where = and(eq(financePayroll.personId,id),gte(financePayroll.periodKey,cur));
      const rows = await tx.select().from(financePayroll).where(where);
      if (rows.some(r=>r.bonusApproval) || rows.find(r=>r.periodKey===cur)?.updatedAt.getTime() !== current?.updatedAt.getTime()) return false;
      await tx.update(financePeople).set({archivedAt:new Date(),active:false}).where(eq(financePeople.id,id));
      await tx.delete(financePayroll).where(where);
      return true;
    });
    if (!removed) return reply.code(409).send({error:"changed",message:"Начисления изменились. Проверьте сумму заново."});
    await logActivity(req, {
      entity: "finance",
      entityId: id,
      action: "deleted",
      summary: `Финансы, ФОТ: ${before.name} убран из списка (прошлые периоды остались как были)`,
    });
    return { ok: true };
  });

  app.get<{ Querystring: { period?: string; from?: string; to?: string; review?:string } }>(
    "/payroll",
    async (req) => {
      const a = await anchors();
      if (req.query.from && req.query.to) {
        const keys: string[] = [];
        let cur = periodFor(parseISO(req.query.from), a);
        while (cur.start.getTime() <= parseISO(req.query.to).getTime()) {
          const k = toISODate(cur.start);
          keys.push(k);
          await materialize(k, a);
          cur = periodFor(new Date(cur.end.getTime() + 1), a);
          if (keys.length > 60) break;
        }
        const items = keys.length
          ? await db
              .select()
              .from(financePayroll)
              .where(inArray(financePayroll.periodKey, keys))
              .orderBy(asc(financePayroll.id))
          : [];
        return payrollResult(req,await actualPayroll(items.filter(r => r.periodKey >= req.query.from!), a),
          keys[0] ?? keyOf(businessDate(),a),key=>boundsOf(key,a),req.query.review);
      }
      const periodKey = req.query.period ?? keyOf(businessDate(), a);
      await materialize(periodKey, a);
      const items = await db
        .select()
        .from(financePayroll)
        .where(eq(financePayroll.periodKey, periodKey))
        .orderBy(asc(financePayroll.id));
      return payrollResult(req,await actualPayroll(items,a),periodKey,key=>boundsOf(key,a),req.query.review);
    },
  );

  app.patch<{ Params: { id: string } }>("/payroll/:id", async (req, reply) => {
    const id = Number(req.params.id);
    const parsed = PayrollBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "bad_request" });
    const [before] = await db.select().from(financePayroll).where(eq(financePayroll.id, id));
    if (!before) return reply.code(404).send({ error: "not_found" });
    const {rememberSalary,...patch} = parsed.data;
    if (patch.salesBonus !== undefined && (before.saleManagerId || before.bonusApproval || !await isDirectorSession(req)))
      return reply.code(403).send({error:"bonus_forbidden",message:"Премию с продаж подтверждает директор по сделкам."});
    if (rememberSalary && patch.salary == null)
      return reply.code(400).send({error:"bad_request"});
    const defaults = rememberSalary ? "оклад " + money(patch.salary!) : "";
    const after = (patch.salary ?? before.salary) + (patch.salesBonus ?? before.salesBonus);
    if (!await requireDirectorApproval(app, req, reply, "finance_edit", () => ({
      summary: "Изменить начисление · " + before.personName,
      facts: [
        {label:"Начало периода",value:before.periodKey.split("-").reverse().join(".")},
        {label:"К начислению",from:money(before.salary+before.salesBonus),to:money(after)},
        {label:"Оклад",value:money(patch.salary ?? before.salary)},
        {label:"Премия",value:money(patch.salesBonus ?? before.salesBonus)},
        ...(defaults ? [{label:"Для новых периодов",value:defaults}] : []),
      ],
    }))) return;
    // Условия на будущее и текущее начисление подтверждаются вместе.
    const row = await db.transaction(async tx=>{
      await lockBonuses(tx);
      const [latest] = await tx.select().from(financePayroll).where(eq(financePayroll.id,id));
      if (!latest || latest.updatedAt.getTime() !== before.updatedAt.getTime()) return null;
      if (defaults) {
        if (!before.personId) return null;
        const [person] = await tx.update(financePeople).set({
          salaryDefault:patch.salary,
        }).where(and(eq(financePeople.id,before.personId),isNull(financePeople.archivedAt))).returning();
        if (!person) return null;
      }
      const [saved] = await tx.update(financePayroll)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(financePayroll.id, id)).returning();
      if (!saved) throw new Error("Начисление больше недоступно");
      return saved;
    });
    if (!row) return reply.code(409).send({error:"payroll_changed",message:"Начисление изменилось. Обновите страницу."});
    const diff: DiffPayload = {};
    if (parsed.data.salary !== undefined && parsed.data.salary !== before.salary) {
      diff.salary = { label: "Оклад", from: money(before.salary), to: money(parsed.data.salary), kind: "text" };
    }
    if (parsed.data.salesBonus !== undefined && parsed.data.salesBonus !== before.salesBonus) {
      diff.salesBonus = {
        label: "Премия",
        from: money(before.salesBonus),
        to: money(parsed.data.salesBonus),
        kind: "text",
      };
    }
    await logActivity(req, {
      entity: "finance",
      entityId: id,
      action: "updated",
      summary: `Финансы, ФОТ: ${before.personName} — ${before.periodKey} · ${money(after)}` +
        (defaults ? " · для новых периодов " + defaults : ""),
      diff: Object.keys(diff).length ? diff : undefined,
    });
    return { item: publicPayroll(row) };
  });
}
