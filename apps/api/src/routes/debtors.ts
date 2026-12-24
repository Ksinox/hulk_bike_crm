import { planOverdueReceipt } from "../services/debtorOverdueReceipt.js";
import { localDay } from "../services/overdueBill.js";
import type { Funding } from "../services/rentalDeposit.js";
import { collectiblePayment } from "../services/extensionReview.js";
import { debit, walletSchema, assertAllowed } from "../services/clientWallet.js";
import { rentalDebtDocument } from "../documents/rental-debt.js";
/**
 * v0.8 — API модуля «Должники».
 *
 * Endpoints:
 *   GET    /api/debtors                        список с фильтрами
 *   GET    /api/debtors/today                  пакет данных для экрана «Утро»
 *   GET    /api/debtors/dashboard-stats        виджет на главном дашборде
 *   GET    /api/debtors/:id                    детали + payments + history
 *   POST   /api/debtors                        создать (wizard finish)
 *   PATCH  /api/debtors/:id                    править поля
 *   DELETE /api/debtors/:id                    soft-delete (creator only)
 *
 *   POST   /api/debtors/:id/transition         сменить стадию (валидируется)
 *   POST   /api/debtors/:id/schedule           создать график платежей
 *   POST   /api/debtors/:id/payments           зафиксировать платёж
 *   PATCH  /api/debtors/:id/payments/:pid      править/откатить платёж
 *   POST   /api/debtors/:id/calls              залогать звонок
 *   POST   /api/debtors/:id/notes              добавить заметку
 *   POST   /api/debtors/:id/transfer-lawyer    передать юристу
 *   POST   /api/debtors/:id/lawyer-update      запись от юриста
 *   POST   /api/debtors/:id/close              закрыть дело
 */
import { requireRole } from "../auth/plugin.js";
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import {
  users,
  buyoutDeals,
  buyoutSchedule,
  clientDocuments,
  clients,
  damageReports,
  debtEntries,
  parkingSessions,
  payments,
  rentals,
  debtorCalls,
  debtorNotes,
  debtorPayments,
  debtorStageEvents,
  debtors,
} from "../db/schema.js";
import { allocateReceipt, paymentBalances, paymentsForTotals, scheduleKey } from "../services/debtorAllocations.js";
import { logActivity } from "../services/activityLog.js";
import {
  buildSchedule,
  buildScheduleByAmount,
  progressPercent,
} from "../services/debtorSchedule.js";
import {
  canTransition,
  isClosed,
  stageLabel,
  typeLabel,
  type DebtType,
  type Stage,
} from "../services/debtorStages.js";
import { sortByPriority } from "../services/debtorPriority.js";
import {
  getTodayBundle,
  type DebtorForToday,
} from "../services/debtorToday.js";
import { overdueAmount, overdueDays } from "../services/debtorOverdue.js";
import { calculateInsuranceForecast } from "../services/debtorProfit.js";
import { recommendNextAction } from "../services/debtorRecommend.js";
import { syncRentalDebtorCases } from "../services/debtorSync.js";
import { casePaymentHistory, reconcileCaseHistory, rentOutstanding } from "../services/debtorLedger.js";
import { recordBuyoutPayment } from "./buyout.js";
import { adjustmentState, adjustmentPlan } from "../services/debtAdjustment.js";
import { isDirectorSession, requireDirectorApproval } from "./approvals.js";
import { computeProgress } from "../services/buyoutMath.js";
import {
  addDaysYmd,
  DAMAGE_PAID_REASON,
  loadCaseFinance,
  mskTodayYmd,
  PENALTY_PER_DAY,
} from "../services/debtorFinance.js";

// ====== zod schemas ======

const DebtTypeEnum = z.enum([
  "dtp_guilty",
  "dtp_victim",
  "damage",
  "theft",
  "rental_overdue",
  "buyout_overdue",
]);

const StageEnum = z.enum([
  "created",
  "pretrial",
  "lawyer",
  "court",
  "insurance_docs",
  "insurance_eval",
  "insurance_wait",
  "payment_schedule",
  "police",
  "criminal_case",
  "closed_paid",
  "closed_recovered",
  "closed_written_off",
  "closed_settled",
  "closed_court",
]);

const CreateBody = z.object({
  addCharge:z.boolean().optional(),
  clientId: z.number().int().positive().nullable().optional(),
  externalName: z.string().min(1).max(200).nullable().optional(),
  externalPhone: z.string().min(1).max(50).nullable().optional(),
  type: DebtTypeEnum,
  totalAmount: z.number().int().positive(),
  psyRating: z.number().int().min(1).max(5).default(3),
  clientStatus: z.enum(["active", "closed"]).default("active"),
  comment: z.string().max(2000).nullable().optional(),
  insuranceCompany: z.string().max(200).nullable().optional(),
  relatedRentalId: z.number().int().positive().nullable().optional(),
  /** Этап 3: акт о повреждениях, из которого заводится дело. */
  damageReportId: z.number().int().positive().nullable().optional(),
});

const PatchBody = z.object({
  comment: z.string().max(2000).nullable().optional(),
  psyRating: z.number().int().min(1).max(5).optional(),
  clientStatus: z.enum(["active", "closed"]).optional(),
  insuranceCompany: z.string().max(200).nullable().optional(),
  insuranceEstimate: z.number().int().min(0).nullable().optional(),
  insurancePayout: z.number().int().min(0).nullable().optional(),
  repairCost: z.number().int().min(0).nullable().optional(),
  lawyerName: z.string().max(200).nullable().optional(),
  /** Пеня по п. 5.7 договора (1 000 ₽/день неоплаты ущерба). */
  penaltyEnabled: z.boolean().optional(),
  /** «Ждём оплату до» (YYYY-MM-DD) или null — дело в работе. */
  paymentDueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
});

/** Ответ на «Пришла ли оплата?» после срока из акта. */
const PaymentCheckBody = z.object({
  wallet:walletSchema.optional(),
  requestId: z.string().uuid().optional(),
  expectedRemaining: z.number().int().positive().optional(),
  expectedSchedule: z.string().max(8000).optional(),
  answer: z.enum(["yes", "partial", "no"]),
  amount: z.number().int().positive().optional(),
  method: z.enum(["transfer", "cash", "mixed"]).optional(),
  cashAmount: z.number().int().min(0).optional(),
  /** Частично: через сколько дней спросить про остаток. */
  days: z.number().int().min(1).max(365).optional(),
});

const TransitionBody = z.object({
  toStage: StageEnum,
  reason: z.string().max(500).optional(),
});

const ScheduleBody = z
  .object({
    /** Режим разбивки: по количеству платежей или по комфортной сумме платежа. */
    mode: z.enum(["by_count", "by_amount"]).default("by_count"),
    count: z.number().int().min(1).max(60).optional(),
    perPayment: z.number().int().positive().optional(),
    /** Сумма к разбивке. По умолчанию — остаток долга (total − оплачено). */
    totalAmount: z.number().int().positive().optional(),
    startDate: z.string().date().regex(/^[1-9]\d{3}-/, "Введите полный четырёхзначный год"),
    frequency: z.enum(["daily", "every3", "weekly", "biweekly", "monthly"]),
    expectedSchedule: z.string().max(8000).optional(),
    expectedRemaining: z.number().int().positive().optional(),
  })
  .refine(
    (b) =>
      b.mode === "by_amount" ? b.perPayment != null : b.count != null,
    { message: "укажите count (by_count) или perPayment (by_amount)" },
  );

const PaymentBody = z.object({
  wallet:walletSchema.optional(),
  paymentN: z.number().int().min(1).optional(), // если фиксируем конкретный платёж графика
  requestId: z.string().uuid().optional(),
  expectedRemaining: z.number().int().positive().optional(),
  expectedSchedule: z.string().max(8000).optional(),
  amount: z.number().int().positive(),
  method: z.enum(["transfer", "cash", "mixed"]),
  /** 2.1: при «смешанно» — сколько наличными (остальное переводом). */
  cashAmount: z.number().int().min(0).optional(),
  paidAt: z.string().optional(), // ISO; default = now
  note: z.string().max(500).optional(),
  /**
   * Как зачесть переплату (amount > планового платежа строки):
   *  - "term"  — в счёт срока: гасим ближайшие плановые платежи по очереди
   *              (срок сокращается), хвост — авансом.
   *  - "total" — в счёт всей суммы: вся сумма ложится одной строкой
   *              (просто уменьшаем общий остаток).
   * По умолчанию — "total".
   */
  allocate: z.enum(["term", "total"]).optional(),
});

const CallBody = z.object({
  outcome: z.enum(["answered", "no_answer", "promised", "refused"]),
  promisedDate: z.string().date().optional(),
  promisedAmount: z.number().int().positive().optional(),
  followUpAt: z.string().datetime().optional(),
  note: z.string().max(1000).optional(),
});

const NoteBody = z.object({
  text: z.string().min(1).max(2000),
});

const TransferLawyerBody = z.object({
  lawyerName: z.string().min(1).max(200),
  reason: z.string().max(500).optional(),
});

const LawyerUpdateBody = z.object({
  note: z.string().min(1).max(1000),
});

const CloseBody = z.object({
  toStage: z.enum([
    "closed_paid",
    "closed_recovered",
    "closed_written_off",
    "closed_settled",
    "closed_court",
  ]),
  reason: z.string().max(500).optional(),
});

// ====== helpers ======

/** Date → "YYYY-MM-DD" в локальной TZ (для scheduledDate). */
function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function getDebtor(id: number) {
  const [d] = await db.select().from(debtors).where(eq(debtors.id, id));
  return d ?? null;
}

async function nextCaseNumber(tx:Tx): Promise<string> {
  const rows = await tx
    .select({
      maxNum: sql<number>`COALESCE(MAX(CAST(SUBSTRING(case_number FROM 3) AS INTEGER)), 0)`,
    })
    .from(debtors);
  const next = Number(rows[0]?.maxNum ?? 0) + 1;
  return `D-${String(next).padStart(3, "0")}`;
}

async function loadPayments(debtorId: number) {
  return db
    .select()
    .from(debtorPayments)
    .where(eq(debtorPayments.debtorId, debtorId))
    .orderBy(asc(debtorPayments.n)).then(rows => casePaymentHistory(rows)).then(paymentBalances);
}

/**
 * Гард закрытия «оплачено»: вернёт объект-ошибку, если дело пытаются
 * закрыть как closed_paid без достаточного основания (платежи не покрыли
 * долг). Для dtp_victim (страховая выплата) — не применяется.
 * Возвращает null, если всё ок.
 */
async function caseFinance(d: typeof debtors.$inferSelect, tx?: Tx) {
  const m = await loadCaseFinance([d],tx);
  return m.get(d.id)!;
}

async function closedPaidBasisError(
  d: typeof debtors.$inferSelect,
  to: Stage,
): Promise<{ error: string; message: string } | null> {
  if (to !== "closed_paid") return null;
  if (d.type === "dtp_victim") return null; // основание — выплата страховой
  const f = await caseFinance(d);
  if (f.remaining <= 0) return null;
  return {
    error: "not_fully_paid",
    message: `Нельзя закрыть как «оплачено»: погашено ${f.paid.toLocaleString("ru-RU")} из ${f.total.toLocaleString("ru-RU")} ₽. Сначала примите платежи на полную сумму — дело закроется само.`,
  };
}

/**
 * Авто-закрытие дела при полном погашении (Σ оплаченного ≥ totalAmount).
 * Клиент перестаёт быть должником — метка и баннер долга снимаются.
 */
