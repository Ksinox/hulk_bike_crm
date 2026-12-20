import { collectiblePayment } from "./extensionReview.js";
/**
 * Партия 23.10 (заказчик: «клиент отдал долг через карточку аренды, а в
 * должниках всё ещё висел»). Деньги дела — из ПЕРВОИСТОЧНИКА:
 *
 *  • долг за аренду — сама аренда: ручной долг + паркинг + неоплаченная
 *    аренда (+ просрочка, пока аренда идёт);
 *  • ущерб — акт и его платежи; выкуп — график сделки.
 *
 * А история платежей дела сверяется с реальными платежами (reconcile):
 * где бы ни приняли деньги — карточка аренды, «Принять платёж», паркинг,
 * карточка клиента, сделка выкупа, — в деле появляется строка; отменили
 * платёж — строка уходит. Платежи, принятые в самих «Должниках», уже
 * записаны строкой дела и не дублируются (пометка «Должник» в примечании).
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  buyoutPayments,
  debtEntries,
  debtorPayments,
  debtors,
  parkingSessions,
  payments,
  rentals,
  users,
} from "../db/schema.js";
import { allocateReceipt, paymentBalances } from "./debtorAllocations.js";
import { isRentDebtPayment } from "./debtorOverdueReceipt.js";
import { localDay, overdueBill } from "./overdueBill.js";

const pool=db;

/** Платежи аренды, которыми гасят долг за аренду. */
export const RENT_DEBT_PAY_TYPES = ["rent", "fine", "parking", "swap_fee", "equipment_fee"] as const;

/** Деньги, принятые в самих «Должниках», помечены так в примечании. */
const FROM_DEBTORS = /«Должник/;

/** Текущий долг по аренде (без ущерба) — для дел «долг за аренду». */
export async function rentOutstanding(rentalIds: number[], db: Pick<typeof pool, "select"> = pool): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (rentalIds.length === 0) return out;
  const rows = await db
    .select({
      id: rentals.id,
      status: rentals.status,
      rate: rentals.rate,
      rateUnit: rentals.rateUnit,
      endPlannedAt: rentals.endPlannedAt,
      equipmentJson: rentals.equipmentJson,
    })
    .from(rentals)
    .where(inArray(rentals.id, rentalIds));
  const entries = await db.select().from(debtEntries).where(inArray(debtEntries.rentalId, rentalIds));
  const unpaid = await db
    .select({ rentalId: payments.rentalId, amount: payments.amount })
    .from(payments)
    .where(
      and(inArray(payments.rentalId, rentalIds), inArray(payments.type, ["rent", "swap_fee"]), eq(payments.paid, false), collectiblePayment),
    );
  const parking = await db
    .select({
      rentalId: parkingSessions.rentalId,
      amount: parkingSessions.amount,
      paidAmount: parkingSessions.paidAmount,
    })
    .from(parkingSessions)
    .where(inArray(parkingSessions.rentalId, rentalIds));
  for (const r of rows) {
    const my = entries.filter((e) => e.rentalId === r.id);
    const overdue = overdueBill(r,my).total;
    const manual = Math.max(
      0,
      my.filter((e) => e.kind === "manual_charge").reduce((s, e) => s + e.amount, 0) -
        my.filter((e) => e.kind === "manual_forgive").reduce((s, e) => s + e.amount, 0),
    );
    const park = parking
      .filter((p) => p.rentalId === r.id)
      .reduce((s, p) => s + Math.max(0, p.amount - p.paidAmount), 0);
    const rent = unpaid.filter((p) => p.rentalId === r.id).reduce((s, p) => s + p.amount, 0);
    out.set(r.id, overdue + manual + park + rent);
  }
  return out;
}

/** Оплачено по аренде с момента заведения дела (любым путём). */
export async function rentPaidSince(
  cases: { id: number; relatedRentalId: number; createdAt: Date; closedAt?: Date | null }[],
  db: Pick<typeof pool, "select"> = pool,
): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (cases.length === 0) return out;
  const pays = await db
    .select({
      rentalId: payments.rentalId,
      amount: payments.amount,
      paidAt: payments.paidAt,
      createdAt: payments.createdAt,
      type: payments.type,
      note: payments.note,
      debtorReceiptId: payments.debtorReceiptId,
      rollbackSnapshot: payments.rollbackSnapshot,
    })
    .from(payments)
    .where(
      and(
        inArray(payments.rentalId, cases.map((c) => c.relatedRentalId)),
        inArray(payments.type, [...RENT_DEBT_PAY_TYPES]),
        sql`COALESCE(${payments.note}, '') NOT LIKE 'Пеня по п. 5.7%'`,
        eq(payments.paid, true),
      ),
    );
  // При смешанной оплате одна квитанция может породить несколько
  // проводок, в том числе по разным договорам одного клиента.
  const receipts = await db.select({
    debtorId: debtorPayments.debtorId,
    amount: debtorPayments.paidAmount,
  }).from(debtorPayments).where(and(
    inArray(debtorPayments.debtorId, cases.map(c => c.id)),
    sql`${debtorPayments.receiptId} IS NOT NULL AND ${debtorPayments.paidAt} IS NOT NULL`,
  ));
  for (const c of cases) {
    const received = receipts.filter(row => row.debtorId === c.id).reduce((sum,row) => sum + (row.amount ?? 0), 0);
    const sum = pays
      .filter(p => p.rentalId === c.relatedRentalId && isRentDebtPayment(p, c.createdAt, c.closedAt))
      .reduce((s, p) => s + p.amount, received);
    out.set(c.id, sum);
  }
  return out;
}

