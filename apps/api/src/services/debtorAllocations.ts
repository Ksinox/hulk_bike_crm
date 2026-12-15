import type { debtorPayments } from "../db/schema.js";

type Payment = typeof debtorPayments.$inferSelect;
type Part = NonNullable<Payment["scheduleAllocations"]>[number];
type Row = Pick<Payment, "id" | "scheduledAmount" | "scheduledDate" | "n" | "paidAt" | "scheduleAllocations">;

// Плановую строку сохраняем целиком до перепланирования. Остаток вычисляем по
// id, а не по дате или номеру: после перестройки оба могут повторяться.
// Снятие оплаты в карточке аренды удаляет её зеркало и возвращает остаток.
export function paymentBalances<T extends Row>(rows: T[]): T[] {
  const credited = new Map<number, number>();
  for (const p of rows) {
    if (!p.paidAt) continue;
    for (const part of p.scheduleAllocations ?? []) {
      if (part.planId !== null) credited.set(part.planId, (credited.get(part.planId) ?? 0) + part.amount);
    }
  }
  return rows.flatMap((p) => {
    if (p.paidAt) return [p];
    const scheduledAmount = p.scheduledAmount - (credited.get(p.id) ?? 0);
    return scheduledAmount > 0 ? [{ ...p, scheduledAmount }] : [];
  });
}

export function allocateReceipt(
  rows: Row[],
  amount: number,
  dueDate: string | null,
  options: { paymentN?: number; allocate?: "term" | "total" } = {},
) {
  const unpaid = rows
    .filter((p) => !p.paidAt)
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate) || a.n - b.n);
  const target = unpaid.find((p) => p.n === options.paymentN);
  if (options.paymentN != null && !target) return null;
  const order = unpaid.filter((p) => p !== target);
  if (options.allocate === "total") order.reverse();
  if (target) order.unshift(target);
  const parts: Part[] = [];
  for (const p of order) {
    if (amount <= 0) break;
    const take = Math.min(amount, p.scheduledAmount);
    parts.push({
      planId: p.id,
      dueDate: p.scheduledDate,
      amount: take,
      remainingAfter: p.scheduledAmount - take,
    });
    amount -= take;
  }
  if (amount > 0) parts.push({ planId: null, dueDate, amount });
  return parts;
}

// Сверяем график, показанный при приёме денег, под блокировкой дела.
export function scheduleKey(rows: Row[], dueDate: string | null) {
  return [
    dueDate ?? "",
    ...rows
      .filter((p) => !p.paidAt)
      .sort((a, b) => a.id - b.id)
      .map((p) => [p.id, p.scheduledDate, p.scheduledAmount].join(":")),
  ].join("|");
}

// Для просрочки дата дела относится только к части долга вне графика.
// Виртуальный остаток не попадает в историю операций и не получает номер взноса.
export function paymentsForTotals(
  rows: Pick<Payment, "scheduledDate" | "scheduledAmount" | "paidAt" | "paidAmount">[],
  remaining: number,
  dueDate: string | null,
) {
  let left = remaining;
  const totals = rows
    .slice()
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
    .flatMap((p) => {
      if (p.paidAt) return [p];
      const scheduledAmount = Math.min(left, p.scheduledAmount);
      left -= scheduledAmount;
      return scheduledAmount > 0 ? [{ ...p, scheduledAmount }] : [];
    });
  if (left > 0 && dueDate)
    totals.push({ scheduledDate: dueDate, scheduledAmount: left, paidAt: null, paidAmount: null });
  return totals;
}