async function autoCloseIfPaid(
  req: FastifyRequest,
  dIn: { id: number },
  tx?: Tx,
): Promise<void> {
  const [d] = await (tx ?? db).select().from(debtors).where(eq(debtors.id,dIn.id));
  if (!d || isClosed(d.stage as Stage)) return;
  const f = await caseFinance(d,tx);
  if (f.remaining > 0) return;
  const now = new Date();
  const userId = req.user?.userId ?? null;
  await (tx ?? db)
    .update(debtors)
    .set({
      stage: "closed_paid",
      clientStatus: "closed",
      stageEnteredAt: now,
      closedAt: now,
      closedReason:
        d.damageReportId != null ? DAMAGE_PAID_REASON : "Долг погашен полностью",
      updatedAt: now,
    })
    .where(eq(debtors.id, d.id));
  await (tx ?? db).insert(debtorStageEvents).values({
    debtorId: d.id,
    fromStage: d.stage as Stage,
    toStage: "closed_paid",
    reason: "авто: долг погашен полностью",
    userId,
  });
  await logActivity(req, {
    entity: "debtor",
    entityId: d.id,
    action: "closed",
    summary: `${d.caseNumber}: закрыто — долг погашен полностью`,
  }, tx);
}

/** Ключ миниатюры фото клиента (client_documents kind='photo') по id. */
async function clientPhotoKeys(
  ids: number[],
): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (ids.length === 0) return out;
  const rows = await db
    .select({
      clientId: clientDocuments.clientId,
      fileKey: clientDocuments.fileKey,
      id: clientDocuments.id,
    })
    .from(clientDocuments)
    .where(
      and(
        inArray(clientDocuments.clientId, ids),
        eq(clientDocuments.kind, "photo"),
      ),
    )
    .orderBy(asc(clientDocuments.id));
  for (const r of rows) if (!out.has(r.clientId)) out.set(r.clientId, r.fileKey);
  return out;
}

/**
 * Партия 23.10: деньги по делу ущерба гасят сам акт — платёж ущерба в
 * аренде (как если бы его приняли в карточке аренды). Возвращает, сколько
 * ушло на акт, а сколько — на пеню по п. 5.7 (сверх акта).
 */
async function applyToDamageReport(
  req: FastifyRequest,
  d: typeof debtors.$inferSelect,
  amount: number,
  method: "transfer" | "cash" | "deposit",
  paidAt: Date, tx: Tx, debtorReceiptId: string,
): Promise<{ damagePart: number; penaltyPart: number }> {
  if (d.damageReportId == null) return { damagePart: 0, penaltyPart: 0 };
  const [rep] = await tx
    .select({
      id: damageReports.id,
      rentalId: damageReports.rentalId,
    })
    .from(damageReports)
    .where(eq(damageReports.id, d.damageReportId));
  if (!rep) return { damagePart: 0, penaltyPart: 0 };
  const f = await caseFinance(d,tx);
  const damagePart = Math.min(amount, f.reportBalance ?? 0);
  const penaltyPart = Math.max(0, amount - damagePart);
  if (damagePart > 0) {
    await tx.insert(payments).values({
      rentalId: rep.rentalId,
      type: "damage",
      amount: damagePart,
      method,
      paid: true,
      paidAt, debtorReceiptId,
      damageReportId: rep.id,
      receivedByUserId: req.user?.userId ?? null,
      note: `Принято в «Должниках» · ${d.caseNumber}`,
    });
    await logActivity(req, {
      entity: "rental",
      entityId: rep.rentalId,
      action: "damage_payment",
      summary: `Оплата ущерба ${damagePart.toLocaleString("ru-RU")} ₽ по акту — принята в «Должниках» (${d.caseNumber})`,
      meta: { debtorId: d.id, receiptId: debtorReceiptId, damageReportId: rep.id, amount: damagePart, method },
    }, tx);
  }
  // Пеня по п. 5.7 — тоже живые деньги: в аренду платежом-штрафом (идёт в
  // выручку), акт при этом остаётся оплаченным ровно на свою сумму.
  if (penaltyPart > 0) {
    await tx.insert(payments).values({
      rentalId: rep.rentalId,
      type: "fine",
      amount: penaltyPart,
      method,
      paid: true,
      paidAt, debtorReceiptId,
      receivedByUserId: req.user?.userId ?? null,
      note: `Пеня по п. 5.7 договора (ущерб) · ${d.caseNumber}`,
    });
    await logActivity(req, {
      entity: "rental",
      entityId: rep.rentalId,
      action: "damage_penalty_payment",
      summary: `Пеня по п. 5.7 за неоплату ущерба ${penaltyPart.toLocaleString("ru-RU")} ₽ — принята в «Должниках» (${d.caseNumber})`,
      meta: { debtorId: d.id, amount: penaltyPart, method },
    }, tx);
  }
  return { damagePart, penaltyPart };
}

/**
 * Партия 23.10: дело «долг за аренду» (аренду закрыли с долгом) — платёж в
 * «Должниках» гасит долг самой аренды тем же порядком, что карточка аренды:
 * ручной долг → неоплаченная аренда → паркинг. Деньги попадают в выручку
 * платежами аренды. Возвращает, сколько разложено по аренде.
 */
// В «Должниках» те же платежи погашают сначала ручной долг и прокат.
// До первой записи согласуем платёж, если у дела есть долг за паркинг.
async function confirmDebtParking(app: FastifyInstance, req: FastifyRequest, reply: import("fastify").FastifyReply,
  d: typeof debtors.$inferSelect, amount: number) {
  if (d.type !== "rental_overdue" || !d.relatedRentalId || d.damageReportId || d.buyoutDealId || amount <= 0) return "skip";
  const ss = await db.select().from(parkingSessions).where(eq(parkingSessions.rentalId, d.relatedRentalId));
  const open = ss.filter(s => s.amount > s.paidAmount);
  if (!open.length) return "skip";
  const ok = await requireDirectorApproval(app, req, reply, "parking_paid", () => ({
    summary: "Принять платёж по делу с паркингом " + d.caseNumber,
    facts: [{ label: "Аренда", value: "#" + d.relatedRentalId }, { label: "Всего вносит", value: amount + " ₽" },
      ...open.map(s => ({ label: s.startDate + " – " + s.endDate, value: (s.amount - s.paidAmount) + " ₽ за паркинг" })),
      { label: "Порядок", value: "Дни просрочки, штраф, ручной долг и аренда, затем паркинг" }],
  }));
  return ok ? "approved" : "denied";
}

async function applyToRentDebt(
  req: FastifyRequest,
  d: typeof debtors.$inferSelect,
  amount: number,
  method: "transfer" | "cash" | "deposit",
  paidAt: Date,
  parkingApproved: boolean, tx: Tx, debtorReceiptId: string,
): Promise<number> {
  if (
    d.type !== "rental_overdue" ||
    d.relatedRentalId == null ||
    d.damageReportId != null ||
    d.buyoutDealId != null
  )
    return 0;
  const rid = d.relatedRentalId;
  {
    await tx.select({ id: rentals.id }).from(rentals).where(eq(rentals.id, rid)).for("update");
    const userId = req.user?.userId ?? null;
    const note = `Принято в «Должниках» · ${d.caseNumber}`;
    let left = amount;
    const parts: string[] = [];

    // 1. Ручной долг
    const ents = await tx.select().from(debtEntries).where(eq(debtEntries.rentalId, rid));
    const manualBal = Math.max(
      0,
      ents.filter((e) => e.kind === "manual_charge").reduce((s, e) => s + e.amount, 0) -
        ents.filter((e) => e.kind === "manual_forgive").reduce((s, e) => s + e.amount, 0),
    );
    const m = Math.min(left, manualBal);
    if (m > 0) {
      const [entry] = await tx
        .insert(debtEntries)
        .values({ rentalId: rid, kind: "manual_forgive", amount: m, comment: note, createdByUserId: userId })
        .returning();
      await tx.insert(payments).values({
        rentalId: rid,
        type: "rent",
        amount: m,
        method,
        paid: true,
        paidAt, debtorReceiptId,
        receivedByUserId: userId,
        note: `Оплата ручного долга · ${note}`,
        rollbackSnapshot: { kind: "payment", payKind: "manual", debtEntryId: entry?.id } as unknown as object,
      });
      left -= m;
      parts.push(`ручной долг ${m.toLocaleString("ru-RU")} ₽`);
    }

    // 2. Неоплаченная аренда (строки по порядку; частично — делим строку)
    const unpaid = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.rentalId, rid), inArray(payments.type, ["rent", "swap_fee"]), eq(payments.paid, false), collectiblePayment))
      .orderBy(asc(payments.id));
    let rentTaken = 0, swapTaken = 0;
    for (const row of unpaid) {
      if (left <= 0) break;
      if (left >= row.amount) {
        await tx
          .update(payments)
          .set({ paid: true, paidAt, debtorReceiptId, method, receivedByUserId: userId, note: row.note ? `${row.note} · ${note}` : note })
          .where(eq(payments.id, row.id));
        left -= row.amount;
        if (row.type === "swap_fee") swapTaken += row.amount;
        else rentTaken += row.amount;
      } else {
        await tx.update(payments).set({ amount: row.amount - left }).where(eq(payments.id, row.id));
        await tx.insert(payments).values({
          rentalId: rid,
          type: row.type,
          amount: left,
          method,
          paid: true,
          paidAt, debtorReceiptId,
          scheduledOn: row.scheduledOn,
          receivedByUserId: userId,
          note: (row.type === "swap_fee" ? "Часть доплаты за замену" : "Часть аренды") + " · " + note,
        });
        if (row.type === "swap_fee") swapTaken += left;
        else rentTaken += left;
        left = 0;
      }
    }
    if (swapTaken > 0) parts.push("замена скутера " + swapTaken.toLocaleString("ru-RU") + " ₽");
    if (rentTaken > 0) parts.push(`аренда ${rentTaken.toLocaleString("ru-RU")} ₽`);

    // 3. Паркинг
    if (parkingApproved && left > 0) {
      const sessions = await tx
        .select()
        .from(parkingSessions)
        .where(eq(parkingSessions.rentalId, rid))
        .orderBy(asc(parkingSessions.id));
      const periods: string[] = [];
      let parkTaken = 0;
      for (const ss of sessions) {
        if (left <= 0) break;
        const due = Math.max(0, ss.amount - ss.paidAmount);
        const t = Math.min(left, due);
        if (t <= 0) continue;
        await tx
          .update(parkingSessions)
          .set({ paidAmount: ss.paidAmount + t })
          .where(eq(parkingSessions.id, ss.id));
        left -= t;
        parkTaken += t;
        periods.push(`${ss.startDate}–${ss.endDate} · принято ${t} ₽ · долг ${due} → ${due - t} ₽`);
      }
      if (parkTaken > 0) {
        await tx.insert(payments).values({
          rentalId: rid,
          type: "parking",
          amount: parkTaken,
          method,
          paid: true,
          paidAt, debtorReceiptId,
          receivedByUserId: userId,
          note: `Оплата паркинга · ${note}`,
        });
        await logActivity(req, { entity: "rental", entityId: rid, action: "parking_paid",
          summary: `Паркинг по делу ${d.caseNumber} · ${method === "deposit" ? "с депозита":method === "cash" ? "наличными" : "переводом"} · ${periods.join(", ")} · подтверждено директором`,
          meta: { directorApproved: true, debtorId: d.id, receiptId: debtorReceiptId, method, parking: { amount: parkTaken }, parkingTitle: "Оплата паркинга в «Должниках»",
            parkingFacts: periods.map(value => ({ label: d.caseNumber, value })), confirmed: "Подтверждено директором" },
        }, tx);
        parts.push(`паркинг ${parkTaken.toLocaleString("ru-RU")} ₽`);
      }

    }
    const applied = amount - left;
    if (applied > 0)
      await logActivity(req, {
        entity: "rental",
        entityId: rid,
        action: "debt_payment",
        summary: `Оплата долга за аренду ${applied.toLocaleString("ru-RU")} ₽ — принята в «Должниках» (${d.caseNumber}): ${parts.join(", ")}`,
        meta: { debtorId: d.id, receiptId: debtorReceiptId, amount: applied, method, paidAt:paidAt.toISOString(), paidOn:localDay(paidAt) },
        diff: { payment: { label: "Принято", from: 0, to: applied, kind: "money" } },
      }, tx);
    return applied;
  }
}

