/** Единый календарь и округление для договора, мастера и графика в БД. */
export type Frequency = "month" | "week";

export function periodDate(start: string, period: Frequency, index: number) {
  const d = new Date(start + "T00:00:00Z");
  if (!Number.isFinite(d.getTime())) return "";
  if (period === "week") d.setUTCDate(d.getUTCDate() + 7 * index);
  else {
    const day = d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth() + index + 1, 0);
    d.setUTCDate(Math.min(day, d.getUTCDate()));
  }
  return d.toISOString().slice(0, 10);
}

export function planAmounts(balance: number, months: number, period: Frequency) {
  if (!Number.isInteger(months) || months < 1 || months > 24 || balance <= 0) return [];
  const count = Math.min(balance, months * (period === "week" ? 4 : 1));
  const regular = Math.ceil(balance / count / 100) * 100;
  const last = balance - regular * (count - 1);
  // При длинном сроке округление до сотни может «съесть» последние взносы.
  // Тогда делим до рубля, разница между платежами не превышает рубля.
  return Array.from({length: count}, (_, i) => last > 0
    ? (i + 1 === count ? last : regular)
    : Math.floor(balance / count) + Number(i < balance % count));
}

export function installmentPlan(balance: number, months: number, period: Frequency, first: string) {
  return planAmounts(balance, months, period).map((amount, i) => ({
    seq: i + 1, amount, dueDate: periodDate(first, period, i),
  }));
}