// Ранние версии привязывали к делу даже продления после закрытия.
// Сохраняем исходные ссылки для аудита, но они не являются погашениями.
// Используем один критерий для итогов, истории и распределения по графику.
type PlanRow = typeof debtorPayments.$inferSelect;
export async function casePaymentHistory(rows: PlanRow[], db: Pick<typeof pool, "select"> = pool) {
  const ids = rows.flatMap(r => r.sourcePaymentId == null ? [] : [r.sourcePaymentId]);
  if (!ids.length) return rows;
  const origins = await db.select({
    id: payments.id, paid: payments.paid, paidAt: payments.paidAt, createdAt: payments.createdAt,
    type: payments.type, note: payments.note, debtorReceiptId: payments.debtorReceiptId,
    rollbackSnapshot: payments.rollbackSnapshot,
  }).from(payments).where(inArray(payments.id, ids));
  const sources = new Map(origins.map(p => [p.id, p]));
  const cases = await db.select({
    id: debtors.id, createdAt: debtors.createdAt, closedAt: debtors.closedAt,
    type: debtors.type, damageReportId: debtors.damageReportId, buyoutDealId: debtors.buyoutDealId,
  }).from(debtors).where(inArray(debtors.id, [...new Set(rows.map(r => r.debtorId))]));
  const rentalCases = new Map(cases.filter(c => c.type === "rental_overdue" && !c.damageReportId && !c.buyoutDealId)
    .map(c => [c.id, c]));
  return rows.filter(r => {
    const c = rentalCases.get(r.debtorId);
    if (!c || !r.sourcePaymentId) return true;
    const source = sources.get(r.sourcePaymentId);
    return source?.paid && isRentDebtPayment(source, c.createdAt, c.closedAt);
  });
}

const ymd = localDay;

/**
 * Сверка истории дела с реальными платежами. Идемпотентно.
 *  • платёж есть, строки нет → добавляем строку (кто принял и где);
 *  • строка ссылается на платёж, которого больше нет / снят «оплачен» →
 *    убираем строку (отменили — значит, денег нет).
 * Старые строки без ссылки (до 23.10) пробуем сопоставить по сумме и дню.
 */
