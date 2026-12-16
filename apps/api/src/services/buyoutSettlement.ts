export const moscowDay = (at = new Date()) =>
  at.toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" });

const day = (s: string) => Date.parse(s + "T00:00:00Z") / 86_400_000;

type Terms = {
  startDate: string | null;
  signedAt?: Date | null;
  markup: number;
  total: number;
  downPayment: number;
  scooterPrice: number;
};
type Row = { id: number; amount: number; paidAmount: number; dueDate: string };

/** В договоре срок идёт с подписания или с более ранней даты при оформлении задним числом. */
export function payoffStart(deal: Pick<Terms, "signedAt" | "startDate">) {
  const signed = deal.signedAt ? moscowDay(deal.signedAt) : null;
  return signed && (!deal.startDate || signed < deal.startDate) ? signed : deal.startDate;
}

/** Суммы в рублях. Дата последнего взноса учитывает и недельный, и свой график. */
export function payoffQuote(deal: Terms, rows: Row[], date: string) {
  const end = rows.reduce((last, r) => r.dueDate > last ? r.dueDate : last, "");
  const start = payoffStart(deal);
  const span = start && end ? day(end) - day(start) : 0;
  const left = rows.reduce((s, r) => s + Math.max(0, r.amount - r.paidAmount), 0);
  const elapsed = span > 0 && start ? Math.max(0, Math.min(day(date) - day(start), span)) : 0;
  const unused = span - elapsed;
  // Пересчитывается только наценка подписанного договора. Внесённое не возвращаем.
  const markup = Math.max(0, Math.min(deal.markup, deal.total - deal.scooterPrice));
  const reduction = span > 0 && start && date >= start && unused > 0
    ? Math.min(left, markup - Math.round(markup * elapsed / span)) : 0;
  return { start, end, date, span, elapsed, unused, markup, reduction, left,
    paid: deal.total - left, originalTotal: deal.total,
    finalTotal: deal.total - reduction, payable: left - reduction };
}

export type Settlement = ReturnType<typeof payoffQuote> & {
  agreement?: {
    reason: string;
    approval?: { requestId?: number; directorId?: number; name: string };
  };
  changes: { id: number; original: number; amount: number }[];
};

/** Снимаем скидку с конца графика без фиктивной оплаты и без изменений прошлых взносов. */
export function settlementChanges(rows: Row[], reduction: number): Settlement["changes"] {
  const changes: Settlement["changes"] = [];
  let rest = reduction;
  for (const r of [...rows].sort((a, b) => b.dueDate.localeCompare(a.dueDate) || b.id - a.id)) {
    if (!rest) break;
    const cut = Math.min(rest, Math.max(0, r.amount - r.paidAmount));
    if (cut > 0) changes.push({ id: r.id, original: r.amount, amount: r.amount - cut });
    rest -= cut;
  }
  if (rest) throw new Error("Снижение больше неоплаченного остатка");
  return changes;
}

// Сумма к приёму — новый платёж. Внесённое ранее уже вычтено из остатка.
export function agreedSettlement(quote: ReturnType<typeof payoffQuote>, rows: Row[],
  amount: number, expectedReduction: number, reason: string): Settlement | null {
  const reduction = quote.left - amount;
  if (!Number.isSafeInteger(amount) || amount <= 0 || reduction <= 0 ||
      expectedReduction !== reduction || !reason.trim() || reason.trim().length > 240) return null;
  return {
    ...quote,
    payable: amount,
    finalTotal: quote.paid + amount,
    reduction,
    changes: settlementChanges(rows, reduction),
    agreement: { reason: reason.trim() },
  };
}