/**
 * Партия 23.10: дело по выкупу — платёж в «Должниках» проводим через сделку
 * (гасит ближайшие строки графика), тем же путём, что карточка выкупа.
 */
async function applyToBuyout(
  req: FastifyRequest,
  d: typeof debtors.$inferSelect,
  amount: number,
  method: "transfer" | "cash" | "mixed",
  paidAt: Date,
  cashAmount: number, tx: Tx, appliedDeposit:number,
): Promise<{ ok: boolean; error?: string }> {
  if (d.buyoutDealId == null) return { ok: true };
  const r = await recordBuyoutPayment(req, d.buyoutDealId, {
    source: "debtors", appliedDeposit,
    amount,
    method,
    cashAmount: method === "mixed" ? cashAmount : undefined,
    transferAmount: method === "mixed" ? amount - appliedDeposit - (cashAmount ?? 0) : undefined,
    paidAt: paidAt.toISOString(),
    note: `Принято в «Должниках» · ${d.caseNumber}`,
  },tx);
  if (r.status !== 200)
    return { ok: false, error: (r.body as { error?: string })?.error ?? "buyout_payment_failed" };
  return { ok: true };
}

// Перенос штрафа и оплата дней проводятся в той же транзакции, что и
// распределение по графику. При несовпадении хотя бы одного итога — откат.
async function applyRentalReceipt(
  req: FastifyRequest, tx: Tx, d: typeof debtors.$inferSelect, receiptId: string,
  paidAt: Date, funding: Funding, parkingApproved: boolean,
) {
  const rid = d.relatedRentalId!;
  const [rental] = await tx.select().from(rentals).where(eq(rentals.id, rid)).for("update");
  if (!rental || !d.clientId || rental.clientId !== d.clientId)
    throw new AccountConflict("Проверьте клиента и аренду.");
  if (localDay(paidAt) < localDay(rental.startAt))
    throw new AccountConflict("Дата оплаты раньше выдачи.");
  const entries = await tx.select().from(debtEntries).where(eq(debtEntries.rentalId, rid));
  const plan = planOverdueReceipt(rental, entries, paidAt, funding);
  const userId = req.user?.userId ?? null;
  const note = `Принято в «Должниках» · ${d.caseNumber}`;
  if (plan.payments.length) {
    const base = { rentalId: rid, createdByUserId: userId, comment: note };
    if (plan.rent) {
      await tx.insert(debtEntries).values({
        ...base, kind: "overdue_days_payment", amount: plan.rent,
        fineBasis: { dayDelta: plan.dayDelta }, appliedToEndPlanned: true,
      });
    }
    if (plan.days) {
      await tx.insert(debtEntries).values({
        ...base, kind: "overdue_fine_carry", amount: plan.carry,
        fineBasis: plan.fineBasis, appliedToEndPlanned: true,
        comment: `Штраф за ${plan.days} дн. просрочки · ${d.caseNumber}`,
      });
      await tx.update(rentals).set({
        endPlannedAt: plan.endPlannedAt, days: rental.days + plan.days,
        sum: rental.sum + plan.dayCost, updatedAt: sql`now()`,
      }).where(eq(rentals.id, rid));
    }
    if (plan.fine) {
      await tx.insert(debtEntries).values({
        ...base, kind: "overdue_fine_payment", amount: plan.fine,
        fineBasis: { asOf: plan.paidOn }, appliedToEndPlanned: false,
      });
    }
    await tx.insert(payments).values(plan.payments.map(p => ({
      ...p, rentalId: rid, paid: true, paidAt, debtorReceiptId: receiptId,
      note: p.note + " · " + note, receivedByUserId: userId,
    })));
  }

  for (const part of plan.remainder) {
    const applied = await applyToRentDebt(req,d,part.amount,part.method,paidAt,parkingApproved,tx,receiptId);
    if (applied !== part.amount)
      throw new AccountConflict("Сумма превышает начисления на дату платежа. Проверьте сумму и дату поступления.");
  }
  if (plan.payments.length) {
    const amount = plan.rent + plan.fine;
    const methods = new Set(plan.payments.map(p => p.method));
    const cash = plan.payments.reduce((s,p) => s + (p.method === "cash" ? p.amount : 0), 0);
    const transfer = plan.payments.reduce((s,p) => s + (p.method === "transfer" ? p.amount : 0), 0);
    const summary = [plan.rent && `аренда ${plan.rent} ₽`,plan.fine && `штраф ${plan.fine} ₽`].filter(Boolean).join(", ");
    await logActivity(req, {
      entity: "rental", entityId: rid, action: "debt_payment",
      summary: `${note} · ${summary}`,
      meta: {
        debtorId: d.id, receiptId, amount, paidAt: paidAt.toISOString(), paidOn: plan.paidOn,
        paidPeriod: plan.paidPeriod, daysDebt: plan.rent, fine: plan.fine,
        method: methods.size === 1 ? plan.payments[0]!.method : "mixed",
        depositSpent: amount - cash - transfer, cash, transfer,
        split: cash && transfer ? { cash, transfer } : undefined,
      },
      diff: { payment: { label: "Принято", from: 0, to: amount, kind: "money" } },
    }, tx);
  }
}

async function applyMoney(
  req: FastifyRequest,
  parkingApproved: boolean,
  d: typeof debtors.$inferSelect,
  amount: number,
  method: "transfer" | "cash" | "mixed",
  paidAt: Date,
  cashInput: number, tx: Tx, receiptId: string, appliedDeposit:number,
): Promise<{ ok: boolean; error?: string; penaltyPart: number; cash: number; transfer: number }> {
  const cash=cashInput;
  const transfer=amount-cash-appliedDeposit;
  if (d.buyoutDealId != null) {
    const bo = await applyToBuyout(req, d, amount, method, paidAt, cash, tx,appliedDeposit);
    return { ok: bo.ok, error: bo.error, penaltyPart: 0, cash, transfer };
  }
  if (!d.damageReportId && d.type === "rental_overdue" && d.relatedRentalId) {
    await applyRentalReceipt(req, tx, d, receiptId, paidAt, { cash, transfer, deposit: appliedDeposit }, parkingApproved);
    return { ok: true, penaltyPart: 0, cash, transfer };
  }
  let penaltyPart = 0;
  for (const [part, m] of [
    [appliedDeposit, "deposit"],
    [cash, "cash"],
    [transfer, "transfer"],
  ] as const) {
    if (part <= 0) continue;
    penaltyPart += (await applyToDamageReport(req, d, part, m, paidAt, tx, receiptId)).penaltyPart;
  }
  return { ok: true, penaltyPart, cash, transfer };
}

/** Для журнала: как пришли деньги. */
function methodText(method: string, cash: number, transfer: number) {
  return method === "cash"
    ? "наличными"
    : method === "transfer"
      ? "переводом"
      : `смешанно: наличными ${cash.toLocaleString("ru-RU")} ₽ + переводом ${transfer.toLocaleString("ru-RU")} ₽`;
}

/** Строка дела: способ и доли смешанной оплаты. */
function methodCols(method: "transfer" | "cash" | "mixed", cash: number, transfer: number) {
  return {
    paidMethod: method,
    cashAmount: method === "mixed" ? cash : null,
    transferAmount: method === "mixed" ? transfer : null,
  };
}

/**
 * Партия 23.10: сводка для директора — какое дело закрывают/убирают и
 * сколько по нему осталось (её видит директор в запросе на подтверждение).
 */
async function briefDebtorCase(
  d: typeof debtors.$inferSelect,
  what: string,
  reason: string | null,
) {
  const f = await caseFinance(d);
  let name = d.externalName ?? "—";
  if (d.clientId != null) {
    const [c] = await db.select({ name: clients.name }).from(clients).where(eq(clients.id, d.clientId));
    name = c?.name ?? name;
  }
  return {
    summary: `${what}: дело ${d.caseNumber} · ${name}`,
    facts: [
      { label: "Должник", value: name },
      { label: "Дело", value: `${d.caseNumber} · ${typeLabel(d.type as DebtType)} · ${stageLabel(d.stage as Stage)}` },
      { label: "Осталось взыскать", value: `${f.remaining.toLocaleString("ru-RU")} ₽ из ${f.total.toLocaleString("ru-RU")} ₽` },
      ...(reason ? [{ label: "Причина", value: reason }] : []),
    ],
  };
}

function clientDisplayName(d: {
  externalName: string | null;
  externalPhone: string | null;
  clientId: number | null;
}, client: { name: string; phone: string } | null): { name: string; phone: string } {
  if (client) return client;
  return {
    name: d.externalName ?? "—",
    phone: d.externalPhone ?? "—",
  };
}

// ====== routes ======


