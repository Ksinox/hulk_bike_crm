/** Оплаченный остаток считаем с конца срока по фактической цене каждого
 * периода. При продлении могли измениться тариф и состав экипировки.
 * Паркинг сдвигает конец, но сам не добавляет оплаченных дней проката. */
type RentPayment = {
  amount: number; paid: boolean; rollbackSnapshot?: unknown;
  type?: string; note?: string | null;
};
type Period = { days: number; sum: number };

export function moscowDay(date: Date) {
  return new Date(date.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);
}

export function earlyReturnQuote(
  rental: Period & { endPlannedAt: Date },
  actual: string,
  rentPayments: RentPayment[],
) {
  const planned = moscowDay(rental.endPlannedAt);
  const days = Math.min(rental.days, Math.max(0, (Date.parse(planned) - Date.parse(actual)) / 86_400_000));
  // При сокращении срока первоначальный чек остаётся целым, разница
  // возвращается отдельной строкой. Залог и экипировка не меняют оплату аренды.
  const paid = Math.max(0, rentPayments.reduce((acc, p) => {
    if (!p.paid) return acc;
    if (p.type === "refund" && p.note?.startsWith("Коррекция периода")) return acc - p.amount;
    return !p.type || p.type === "rent" ? acc + p.amount : acc;
  }, 0));
  let balance = Math.min(paid, rental.sum);
  let left = days;
  let end: Period = rental;
  let unused = 0;
  // Снимки продлений содержат накопленные дни и сумму ДО изменения.
  const boundaries: Period[] = [];
  for (const p of rentPayments) {
    if (!p.paid || (p.type && p.type !== "rent")) continue;
    const prev = p.rollbackSnapshot as (Period & { kind: string }) | null;
    if (prev?.kind === "extend" && Number.isInteger(prev.days) && Number.isInteger(prev.sum))
      boundaries.push(prev);
  }
  boundaries.sort((a, b) => b.days - a.days);
  for (const start of [...boundaries, { days: 0, sum: 0 }]) {
    if (!left) break;
    if (start.days < 0 || start.days >= end.days || start.sum < 0 || start.sum > end.sum) continue;
    const length = end.days - start.days;
    const count = Math.min(length, left);
    unused += Math.round((end.sum - start.sum) * count / length);
    left -= count;
    end = start;
  }
  // Невнесённые деньги не могут превращаться в депозит.
  balance -= rental.sum - unused;
  return { planned, days, paid, credit: Math.max(0, balance) };
}
