/** Все границы — календарные сутки по Москве. Дата возобновления
 * уже относится к прокату. У оплаченного паркинга нет отрицательного долга. */
export const MAX_DAYS = 7;
export const RATE = 250;
export const DAY = 86_400_000;
export const plus = (date: string, n: number) =>
  new Date(Date.parse(date) + n * DAY).toISOString().slice(0, 10);
export const distance = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY;
export const day = (date: Date) => new Date(date.getTime() + 3 * 3600000).toISOString().slice(0, 10);
export const ru = (iso: string) => iso.split("-").reverse().join(".");
export const rub = (n: number) => n.toLocaleString("ru-RU") + " ₽";

// Со старым сроком сверяем только начало. Согласованный период сам сдвигает
// возврат на все дни паркинга, включая последний. Пауза без даты окончания
// по-прежнему оформляется до истечения срока аренды.
export function withinReturnDate(start: string, end: string | undefined, planned: string, today: string) {
  return start <= planned && (end !== undefined || today <= planned);
}

type Terms = {
  startDate: string; ratePerDay: number; freeFirstDay: boolean;
  paidAmount: number; waiver: "balance" | "full" | null;
};

export function price(s: Terms, days: number) {
  const nominal = Math.max(0, days - Number(s.freeFirstDay)) * s.ratePerDay;
  const amount = s.waiver === "full" ? 0 : s.waiver ? Math.min(nominal, s.paidAmount) : nominal;
  const paidAmount = Math.min(amount, s.paidAmount);
  return { nominal, amount, paidAmount, refund: s.paidAmount - paidAmount, due: amount - paidAmount };
}

export function running(start: string, today: string) {
  const elapsed = distance(start, today) + 1;
  const days = Math.min(MAX_DAYS, Math.max(0, elapsed));
  return { days, endDate: plus(start, Math.max(0, days - 1)), ended: elapsed > MAX_DAYS };
}

export function finish(s: Terms & { days: number; prepaid: boolean }, resumeDate: string) {
  const days = distance(s.startDate, resumeDate);
  if (days < 0 || days > (s.prepaid ? s.days : MAX_DAYS)) return null;
  return { days, endDate: plus(s.startDate, Math.max(0, days - 1)), delta: days - s.days, ...price(s, days) };
}