type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
class AccountConflict extends Error {}
const receiptBody = z.object({
  wallet:walletSchema.optional(),
  requestId: z.string().uuid(),
  cash: z.number().int().min(0),
  transfer: z.number().int().min(0),
  parts: z.array(z.object({
    id: z.number().int().positive(),
    amount: z.number().int().positive().max(1_000_000_000),
    expectedRemaining: z.number().int().positive(),
    expectedSchedule: z.string().max(8000).optional(),
  })).min(1).max(100),
});
type Receipt = z.infer<typeof receiptBody>;
type Options = { checkDueDate?: string | null; paidAt?: Date; paymentN?: number; allocate?: "term" | "total"; note?: string };
async function postReceipt(app: FastifyInstance, req: FastifyRequest, reply: import("fastify").FastifyReply,
  input: Receipt, opts: Options = {}) {
  const { requestId, parts, cash, transfer } = input;
  if(opts.paidAt && +opts.paidAt>Date.now()+60000)return reply.code(400).send({error:"date",message:"Платёж не может быть из будущего"});
  const ids = parts.map(p => p.id);
  if (new Set(ids).size !== ids.length || cash + transfer + (input.wallet?.amount??0) !== parts.reduce((s,p) => s + p.amount, 0)
    || cash < 0 || transfer < 0 || !Number.isInteger(cash + transfer) || (opts.paidAt && isNaN(+opts.paidAt))) {
    return reply.code(400).send({ error: "invalid_split", message: "Проверьте сумму, способ оплаты и распределение по делам" });
  }
  const userId = req.user?.userId ?? null;
  const approved = new Set<number>();
  const cases = await db.select().from(debtors).where(inArray(debtors.id, ids));
  if (cases.length !== ids.length || (cases.length > 1 && (!cases[0]?.clientId || !cases.every(d => d.clientId === cases[0]?.clientId)))) {
    return reply.code(409).send({error:"account",message:"Можно оплатить только дела одного клиента"});
  }
  for (const d of cases) {
    const status = await confirmDebtParking(app, req, reply, d, parts.find(p=>p.id === d.id)!.amount);
    if (status === "denied") return;
    if (status === "approved") approved.add(d.id);
  }
  try {
    return await db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${requestId}, 0))`);
      const previous = await tx.select().from(debtorPayments).where(eq(debtorPayments.receiptId, requestId));
      if (previous.length) {
        if (previous.reduce((s,r)=>s+r.depositSpent,0)!==(input.wallet?.amount??0)||previous.length !== parts.length || previous.some(r => r.paidByUserId !== userId ||
          parts.find(p => p.id === r.debtorId)?.amount !== r.paidAmount) ||
          previous.reduce((s,r)=>s+(r.paidMethod === "cash" ? r.paidAmount! : r.cashAmount ?? 0),0) !== cash)
          throw new AccountConflict("Этот номер операции уже использован");
        return {ok:true, requestId, repeated:true};
      }
      const rentalIds = cases.flatMap(d => d.relatedRentalId ? [d.relatedRentalId] : []);
      const buyoutIds = cases.flatMap(d => d.buyoutDealId ? [d.buyoutDealId] : []);
      const reportIds = cases.flatMap(d => d.damageReportId ? [d.damageReportId] : []);
      if (rentalIds.length) await tx.select({id: rentals.id}).from(rentals).where(inArray(rentals.id,rentalIds)).orderBy(rentals.id).for("update");
      if (reportIds.length) await tx.select({id: damageReports.id}).from(damageReports).where(inArray(damageReports.id,reportIds)).orderBy(damageReports.id).for("update");
      if (buyoutIds.length) await tx.select({id: buyoutDeals.id}).from(buyoutDeals).where(inArray(buyoutDeals.id,buyoutIds)).orderBy(buyoutDeals.id).for("update");
      const locked = await tx.select().from(debtors).where(inArray(debtors.id,ids)).orderBy(debtors.id).for("update");
      const now = opts.paidAt ?? new Date();
      let balance=await debit(tx,"debt",cases[0]?.clientId,cash+transfer+(input.wallet?.amount??0),input.wallet);
      let available = cash;
      for (const p of parts) {
        const d = locked.find(r=>r.id===p.id);
        if (!d || d.clientId !== cases[0]?.clientId || isClosed(d.stage as Stage))
          throw new AccountConflict("Дело закрыто или недоступно");
        const f = await caseFinance(d, tx);
        if (p.expectedRemaining !== f.remaining || p.amount > f.remaining || p.amount <= 0)
          throw new AccountConflict("Остаток изменился. Обновите дело и проверьте сумму");
        const rawPlan = await tx.select().from(debtorPayments).where(eq(debtorPayments.debtorId,d.id))
          .orderBy(debtorPayments.scheduledDate,debtorPayments.n).for("update");
        const plan = paymentBalances(await casePaymentHistory(rawPlan, tx));
        if (p.expectedSchedule != null && scheduleKey(plan, d.paymentDueDate) !== p.expectedSchedule)
          throw new AccountConflict("График изменился. Обновите дело и проверьте сроки");
        const scheduleAllocations = allocateReceipt(plan, p.amount, d.paymentDueDate, opts);
        if (!scheduleAllocations) throw new AccountConflict("Взнос уже оплачен или график изменился");
        const depositSpent=Math.min(balance,p.amount);
        balance-=depositSpent;
        const due=p.amount-depositSpent;
        const take=Math.min(available,due);
        available-=take;
        const method=take===0?"transfer":take===due?"cash":"mixed";
        const text=[depositSpent&&"с депозита "+depositSpent+" ₽",due&&methodText(method,take,due-take)].filter(Boolean).join(" + ");
        if(depositSpent && approved.has(d.id))await assertAllowed(tx,"parking");
        if(depositSpent && d.buyoutDealId!=null)await assertAllowed(tx,"buyout");
        const result = await applyMoney(req,approved.has(d.id),d,p.amount,method,now,take,tx,requestId,depositSpent);
        if (!result.ok) throw new AccountConflict("Проверьте состояние сделки выкупа");
        await tx.insert(debtorPayments).values({
          debtorId:d.id, receiptId:requestId, n: Math.max(0,...rawPlan.map(r=>r.n))+1, scheduleAllocations,
          scheduledDate: scheduleAllocations[0]?.dueDate ?? mskTodayYmd(now), scheduledAmount:p.amount,
          paidAt:now, paidAmount:p.amount, paidByUserId:userId, penaltyAmount: result.penaltyPart,
          ...methodCols(depositSpent?"mixed":method,take,due-take),depositSpent, note:opts.note ?? null,
        });
        const after = await caseFinance(d,tx);
        if (after.remaining !== f.remaining-p.amount) throw new AccountConflict("Сумма в основании изменилась. Платёж не проведён");
        await logActivity(req,{entity:"debtor",entityId:d.id,action:"payment_received",
          summary:`${d.caseNumber} · принято ${p.amount} ₽ (${text}) · остаток ${after.remaining} ₽`,
          meta:{receiptId:requestId,scheduleAllocations,paidAt:now.toISOString(),paidOn:localDay(now),amount:p.amount,depositSpent,cash:take,transfer:due-take,remaining:after.remaining}},tx);
        if (opts.checkDueDate !== undefined) {
          const due = opts.checkDueDate;
          await tx.update(debtors).set({paymentDueDate:due,updatedAt:now}).where(eq(debtors.id,d.id));
          const ru = (v:string) => v.split("-").reverse().join(".");
          await logActivity(req, {
            entity:"debtor",entityId:d.id,action:"payment_check",
            summary:`${d.caseNumber} · ${due?"Частичная оплата":"Оплата полностью"} · ${p.amount} ₽ (${text})${due?` · остаток ${after.remaining} ₽ ждём до ${ru(due)}`:""}`,
            diff:{due:{label:"Ждём оплату до",from:d.paymentDueDate?ru(d.paymentDueDate):"—",to:due?ru(due):"—",kind:"text"}},
            meta:{receiptId:requestId},
          },tx);
        }
        await autoCloseIfPaid(req,d,tx);
      }
      return {ok:true,requestId};
    });
  } catch (e) {
    if (!(e instanceof AccountConflict)) throw e;
    return reply.code(409).send({error:"receipt_conflict",message:e.message});
  }
}

export async function debtorsRoutes(app: FastifyInstance) {
  // ---------- GET / ----------
  app.get<{ Querystring:{clientId:string} }>("/sources", async (req,reply)=>{
    const clientId = Number(req.query.clientId);
    if (!Number.isSafeInteger(clientId)) return reply.code(400).send({error:"client"});
    const rows = await db.select({id: rentals.id, status:rentals.status, startAt:rentals.startAt,
      end:rentals.endActualAt}).from(rentals).where(eq(rentals.clientId,clientId)).orderBy(desc(rentals.id));
    const ids = rows.map(r=>r.id);
    if (!ids.length) return {items:[]};
    const existing = await db.select().from(debtors).where(inArray(debtors.relatedRentalId,ids));
    const reports = await db.select().from(damageReports).where(inArray(damageReports.rentalId,ids));
    const paid = await db.select().from(payments).where(and(inArray(payments.rentalId,ids),eq(payments.paid,true),eq(payments.type,"damage")));
    const out = await rentOutstanding(ids);
    return {items:rows.flatMap(r=>{
      const rent = existing.find(d=>d.relatedRentalId===r.id && d.type==="rental_overdue" && !d.damageReportId && !d.buyoutDealId && !isClosed(d.stage as Stage));
      return [
        ...(r.status==="completed" ? [{rentalId:r.id, start:r.startAt, reportId:null, remaining:out.get(r.id) ?? 0, debtorId:rent?.id, note:null}] : []),
        ...reports.filter(a=>a.rentalId===r.id).map(a=>({
          rentalId:r.id,start:a.createdAt,reportId:a.id,note:a.note,
          remaining: Math.max(0,a.total-a.depositCovered-paid.filter(p=>p.damageReportId===a.id).reduce((s,p)=>s+p.amount,0)),
          debtorId:existing.find(d=>d.damageReportId===a.id)?.id,
        })).filter(a=>a.remaining>0),
      ];
    })};
  });

  // Одна операция на аренду. Деньги, чеки и залог при этом не меняются.
  const adjustPath="/rentals/:id/adjustment";
  app.get<{Params:{id:string}}>(adjustPath, async (req,reply)=>{
    if(!["admin","director","creator"].includes(req.user.role))return reply.code(403).send({error:"forbidden"});
    const rid=Number(req.params.id);
    if(!Number.isSafeInteger(rid))return reply.code(400).send({error:"id"});
    const [r]=await db.select().from(rentals).where(eq(rentals.id,rid));
    if(!r || !["active","completed"].includes(r.status))return reply.code(409).send({error:"unavailable"});
    const entries=await db.select().from(debtEntries).where(eq(debtEntries.rentalId,rid));
    return adjustmentState(r,entries);
  });
  app.post<{Params:{id:string}}>(adjustPath,async(req,reply)=>{
    const rid=Number(req.params.id);
    const sum=z.number().int().min(0).max(100_000_000);
    const parsed=z.object({rent:sum,fine:sum,reason:z.string().trim().min(3).max(300),
      before:z.object({rent:sum,fine:sum,lastId:z.number().int(),end:z.string().date(),asOf:z.string().date()})}).strict().safeParse(req.body);
    if(!parsed.success||!Number.isSafeInteger(rid))return reply.code(400).send({error:"validation"});
    const {rent,fine,before,reason}=parsed.data;
    if((before.rent===rent && before.fine===fine)||!before.rent&&!before.fine)
      return reply.code(400).send({error:"no_change"});
    const action="rental_balance_correction";
    const summary="Аренда №"+rid+" · долг "+before.rent+" → "+rent+" ₽ · штраф "+before.fine+" → "+fine+" ₽";
    if(!(await isDirectorSession(req))){
      if(req.user.role!=="admin")return reply.code(403).send({error:"forbidden"});
      if(!await requireDirectorApproval(app,req,reply,action,()=>({summary,facts:[
        {label:"Причина",value:reason},{label:"Всего после",value:rent+fine+" ₽"}]})))return reply;
    }
    try{return await db.transaction(async tx=>{
      const cases=await tx.select().from(debtors).where(and(eq(debtors.relatedRentalId,rid),eq(debtors.type,"rental_overdue"))).for("update");
      const open=cases.filter(d=>!d.damageReportId&&!d.buyoutDealId&&!isClosed(d.stage as Stage));
      const [r]=await tx.select().from(rentals).where(eq(rentals.id,rid)).for("update");
      if(!r || !["active","completed"].includes(r.status)||open.length>1||open.some(d=>d.clientId!==r.clientId))
        throw new AccountConflict("Сначала проверьте аренду и связанные дела.");
      const events=await tx.select().from(debtEntries).where(eq(debtEntries.rentalId,rid)).for("update");
      const state=adjustmentState(r,events);
      if(Object.entries(before).some(([k,v])=>state[k as keyof typeof state]!==v))
        throw new AccountConflict("Долг изменился. Откройте расчёт заново.");
      const plan=adjustmentPlan(r,state,rent,fine);
      const userId=req.user.userId;
      if(plan.days)await tx.update(rentals).set({endPlannedAt:plan.end}).where(eq(rentals.id,rid));
      const added=await tx.insert(debtEntries).values(plan.entries.map(e=>({...e,rentalId:rid,
        comment:"Корректировка · "+reason,createdByUserId:userId}))).returning();
      const after=adjustmentState({...r,endPlannedAt:plan.end},[...events,...added],state.asOf);
      if(after.rent!==rent||after.fine!==fine)throw new AccountConflict("Проверка остатка не прошла. Изменения отменены.");
      const note=summary+(plan.days?" · срок до "+after.end:"")+" · "+reason;
      const audit={action:"debt_adjusted",summary:note,meta:{before:state,after,reason,entryIds:added.map(e=>e.id)}};
      await logActivity(req,{entity:"rental",entityId:rid,...audit},tx);
      for(const d of open){
        const f=await caseFinance(d,tx);
        // При полном списании сохраняется последняя сумма дела и фактическая оплата.
        // Остаток закрытого дела равен нулю, в кассу деньги не поступали.
        if(f.remaining>0)await tx.update(debtors).set({totalAmount:f.total,updatedAt:new Date()}).where(eq(debtors.id,d.id));
        await tx.insert(debtorNotes).values({debtorId:d.id,text:note,userId});
        await logActivity(req,{entity:"debtor",entityId:d.id,...audit},tx);
        if(!f.remaining){
          const at=new Date();
          const closedReason="Списание остатка · "+reason;
          await tx.update(debtors).set({stage:"closed_written_off",clientStatus:"closed",
            stageEnteredAt:at,closedAt:at,updatedAt:at,closedReason}).where(eq(debtors.id,d.id));
          await tx.insert(debtorStageEvents).values({debtorId:d.id,fromStage:d.stage,
            toStage:"closed_written_off",reason:closedReason,userId});
        }
      }
      return after;
    })}catch(e){
      if(!(e instanceof AccountConflict))throw e;
      return reply.code(409).send({error:"changed",message:e.message});
    }
  });

  app.post("/assign",{preHandler:requireRole("director")},async(req,reply)=>{
    const parsed=z.object({ids:z.array(z.number().int().positive()).min(1),userId:z.number().int().positive()}).safeParse(req.body);
    if(!parsed.success)return reply.code(400).send({error:"validation"});
    const {ids,userId}=parsed.data;
    const [actor]=await db.select({name:users.name}).from(users).where(and(eq(users.id,userId),eq(users.active,true)));
    if(!actor)return reply.code(409).send({error:"user"});
    return db.transaction(async tx=>{
      const rows=await tx.select().from(debtors).where(inArray(debtors.id,ids)).orderBy(debtors.id).for("update");
      if(rows.length!==ids.length||rows.some(d=>isClosed(d.stage as Stage)||d.clientId!==rows[0]?.clientId||(!d.clientId&&ids.length>1)))
        return reply.code(409).send({error:"cases_changed"});
      await tx.update(debtors).set({assignedUserId:userId,updatedAt:new Date()}).where(inArray(debtors.id,ids));
      for(const d of rows)await logActivity(req,{entity:"debtor",entityId:d.id,action:"assigned",summary:d.caseNumber+" · ответственный "+actor.name},tx);
      return {ok:true};
    });
  });
  app.post("/receipt", async (req,reply) => {
    const parsed = receiptBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({error:"validation",message:"Проверьте суммы по делам"});
    return postReceipt(app,req,reply,parsed.data);
  });
  app.get<{
    Querystring: { workspace?: string; stage?: string; type?: string; closed?: string };
  }>("/", async (req, reply) => {
    const started = performance.now();
    // v0.6: авто-ингест должников из аренд (просрочка/ущерб/паркинг/...).
    await syncRentalDebtorCases().catch((e) =>
      app.log.warn({ err: e }, "debtor sync failed"),
    );
    const synced = performance.now();
    const rows = await db.select().from(debtors).orderBy(desc(debtors.createdAt));
    // По умолчанию исключаем closed_*
    const includeClosed = req.query.closed === "1";
    const filtered = rows.filter((r) => {
      if (!includeClosed && isClosed(r.stage as Stage)) return false;
      if (req.query.stage && r.stage !== req.query.stage) return false;
      if (req.query.type && r.type !== req.query.type) return false;
      return true;
    });
    const sorted = sortByPriority(
      filtered.map((r) => ({
        ...r,
        stage: r.stage as Stage,
      })),
      { includeClosed },
    );
    // v0.6: подмешиваем имя/телефон клиента (для списка дел) — как в /today.
    const cids = sorted.map((r) => r.clientId).filter(Boolean) as number[];
    const ids = sorted.map(d=>d.id);
    const rentalIds = [...new Set(sorted.flatMap(d=>d.relatedRentalId?[d.relatedRentalId]:[]))];
    // Сначала синхронизация. Независимые чтения запускаем вместе только после неё.
    const [names, fin, photos, details] = await Promise.all([
      cids.length ? db.select({ id: clients.id, name: clients.name, phone: clients.phone })
        .from(clients).where(inArray(clients.id, [...new Set(cids)])) : [],
      loadCaseFinance(sorted),
      clientPhotoKeys(cids),
      req.query.workspace==="1" && ids.length ? Promise.all([
        db.select().from(debtorPayments).where(inArray(debtorPayments.debtorId,ids)),
        db.select().from(debtorCalls).where(inArray(debtorCalls.debtorId,ids)),
        db.select().from(debtorNotes).where(inArray(debtorNotes.debtorId,ids)),
        db.select().from(debtorStageEvents).where(inArray(debtorStageEvents.debtorId,ids)),
        db.select({id:users.id,name:users.name}).from(users).where(eq(users.active,true)),
        db.select({id:rentals.id, start:rentals.startAt, planned:rentals.endPlannedAt, end:rentals.endActualAt,rate:rentals.rate,unit:rentals.rateUnit})
          .from(rentals).where(inArray(rentals.id,rentalIds)),
        db.select({id:damageReports.id,note:damageReports.note,total:damageReports.total,deposit:damageReports.depositCovered,createdAt:damageReports.createdAt})
          .from(damageReports).where(inArray(damageReports.rentalId,rentalIds)),
      ]) : null,
    ]);
    const nameMap = new Map(names.map(c => [c.id, c]));
    // Индексируем списки один раз, сохраняя порядок строк внутри каждого дела.
    const group = <T extends { debtorId: number }>(rows: T[]) => {
      const byId = new Map<number, T[]>();
      for (const row of rows) {
        const bucket = byId.get(row.debtorId);
        if (bucket) bucket.push(row);
        else byId.set(row.debtorId, [row]);
      }
      return (id: number) => byId.get(id) ?? [];
    };
    const byCase = details && {
      payments: group(await casePaymentHistory(details[0])), calls: group(details[1]), notes: group(details[2]), events: group(details[3]),
      rentals: new Map(details[5].map(r => [r.id, r])), reports: new Map(details[6].map(r => [r.id, r])),
    };
    const items = sorted.map((r) => {
      const c = r.clientId ? nameMap.get(r.clientId) ?? null : null;
      const f = fin.get(r.id);
      const plan = byCase ? paymentBalances(byCase.payments(r.id)) : [];
      return {
        ...r,
        ...(byCase ? {plan, scheduleKey:scheduleKey(plan,r.paymentDueDate), contacts:byCase.calls(r.id),
          memo:byCase.notes(r.id), events:byCase.events(r.id),
          rental:r.relatedRentalId ? byCase.rentals.get(r.relatedRentalId) : undefined,
          report:r.damageReportId ? byCase.reports.get(r.damageReportId) : undefined} : {}),
        clientName: c?.name ?? r.externalName ?? null,
        clientPhone: c?.phone ?? r.externalPhone ?? null,
        clientPhotoKey: r.clientId ? photos.get(r.clientId) ?? null : null,
        totalAmount: f?.total ?? r.totalAmount,
        paid: f?.paid ?? 0,
        remaining: f?.remaining ?? r.totalAmount,
        penalty: f?.penalty ?? 0,
      };
    });
    reply.header("Server-Timing", `sync;dur=${Math.round(synced - started)}, cases;dur=${Math.round(performance.now() - synced)}`);
    return { items, staff:details?.[4] };
  });

  // ---------- GET /today ----------
  app.get("/today", async () => {
    await syncRentalDebtorCases().catch((e) =>
      app.log.warn({ err: e }, "debtor sync failed"),
    );
    const rows = await db.select().from(debtors);
    const payments = await casePaymentHistory(await db.select().from(debtorPayments));
    const paymentsByDebtor = new Map<number, typeof payments>();
    for (const p of payments) {
      const arr = paymentsByDebtor.get(p.debtorId) ?? [];
      arr.push(p);
      paymentsByDebtor.set(p.debtorId, arr);
    }
    // join clients lazily
    const clientIds = rows.map((r) => r.clientId).filter(Boolean) as number[];
    const clientsMap = new Map<number, { name: string; phone: string }>();
    if (clientIds.length > 0) {
      const cs = await db.select().from(clients);
      for (const c of cs) clientsMap.set(c.id, { name: c.name, phone: c.phone });
    }

    const fin = await loadCaseFinance(rows);
    const photos = await clientPhotoKeys(clientIds);
    const list: DebtorForToday[] = rows.map((r) => {
      const cd = clientDisplayName(r, r.clientId ? clientsMap.get(r.clientId) ?? null : null);
      return {
        remaining: fin.get(r.id)?.remaining ?? r.totalAmount,
        paid: fin.get(r.id)?.paid ?? 0,
        clientId: r.clientId,
        paymentDueDate: r.paymentDueDate,
        clientPhone: cd.phone,
        clientPhotoKey: r.clientId ? photos.get(r.clientId) ?? null : null,
        id: r.id,
        caseNumber: r.caseNumber,
        type: r.type as DebtType,
        stage: r.stage as Stage,
        stageEnteredAt: r.stageEnteredAt,
        lastLawyerUpdateAt: r.lastLawyerUpdateAt,
        totalAmount: r.totalAmount,
        psyRating: r.psyRating,
        clientStatus: r.clientStatus as "active" | "closed",
        clientName: cd.name,
        payments: paymentsForTotals(paymentBalances(paymentsByDebtor.get(r.id) ?? []),fin.get(r.id)?.remaining ?? 0,r.paymentDueDate),
      };
    });

    const bundle = getTodayBundle(list);
    return bundle;
  });

  // ---------- GET /dashboard-stats ----------
  app.get("/dashboard-stats", async () => {
    await syncRentalDebtorCases().catch((e) =>
      app.log.warn({ err: e }, "debtor sync failed"),
    );
    const rows = await db.select().from(debtors);
    const payments = await casePaymentHistory(await db.select().from(debtorPayments));
    const paymentsByDebtor = new Map<number, typeof payments>();
    for (const p of payments) {
      const arr = paymentsByDebtor.get(p.debtorId) ?? [];
      arr.push(p);
      paymentsByDebtor.set(p.debtorId, arr);
    }

    const activeRows = rows.filter((r) => !isClosed(r.stage as Stage));
    const balances = await loadCaseFinance(activeRows);
    const overdueCases: { id: number; type: string; sum: number; caseNumber: string }[] = [];
    let totalOverdue = 0;
    for (const r of activeRows) {
      const ps = paymentsForTotals(paymentBalances(paymentsByDebtor.get(r.id) ?? []),balances.get(r.id)?.remaining ?? 0,r.paymentDueDate);
      const sum = overdueAmount(ps,new Date(mskTodayYmd()));
      if (sum > 0) {
        overdueCases.push({
          id: r.id,
          type: r.type,
          sum,
          caseNumber: r.caseNumber,
        });
        totalOverdue += sum;
      }
    }
    // bucketing
    const rentalBucket = overdueCases.filter((c) => c.type === "rental_overdue");
    const damageBucket = overdueCases.filter((c) =>
      ["damage", "dtp_guilty"].includes(c.type),
    );
    const otherBucket = overdueCases.filter(
      (c) => !["rental_overdue", "damage", "dtp_guilty"].includes(c.type),
    );
    return {
      totalActive: activeRows.length,
      totalOverdueSum: totalOverdue,
      buckets: {
        rental: { count: rentalBucket.length, items: rentalBucket },
        damage: { count: damageBucket.length, items: damageBucket },
        other: { count: otherBucket.length, items: otherBucket },
      },
    };
  });

  // ---------- GET /:id ----------
  app.get<{ Params: { id: string } }>("/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    // 23.10: история дела — по реальным платежам (приняли где угодно).
    await reconcileCaseHistory([id]).catch((e) =>
      app.log.warn({ err: e }, "debtor history reconcile failed"),
    );
    const d = await getDebtor(id);
    if (!d) return reply.code(404).send({ error: "not found" });

    const payments = await loadPayments(id);
    const stageEvents = await db
      .select()
      .from(debtorStageEvents)
      .where(eq(debtorStageEvents.debtorId, id))
      .orderBy(desc(debtorStageEvents.createdAt));
    const calls = await db
      .select()
      .from(debtorCalls)
      .where(eq(debtorCalls.debtorId, id))
      .orderBy(desc(debtorCalls.createdAt));
    const notes = await db
      .select()
      .from(debtorNotes)
      .where(eq(debtorNotes.debtorId, id))
      .orderBy(desc(debtorNotes.createdAt));

    let client: { name: string; phone: string } | null = null;
    if (d.clientId) {
      const [c] = await db
        .select({ name: clients.name, phone: clients.phone })
        .from(clients)
        .where(eq(clients.id, d.clientId));
      client = c ?? null;
    }
    const display = clientDisplayName(d, client);
    const fin = await caseFinance(d);
    const photoKey = d.clientId
      ? (await clientPhotoKeys([d.clientId])).get(d.clientId) ?? null
      : null;
    let damageReport: { id: number; rentalId: number; payDueDate: string | null; total: number; depositCovered: number } | null = null;
    if (d.damageReportId != null) {
      const [r] = await db
        .select({
          id: damageReports.id,
          rentalId: damageReports.rentalId,
          payDueDate: damageReports.payDueDate,
          total: damageReports.total,
          depositCovered: damageReports.depositCovered,
        })
        .from(damageReports)
        .where(eq(damageReports.id, d.damageReportId));
      damageReport = r ?? null;
    }
    // 23.10: дело по выкупу — сводка сделки (откуда долг).
    let buyoutDeal: {
      id: number;
      scooterName: string | null;
      status: string;
      total: number;
      left: number;
      overdueAmount: number;
      overdueCount: number;
      overdueDays: number;
      nextDue: string | null;
      paidCount: number;
      count: number;
    } | null = null;
    if (d.buyoutDealId != null) {
      const [dl] = await db.select().from(buyoutDeals).where(eq(buyoutDeals.id, d.buyoutDealId));
      if (dl) {
        const sch = await db
          .select()
          .from(buyoutSchedule)
          .where(eq(buyoutSchedule.dealId, dl.id))
          .orderBy(asc(buyoutSchedule.seq));
        const pr = computeProgress(dl, sch);
        buyoutDeal = {
          id: dl.id,
          scooterName: dl.scooterName,
          status: dl.status,
          total: dl.total,
          left: pr.left,
          overdueAmount: pr.overdueAmount,
          overdueCount: pr.overdueCount,
          overdueDays: pr.overdueDays,
          nextDue: pr.nextDue?.date ?? null,
          paidCount: pr.paidCount,
          count: sch.length,
        };
      }
    }

    const psForCalc = paymentsForTotals(payments,isClosed(d.stage as Stage)?0:fin.remaining,d.paymentDueDate);
    const paid = fin.paid;
    const recommendation = recommendNextAction({
      stage: d.stage as Stage,
      stageEnteredAt: d.stageEnteredAt,
      lastLawyerUpdateAt: d.lastLawyerUpdateAt,
      totalAmount: fin.total,
      payments: psForCalc,
    });
    const forecast = calculateInsuranceForecast({
      type: d.type as DebtType,
      insuranceEstimate: d.insuranceEstimate,
      insurancePayout: d.insurancePayout,
      repairCost: d.repairCost,
    });

    return {
      ...d,
      totalAmount: fin.total,
      scheduleKey: scheduleKey(payments,d.paymentDueDate),
      displayName: display.name,
      displayPhone: display.phone,
      clientPhotoKey: photoKey,
      paid,
      remaining: fin.remaining,
      penalty: fin.penalty,
      penaltyDays: fin.penaltyDays,
      penaltyPerDay: PENALTY_PER_DAY,
      reportBalance: fin.reportBalance,
      damageReport,
      buyoutDeal,
      progressPercent: progressPercent(fin.total, paid),
      overdueDays: overdueDays(psForCalc,new Date(mskTodayYmd())),
      overdueAmount: overdueAmount(psForCalc,new Date(mskTodayYmd())),
      payments,
      stageEvents,
      calls,
      notes,
      recommendation,
      forecast,
    };
  });

  // ---------- POST / (create) ----------
  app.post("/", async (req, reply) => {
    const parsed = CreateBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "validation", issues: parsed.error.issues });
    }
    const body = parsed.data;
    if(body.addCharge&&!body.comment?.trim())return reply.code(400).send({message:"Укажите причину начисления."});
    if (body.addCharge && !(await isDirectorSession(req)) &&
        (req.user.role!=="admin" || !await requireDirectorApproval(app,req,reply,"rental_balance_correction",()=>({
          summary:"Начислить долг по аренде №"+body.relatedRentalId,
          facts:[{label:"Сумма",value:body.totalAmount+" ₽"},{label:"Причина",value:body.comment??""}]
        })))) return reply.sent?reply:reply.code(403).send({error:"forbidden"});
    // Должен быть либо clientId, либо externalName+externalPhone
    if (!body.clientId && (!body.externalName || !body.externalPhone)) {
      return reply.code(400).send({
        error: "person_required",
        message: "Укажите клиента или ФИО+телефон внешнего человека",
      });
    }

    // 23.10: комментарий к делу обязателен (откуда долг, о чём договорились).
    if (!body.comment || body.comment.trim().length < 3) {
      return reply.code(400).send({
        error: "comment_required",
        message: "Добавьте комментарий: откуда долг и о чём договорились",
      });
    }
    const userId = req.user?.userId ?? null;
    try {
      const row = await db.transaction(async tx=>{
        await tx.execute(sql`select pg_advisory_xact_lock(721004)`);
        const caseNumber = await nextCaseNumber(tx);
        if (body.damageReportId && !body.relatedRentalId) throw new AccountConflict("Выберите аренду по акту");
        if (body.relatedRentalId) {
          const rid = body.relatedRentalId;
          const [r] = await tx.select().from(rentals).where(eq(rentals.id,rid)).for("update");
          if (!r || r.clientId !== body.clientId) throw new AccountConflict("Проверьте клиента и аренду");
          const linked = await tx.select().from(debtors).where(eq(debtors.relatedRentalId,rid));
          if (body.damageReportId) {
            const [a] = await tx.select().from(damageReports).where(eq(damageReports.id,body.damageReportId)).for("update");
            if (!a || a.rentalId!==rid || body.type!=="damage") throw new AccountConflict("Акт и аренда не совпадают");
            if (linked.some(d=>d.damageReportId===a.id)) throw new AccountConflict("По акту уже есть дело");
            const pays = await tx.select().from(payments).where(and(eq(payments.damageReportId,a.id),eq(payments.paid,true),eq(payments.type,"damage")));
            const remaining = a.total-a.depositCovered-pays.reduce((s,p)=>s+p.amount,0);
            if (body.totalAmount!==remaining) throw new AccountConflict("Остаток по акту изменился");
          } else {
            if (body.type!=="rental_overdue" || r.status!=="completed") throw new AccountConflict("Выберите завершённую аренду");
            if (linked.some(d=>!d.damageReportId && !d.buyoutDealId && d.type==="rental_overdue" && !isClosed(d.stage as Stage)))
              throw new AccountConflict("По аренде уже есть открытое дело");
            const due=(await rentOutstanding([rid],tx)).get(rid) ?? 0;
            if (due===0 && body.addCharge) {
              await tx.insert(debtEntries).values({rentalId:rid,kind:"manual_charge",amount:body.totalAmount,comment:body.comment,createdByUserId:userId});
              await logActivity(req,{entity:"rental",entityId:rid,action:"debt_manual",summary:`${caseNumber} · начислен долг ${body.totalAmount} ₽ · ${body.comment}`},tx);
            } else if (due!==body.totalAmount || body.addCharge) throw new AccountConflict("Остаток аренды изменился. Обновите основание");
          }
        }
        const { addCharge: _charge, ...fields } = body;
        const [created] = await tx.insert(debtors).values({...fields,caseNumber,stage:"created",createdByUserId:userId,assignedUserId:userId}).returning();
        if (!created) throw new Error("Не удалось создать дело");
        await tx.insert(debtorStageEvents).values({debtorId:created.id,fromStage:null,toStage:"created",reason:"создание дела",userId});
        await logActivity(req,{entity:"debtor",entityId:created.id,action:"created",
          summary:`Заведено дело ${caseNumber} · ${typeLabel(created.type as DebtType)} · ${created.totalAmount} ₽ · ${created.comment}`},tx);
        return created;
      });
      return reply.code(201).send(row);
    } catch (e) {
      if (!(e instanceof AccountConflict)) throw e;
      return reply.code(409).send({error:"source_conflict",message:e.message});
    }
  });

  // ---------- GET /by-damage-report/:reportId (Этап 3) ----------
  // Найти дело, заведённое из акта — для кнопки «Досудебное дело →»: открыть
  // существующее или, если нет, фронт создаст новое.
  app.get<{ Params: { reportId: string } }>(
    "/by-damage-report/:reportId",
    async (req, reply) => {
      const reportId = Number(req.params.reportId);
      if (!Number.isFinite(reportId))
        return reply.code(400).send({ error: "bad id" });
      const [row] = await db
        .select()
        .from(debtors)
        .where(eq(debtors.damageReportId, reportId))
        .limit(1);
      return { debtor: row ?? null };
    },
  );

  // ---------- GET /by-rentals?ids=1,2 (партия 23.10) ----------
  // Дела по арендам — для красной ссылки «Ущерб → в «Должниках»» в карточке
  // аренды (вся цепочка продлений).
  app.get<{ Params: { id: string }; Querystring: { kind?: string; format?: string } }>(
    "/:id/rental-document", async (req, reply) => {
      const id = Number(req.params.id);
      const kind = req.query.kind;
      if (!Number.isSafeInteger(id) || (kind !== "claim" && kind !== "receipt"))
        return reply.code(400).send({ error: "bad_document" });
      const [row] = await db.select({ d: debtors, r: rentals, name: clients.name }).from(debtors)
        .innerJoin(rentals, eq(rentals.id, debtors.relatedRentalId))
        .innerJoin(clients, eq(clients.id, rentals.clientId)).where(eq(debtors.id, id));
      if (!row || row.r.status !== "completed" || row.d.type !== "rental_overdue" ||
          row.d.clientId !== row.r.clientId || row.d.damageReportId || row.d.buyoutDealId || isClosed(row.d.stage as Stage))
        return reply.code(409).send({ error: "no_closed_rental_debt" });
      const remaining = (await loadCaseFinance([row.d])).get(id)?.remaining ?? 0;
      if (remaining <= 0) return reply.code(409).send({ error: "paid" });
      const html = rentalDebtDocument(kind, row.name, row.r, remaining);
      reply.header("Cache-Control", "no-store");
      if (req.query.format === "docx") {
        reply.header("Content-Disposition", 'attachment; filename="rental-' + row.r.id + '-' + kind + '.doc"');
        return reply.type("application/msword; charset=utf-8").send(html);
      }
      return reply.type("text/html; charset=utf-8").send(html);
    });
  app.get<{ Querystring: { ids?: string } }>("/by-rentals", async (req) => {
    const ids = (req.query.ids ?? "")
      .split(",")
      .map((x) => Number(x))
      .filter((x) => Number.isFinite(x) && x > 0)
      .slice(0, 200);
    if (ids.length === 0) return { items: [] };
    await syncRentalDebtorCases().catch((e) =>
      app.log.warn({ err: e }, "debtor sync failed"),
    );
    const rows = await db
      .select()
      .from(debtors)
      .where(inArray(debtors.relatedRentalId, ids));
    const fin = await loadCaseFinance(rows);
    return {
      items: rows.map((r) => ({
        id: r.id,
        caseNumber: r.caseNumber,
        type: r.type,
        stage: r.stage,
        relatedRentalId: r.relatedRentalId,
        damageReportId: r.damageReportId,
        paymentDueDate: r.paymentDueDate,
        total: fin.get(r.id)?.total ?? r.totalAmount,
        remaining: fin.get(r.id)?.remaining ?? r.totalAmount,
      })),
    };
  });

  // ---------- POST /:id/payment-check (партия 23.10) ----------
  // Срок оплаты из акта прошёл — «Пришла ли оплата?»:
  //   Да       → принимаем остаток, дело закрывается;
  //   Частично → принимаем сумму, остаток ждём ещё N дней (спросим снова);
  //   Нет      → дело в работу (прозвон), срок снимается.
  app.post<{ Params: { id: string } }>(
    "/:id/payment-check",
    async (req, reply) => {
      const id = Number(req.params.id);
      const parsed = PaymentCheckBody.safeParse(req.body);
      if (!parsed.success)
        return reply
          .code(400)
          .send({ error: "validation", issues: parsed.error.issues });
      const d = await getDebtor(id);
      if (!d) return reply.code(404).send({ error: "not found" });
      if (isClosed(d.stage as Stage))
        return reply.code(400).send({ error: "closed", message: "Дело уже закрыто" });
      const { answer } = parsed.data;
      if (answer !== "no") {
        const f = await caseFinance(d);
        const { method="cash", cashAmount, expectedSchedule, requestId, days=3 } = parsed.data;
        const expectedRemaining = parsed.data.expectedRemaining ?? f.remaining;
        const amount = answer === "yes" ? expectedRemaining : parsed.data.amount ?? 0;
        if (amount <= 0 || (answer === "partial" && amount >= expectedRemaining))
          return reply.code(400).send({error:"bad_amount",message:"Проверьте сумму оплаты и остаток долга"});
        const rest=amount-(parsed.data.wallet?.amount??0);
        const cash = method === "cash" ? rest : method === "mixed" ? cashAmount ?? -1 : 0;
        if (method === "mixed" && (cash <= 0 || cash >= rest))
          return reply.code(400).send({error:"invalid_split",message:"Укажите обе части смешанной оплаты"});
        const due = answer === "partial" ? addDaysYmd(mskTodayYmd(),days) : null;
        const result = await postReceipt(app, req, reply, {
          requestId:requestId ?? randomUUID(),parts:[{id,amount,expectedRemaining,expectedSchedule}],cash,transfer:rest-cash,wallet:parsed.data.wallet,
        },{note:due?"Частичная оплата по акту":"Оплата по акту",checkDueDate:due});
        if(reply.sent || !result) return;
        return {...result, paymentDueDate:due};
      }
      // Нет — в работу.
      await db
        .update(debtors)
        .set({ paymentDueDate: null, updatedAt: new Date() })
        .where(eq(debtors.id, id));
      await logActivity(req, {
        entity: "debtor",
        entityId: id,
        action: "payment_check",
        summary: `${d.caseNumber}: «Пришла ли оплата?» — нет, дело в работу (прозвон)`,
      });
      return { ok: true };
    },
  );

  // ---------- PATCH /:id ----------
  app.patch<{ Params: { id: string } }>("/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const parsed = PatchBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "validation", issues: parsed.error.issues });
    }
    const before = await getDebtor(id);
    if (!before) return reply.code(404).send({ error: "not found" });
    if (parsed.data.penaltyEnabled !== undefined && parsed.data.penaltyEnabled!==before.penaltyEnabled &&
        !(await isDirectorSession(req)) && !await requireDirectorApproval(app,req,reply,"debt_adjust",()=>({
          summary:(parsed.data.penaltyEnabled?"Включить":"Отключить")+" пеню · "+before.caseNumber, facts:[]
        }))) return reply;
    const patch: Partial<typeof debtors.$inferInsert> = { ...parsed.data };
    if (parsed.data.penaltyEnabled === true && !before.penaltyFrom) {
      let from = before.paymentDueDate;
      if (!from && before.damageReportId != null) {
        const [r] = await db
          .select({ due: damageReports.payDueDate })
          .from(damageReports)
          .where(eq(damageReports.id, before.damageReportId));
        from = r?.due ?? null;
      }
      patch.penaltyFrom = from ?? mskTodayYmd();
    }
    const [row] = await db
      .update(debtors)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(debtors.id, id))
      .returning();
    if (!row) return reply.code(404).send({ error: "not found" });
    if (
      parsed.data.penaltyEnabled !== undefined &&
      parsed.data.penaltyEnabled !== before.penaltyEnabled
    ) {
      await logActivity(req, {
        entity: "debtor",
        entityId: id,
        action: "penalty_toggle",
        summary: `${row.caseNumber}: пеня по п. 5.7 договора (${PENALTY_PER_DAY.toLocaleString("ru-RU")} ₽/день) — ${row.penaltyEnabled ? "включена" : "выключена"}`,
        diff: {
          penalty: {
            label: "Пеня п. 5.7",
            from: before.penaltyEnabled ? "считается" : "не считается",
            to: row.penaltyEnabled ? "считается" : "не считается",
            kind: "text",
          },
        },
      });
    }
    if (
      parsed.data.paymentDueDate !== undefined &&
      parsed.data.paymentDueDate !== before.paymentDueDate
    ) {
      const ru = (v: string | null) =>
        v ? v.split("-").reverse().join(".") : "в работе";
      await logActivity(req, {
        entity: "debtor",
        entityId: id,
        action: "payment_due_changed",
        summary: `${row.caseNumber}: ждём оплату до — ${ru(before.paymentDueDate)} → ${ru(row.paymentDueDate)}`,
        diff: {
          due: {
            label: "Ждём оплату до",
            from: ru(before.paymentDueDate),
            to: ru(row.paymentDueDate),
            kind: "text",
          },
        },
      });
    }
    await autoCloseIfPaid(req, row);
    return row;
  });

  // ---------- POST /:id/transition ----------
  app.post<{ Params: { id: string } }>(
    "/:id/transition",
    async (req, reply) => {
      const id = Number(req.params.id);
      const parsed = TransitionBody.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "validation", issues: parsed.error.issues });
      }
      const d = await getDebtor(id);
      if (!d) return reply.code(404).send({ error: "not found" });

      const from = d.stage as Stage;
      const to = parsed.data.toStage as Stage;
      if (!canTransition(d.type as DebtType, from, to)) {
        return reply.code(400).send({
          error: "invalid_transition",
          message: `Переход ${stageLabel(from)} → ${stageLabel(to)} не разрешён для типа ${typeLabel(d.type as DebtType)}`,
        });
      }

      // Закрытие «оплачено» — ТОЛЬКО на основании платежей: сумма
      // зачисленного должна покрывать долг. Исключение — dtp_victim
      // (страховой поток: основание — полученная выплата, не график).
      const closeErr = await closedPaidBasisError(d, to);
      if (closeErr) return reply.code(400).send(closeErr);
      // 23.10: закрыть дело без денег (мировая, списание, суд, вернули
      // имущество) — только с подтверждением директора.
      if (
        to.startsWith("closed_") &&
        to !== "closed_paid" &&
        !(await requireDirectorApproval(app, req, reply, "debtor_close", () =>
          briefDebtorCase(d, `Закрыть дело — «${stageLabel(to)}»`, parsed.data.reason ?? null),
        ))
      )
        return;

      const userId = req.user?.userId ?? null;
      const now = new Date();
      const updateData: Partial<typeof debtors.$inferInsert> = {
        stage: to,
        stageEnteredAt: now,
        updatedAt: now,
      };
      if (to.startsWith("closed_")) {
        updateData.closedAt = now;
        updateData.closedReason = parsed.data.reason ?? null;
      }

      const [row] = await db
        .update(debtors)
        .set(updateData)
        .where(eq(debtors.id, id))
        .returning();

      await db.insert(debtorStageEvents).values({
        debtorId: id,
        fromStage: from,
        toStage: to,
        reason: parsed.data.reason ?? null,
        userId,
      });

      await logActivity(req, {
        entity: "debtor",
        entityId: id,
        action: "stage_changed",
        summary: `${d.caseNumber}: ${stageLabel(from)} → ${stageLabel(to)}${parsed.data.reason ? ` · ${parsed.data.reason}` : ""}`,
      });

      return row;
    },
  );

  // ---------- POST /:id/schedule ----------
  app.post<{ Params: { id: string } }>("/:id/schedule", async (req, reply) => {
    const id = Number(req.params.id);
    const parsed = ScheduleBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "validation", issues: parsed.error.issues });
    }
    return db.transaction(async tx => {
      const [d] = await tx.select().from(debtors).where(eq(debtors.id,id)).for("update");
      if (!d) return reply.code(404).send({ error: "not found" });
      const existing = await tx.select().from(debtorPayments).where(eq(debtorPayments.debtorId,id)).for("update");
      const remaining = (await caseFinance(d,tx)).remaining;
      const {expectedSchedule, expectedRemaining} = parsed.data;
      const previous = paymentBalances(await casePaymentHistory(existing, tx));
      if ((expectedRemaining != null && expectedRemaining !== remaining) ||
          (expectedSchedule != null && expectedSchedule !== scheduleKey(previous, d.paymentDueDate))) {
        return reply.code(409).send({error:"schedule_conflict", message:"Долг или график изменился. Обновите дело и проверьте взносы."});
      }
      const total = parsed.data.totalAmount ?? remaining;
      if (total>remaining||isClosed(d.stage as Stage)) return reply.code(409).send({error:"schedule_conflict",message:"Проверьте остаток по делу"});
      if (total <= 0) {
        return reply
          .code(400)
          .send({ error: "nothing_to_schedule", message: "Долг уже погашен" });
      }

      if (parsed.data.mode === "by_count" && total < parsed.data.count!)
        return reply.code(400).send({error:"schedule_failed",message:"Каждый взнос должен быть не меньше 1 ₽"});
      const [yS, mS, dS] = parsed.data.startDate.split("-").map(Number);
      const startDate = new Date(yS!, mS! - 1, dS!, 0, 0, 0, 0);
      let schedule;
      try {
        schedule =
          parsed.data.mode === "by_amount"
            ? buildScheduleByAmount({
                totalAmount: total,
                perPayment: parsed.data.perPayment!,
                startDate,
                frequency: parsed.data.frequency,
              })
            : buildSchedule({
                totalAmount: total,
                count: parsed.data.count!,
                startDate,
                frequency: parsed.data.frequency,
              });
      } catch (e) {
        return reply.code(400).send({ error: "schedule_failed", message: (e as Error).message });
      }

      // Удаляем существующие НЕоплаченные плановые платежи; оплаченные строки
      // (история) сохраняем, а новые нумеруем после них.
      await tx
        .delete(debtorPayments)
        .where(
          sql`${debtorPayments.debtorId} = ${id} AND ${debtorPayments.paidAt} IS NULL`,
        );
      const paidRows = existing.filter((p) => p.paidAt != null);
      const nOffset = paidRows.reduce((m, p) => Math.max(m, p.n), 0);

      const inserted = await tx
        .insert(debtorPayments)
        .values(
          schedule.map((s) => ({
            debtorId: id,
            n: nOffset + s.n,
            scheduledDate: `${s.date.getFullYear()}-${String(s.date.getMonth() + 1).padStart(2, "0")}-${String(s.date.getDate()).padStart(2, "0")}`,
            scheduledAmount: s.amount,
          })),
        )
        .returning();

      // Создание графика = вход в стадию «График платежей». Переводим явно
      // (минуя строгий state-machine), т.к. это действие по смыслу и есть
      // переход — иначе график без стадии выглядит несвязно.
      const userId = req.user?.userId ?? null;
      const now = new Date();
      const changed = previous.some(p => !p.paidAt);
      const freqLabel = {
        daily: "ежедневно", every3: "каждые 3 дня", weekly: "еженедельно",
        biweekly: "раз в 2 недели", monthly: "ежемесячно",
      }[parsed.data.frequency];
      const summary = `${changed ? "График изменён" : "График создан"} · ${total.toLocaleString("ru-RU")} ₽ · взносов ${inserted.length}, ${freqLabel} · с ${parsed.data.startDate.split("-").reverse().join(".")}`;
      await tx.update(debtors).set({
        stage: "payment_schedule", updatedAt: now,
        ...(d.stage !== "payment_schedule" ? {stageEnteredAt: now} : {}),
      }).where(eq(debtors.id, id));
      await tx.insert(debtorStageEvents).values({
        debtorId:id, fromStage:d.stage as Stage, toStage:"payment_schedule", reason:summary, userId,
      });
      const terms = (rows: typeof existing) => rows.filter(p=>!p.paidAt)
        .map(p=>({id:p.id,date:p.scheduledDate,amount:p.scheduledAmount}));
      await logActivity(req, {
        entity: "debtor",
        entityId: id,
        action: "schedule_created",
        summary: `${d.caseNumber} · ${summary}`,
        meta: {remaining, previous: terms(previous), schedule: terms(inserted)},
      }, tx);

      return { schedule: inserted };
    });
  });

  // ---------- POST /:id/payments ----------
  app.post<{ Params: { id: string } }>("/:id/payments", async (req, reply) => {
    const id = Number(req.params.id);
    const parsed = PaymentBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "validation", issues: parsed.error.issues });
    }
    const d = await getDebtor(id);
    if (!d) return reply.code(404).send({ error: "not found" });
    const p = parsed.data;
    const rest=p.amount-(p.wallet?.amount??0);
    if (p.method === "mixed" && (p.cashAmount == null || p.cashAmount <= 0 || p.cashAmount >= rest))
      return reply.code(400).send({error:"invalid_split",message:"Укажите обе части смешанной оплаты"});
    const f = await caseFinance(d);
    const cash = p.method === "cash" ? rest : p.method === "mixed" ? p.cashAmount ?? -1 : 0;
    return postReceipt(app,req,reply,{requestId: p.requestId ?? randomUUID(),
      parts:[{id,amount:p.amount,expectedRemaining:p.expectedRemaining ?? f.remaining,expectedSchedule:p.expectedSchedule}],cash,wallet:p.wallet,transfer:rest-cash},
      {note:p.note,paymentN:p.paymentN,allocate:p.allocate,paidAt:p.paidAt ? new Date(p.paidAt) : undefined});
  });

  // ---------- POST /:id/calls ----------
  app.post<{ Params: { id: string } }>("/:id/calls", async (req, reply) => {
    const id = Number(req.params.id);
    const parsed = CallBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "validation", issues: parsed.error.issues });
    }
    const d = await getDebtor(id);
    if (!d) return reply.code(404).send({ error: "not found" });
    const [row] = await db
      .insert(debtorCalls)
      .values({
        debtorId: id,
        outcome: parsed.data.outcome,
        promisedAmount: parsed.data.promisedAmount,
        followUpAt: parsed.data.followUpAt ? new Date(parsed.data.followUpAt) : null,
        promisedDate: parsed.data.promisedDate ?? null,
        note: parsed.data.note ?? null,
        userId: req.user?.userId ?? null,
      })
      .returning();

    const outcomeLabel: Record<string, string> = {
      answered: "ответил",
      no_answer: "не ответил",
      promised: "обещал к " + (parsed.data.promisedDate ?? "?"),
      refused: "отказался",
    };
    await logActivity(req, {
      entity: "debtor",
      entityId: id,
      action: "call_logged",
      summary: `${d.caseNumber}: звонок — ${outcomeLabel[parsed.data.outcome] ?? parsed.data.outcome}`,
    });
    return row;
  });

  // ---------- POST /:id/notes ----------
  app.post<{ Params: { id: string } }>("/:id/notes", async (req, reply) => {
    const id = Number(req.params.id);
    const parsed = NoteBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "validation", issues: parsed.error.issues });
    }
    const [row] = await db
      .insert(debtorNotes)
      .values({
        debtorId: id,
        text: parsed.data.text,
        userId: req.user?.userId ?? null,
      })
      .returning();
    return row;
  });

  // ---------- POST /:id/transfer-lawyer ----------
  app.post<{ Params: { id: string } }>(
    "/:id/transfer-lawyer",
    async (req, reply) => {
      const id = Number(req.params.id);
      const parsed = TransferLawyerBody.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "validation", issues: parsed.error.issues });
      }
      const d = await getDebtor(id);
      if (!d) return reply.code(404).send({ error: "not found" });

      const from = d.stage as Stage;
      const to: Stage = "lawyer";
      if (!canTransition(d.type as DebtType, from, to)) {
        return reply.code(400).send({
          error: "invalid_transition",
          message: `Из стадии ${stageLabel(from)} нельзя передать юристу`,
        });
      }

      const userId = req.user?.userId ?? null;
      const now = new Date();
      await db
        .update(debtors)
        .set({
          stage: to,
          stageEnteredAt: now,
          lawyerName: parsed.data.lawyerName,
          lastLawyerUpdateAt: now,
          updatedAt: now,
        })
        .where(eq(debtors.id, id));

      await db.insert(debtorStageEvents).values({
        debtorId: id,
        fromStage: from,
        toStage: to,
        reason: parsed.data.reason ?? `передано юристу ${parsed.data.lawyerName}`,
        userId,
      });

      await logActivity(req, {
        entity: "debtor",
        entityId: id,
        action: "transfer_lawyer",
        summary: `${d.caseNumber}: передано юристу «${parsed.data.lawyerName}»${parsed.data.reason ? ` · ${parsed.data.reason}` : ""}`,
      });

      return await getDebtor(id);
    },
  );

  // ---------- POST /:id/lawyer-update ----------
  app.post<{ Params: { id: string } }>(
    "/:id/lawyer-update",
    async (req, reply) => {
      const id = Number(req.params.id);
      const parsed = LawyerUpdateBody.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "validation", issues: parsed.error.issues });
      }
      const d = await getDebtor(id);
      if (!d) return reply.code(404).send({ error: "not found" });

      await db
        .update(debtors)
        .set({ lastLawyerUpdateAt: new Date(), updatedAt: new Date() })
        .where(eq(debtors.id, id));

      await db.insert(debtorNotes).values({
        debtorId: id,
        text: `[Юрист] ${parsed.data.note}`,
        userId: req.user?.userId ?? null,
      });

      await logActivity(req, {
        entity: "debtor",
        entityId: id,
        action: "lawyer_update",
        summary: `${d.caseNumber}: апдейт от юриста — ${parsed.data.note.slice(0, 80)}`,
      });

      return await getDebtor(id);
    },
  );

  // ---------- POST /:id/close ----------
  app.post<{ Params: { id: string } }>("/:id/close", async (req, reply) => {
    const id = Number(req.params.id);
    const parsed = CloseBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "validation", issues: parsed.error.issues });
    }
    const d = await getDebtor(id);
    if (!d) return reply.code(404).send({ error: "not found" });

    const from = d.stage as Stage;
    const to = parsed.data.toStage as Stage;
    if (!canTransition(d.type as DebtType, from, to)) {
      return reply.code(400).send({
        error: "invalid_transition",
        message: `Из ${stageLabel(from)} нельзя закрыть как ${stageLabel(to)}`,
      });
    }
    const closeErr = await closedPaidBasisError(d, to);
    if (closeErr) return reply.code(400).send(closeErr);
    if (
      to !== "closed_paid" &&
      !(await requireDirectorApproval(app, req, reply, "debtor_close", () =>
        briefDebtorCase(d, `Закрыть дело — «${stageLabel(to)}»`, parsed.data.reason ?? null),
      ))
    )
      return;
    const userId = req.user?.userId ?? null;
    const now = new Date();
    await db
      .update(debtors)
      .set({
        stage: to,
        stageEnteredAt: now,
        closedAt: now,
        closedReason: parsed.data.reason ?? null,
        updatedAt: now,
      })
      .where(eq(debtors.id, id));

    await db.insert(debtorStageEvents).values({
      debtorId: id,
      fromStage: from,
      toStage: to,
      reason: parsed.data.reason ?? null,
      userId,
    });

    await logActivity(req, {
      entity: "debtor",
      entityId: id,
      action: "closed",
      summary: `${d.caseNumber}: закрыто (${stageLabel(to)})${parsed.data.reason ? ` · ${parsed.data.reason}` : ""}`,
    });

    return await getDebtor(id);
  });

  // ---------- DELETE /:id — «Убрать из «Должников»» (с ключом директора) ----------
  // Дело, заведённое системой (по акту / аренде / выкупу), не стираем — иначе
  // синхронизация завела бы его снова: закрываем «списано» с причиной, и оно
  // уходит из списка. Ручное дело (без источника) удаляем.
  app.delete<{ Params: { id: string } }>("/:id", async (req, reply) => {
    const id = Number(req.params.id);
    const d = await getDebtor(id);
    if (!d) return reply.code(404).send({ error: "not found" });
    const body = (req.body ?? {}) as { reason?: unknown };
    const reason =
      typeof body.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 500) : null;
    if (!reason)
      return reply.code(400).send({ error: "reason_required", message: "Укажите причину" });
    if (
      !(await requireDirectorApproval(app, req, reply, "debtor_remove", () =>
        briefDebtorCase(d, "Убрать из «Должников»", reason),
      ))
    )
      return;
    const auto = d.damageReportId != null || d.relatedRentalId != null || d.buyoutDealId != null;
    if (auto) {
      const now = new Date();
      await db
        .update(debtors)
        .set({
          stage: "closed_written_off",
          clientStatus: "closed",
          stageEnteredAt: now,
          closedAt: now,
          closedReason: `Убрано из «Должников»: ${reason}`,
          updatedAt: now,
        })
        .where(eq(debtors.id, id));
      await db.insert(debtorStageEvents).values({
        debtorId: id,
        fromStage: d.stage as Stage,
        toStage: "closed_written_off",
        reason: `убрано из «Должников» (с подтверждением директора): ${reason}`,
        userId: req.user?.userId ?? null,
      });
    } else {
      if ((await loadPayments(id)).some(p=>p.receiptId)) return reply.code(409).send({error:"paid",message:"Дело с проведённым платежом нельзя удалить"});
      await db.delete(debtors).where(eq(debtors.id, id));
    }
    await logActivity(req, {
      entity: "debtor",
      entityId: id,
      action: "removed",
      summary: `${d.caseNumber}: убрано из «Должников» — ${reason}${auto ? "" : " (дело удалено)"}`,
      diff: {
        stage: {
          label: "Дело",
          from: stageLabel(d.stage as Stage),
          to: auto ? "закрыто: убрано из «Должников»" : "удалено",
          kind: "text",
        },
      },
    });
    return { ok: true, removed: !auto };
  });
}