export async function reconcileCaseHistory(
  caseIds?: number[],
  db: Pick<typeof pool, "select" | "insert" | "delete" | "update"> = pool,
): Promise<number> {
  if (caseIds && !caseIds.length) return 0;
  if (db === pool) return pool.transaction(tx => reconcileCaseHistory(caseIds, tx));
  // Чтение карточки и фоновая сверка не должны одновременно вставлять
  // вторую строку по одному и тому же платежу или расходовать один взнос.
  const all = await db.select().from(debtors)
    .where(caseIds ? inArray(debtors.id, caseIds) : undefined)
    .orderBy(debtors.id).for("update");
  const cases = all.filter(
    (c) =>
      (!caseIds || caseIds.includes(c.id)) &&
      (c.damageReportId != null || c.buyoutDealId != null || c.relatedRentalId != null) &&
      (!String(c.stage).startsWith("closed_") ||
        (c.closedAt && Date.now() - c.closedAt.getTime() < 14 * 86_400_000)),
  );
  if (cases.length === 0) return 0;
  const rows = await db
    .select()
    .from(debtorPayments)
    .where(inArray(debtorPayments.debtorId, cases.map((c) => c.id)));
  const userNames = new Map(
    (await db.select({ id: users.id, name: users.name }).from(users)).map((u) => [u.id, u.name]),
  );
  let changed = 0;

  // Все источники одним махом (а не запрос на каждое дело).
  const dealIds = cases.map((c) => c.buyoutDealId).filter((x): x is number => x != null);
  const reportIds = cases.map((c) => c.damageReportId).filter((x): x is number => x != null);
  const rentalIds = cases
    .filter((c) => c.damageReportId == null && c.buyoutDealId == null)
    .map((c) => c.relatedRentalId)
    .filter((x): x is number => x != null);
  const allBuyout = dealIds.length
    ? await db.select().from(buyoutPayments).where(inArray(buyoutPayments.dealId, dealIds))
    : [];
  const allDamage = reportIds.length
    ? await db
        .select()
        .from(payments)
        .where(and(inArray(payments.damageReportId, reportIds), eq(payments.type, "damage")))
    : [];
  const allRent = rentalIds.length
    ? await db
        .select()
        .from(payments)
        .where(
          and(inArray(payments.rentalId, rentalIds), inArray(payments.type, [...RENT_DEBT_PAY_TYPES])),
        )
    : [];

  for (const c of cases) {
    let mine = rows.filter((r) => r.debtorId === c.id);
    let maxN = mine.reduce((m, r) => Math.max(m, r.n), 0);
    type Src = { id: number; amount: number; at: Date; recordedAt?: Date; method: string; userId: number | null; what: string; note: string | null };
    let src: Src[] = [];
    let kind: "rent" | "buyout" = "rent";
    if (c.buyoutDealId != null) {
      kind = "buyout";
      const bp = allBuyout.filter(
        (p) => p.dealId === c.buyoutDealId && p.paidAt.getTime() >= c.createdAt.getTime(),
      );
      src = bp.map((p) => ({
        id: p.id,
        amount: p.amount,
        at: p.paidAt,
        method: p.method,
        userId: p.userId,
        what: "в сделке выкупа",
        note: p.note,
      }));
    } else {
      const ps =
        c.damageReportId != null
          ? allDamage.filter((p) => p.damageReportId === c.damageReportId)
          : allRent.filter((p) => p.rentalId === c.relatedRentalId && !p.note?.startsWith('Пеня по п. 5.7'));
      src = ps
        .filter(p => p.paid && !p.debtorReceiptId &&
          (c.damageReportId != null || isRentDebtPayment(p, c.createdAt, c.closedAt)))
        .map((p) => ({
          id: p.id,
          amount: p.amount,
          at: p.paidAt ?? p.createdAt,
          recordedAt: p.createdAt,
          method: p.method,
          userId: p.receivedByUserId,
          what:
            p.type === "parking"
              ? "паркинг, в карточке аренды"
              : p.type === "damage"
                ? "по акту, в карточке аренды"
                : "в карточке аренды",
          note: p.note,
        }));
    }
    const linkKey = kind === "buyout" ? "sourceBuyoutPaymentId" : "sourcePaymentId";
    const liveIds = new Set(src.map((s) => s.id));

    // Старые ошибочные связи с реальными продлениями сохраняем для аудита.
    // При расчёте графика они не расходуют ни одного взноса.
    if (kind === "rent" && c.damageReportId == null) {
      const paid = new Set(allRent.filter(p => p.rentalId === c.relatedRentalId && p.paid).map(p=>p.id));
      mine = mine.filter(r => !r.sourcePaymentId || liveIds.has(r.sourcePaymentId) || !paid.has(r.sourcePaymentId));
    }
    // Отменённые платежи — строки убираем.
    for (const r of mine) {
      const ref = r[linkKey as "sourcePaymentId"];
      if (ref != null && !liveIds.has(ref)) {
        await db.delete(debtorPayments).where(eq(debtorPayments.id, r.id));
        r.scheduleAllocations = null;
        changed++;
      }
    }
    // Новые платежи — строки добавляем.
    const linked = new Set(mine.map((r) => r[linkKey as "sourcePaymentId"]).filter((x) => x != null));
    for (const s of src.sort((a,b) => +a.at - +b.at || a.id-b.id)) {
      if (linked.has(s.id)) continue;
      if (s.note && FROM_DEBTORS.test(s.note)) continue; // принято в самих «Должниках»
      // Старые строки без ссылки (зеркало/дозапись до 23.10) — привязываем.
      const legacy = mine.find(
        (r) =>
          !r.receiptId && r[linkKey as "sourcePaymentId"] == null &&
          r.paidAt &&
          r.paidAmount === s.amount &&
          ymd(r.paidAt) === ymd(s.at),
      );
      if (legacy) {
        await db
          .update(debtorPayments)
          .set({ [linkKey]: s.id })
          .where(eq(debtorPayments.id, legacy.id));
        (legacy as Record<string, unknown>)[linkKey] = s.id;
        changed++;
        continue;
      }
      maxN += 1;
      const who = s.userId != null ? userNames.get(s.userId) : null;
      // Платёж до согласования графика уже учтён в его начальном остатке.
      const effectiveAt = s.recordedAt && s.recordedAt > s.at ? s.recordedAt : s.at;
      const eligible = paymentBalances(mine).filter(p => !p.paidAt && p.createdAt <= effectiveAt);
      const [added] = await db.insert(debtorPayments).values({
        scheduleAllocations: allocateReceipt(eligible, s.amount, effectiveAt >= c.createdAt ? c.paymentDueDate : null),
        debtorId: c.id,
        n: maxN,
        scheduledDate: ymd(s.at),
        scheduledAmount: s.amount,
        paidAt: s.at,
        paidAmount: s.amount,
        paidMethod: s.method === "deposit" ? "mixed" : s.method === "cash" ? "cash" : "transfer",
        ...(s.method === "deposit" ? { depositSpent:s.amount, cashAmount:0, transferAmount:0 } : {}),
        paidByUserId: s.userId,
        [linkKey]: s.id,
        note: `Принято ${s.what}${who ? ` · ${who}` : ""}`,
      }).returning();
      if (added) mine.push(added);
      changed++;
    }
  }
  return changed;
}
