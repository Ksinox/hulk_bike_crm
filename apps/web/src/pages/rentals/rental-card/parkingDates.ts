import { PARKING_MAX_DAYS, type ParkingSession } from "@/lib/api/parking";

export type ParkingSelection = {
  startIso: string;
  days: number;
  onEditDates: () => void;
  onCreated: (sessionId: number) => void;
};

const DAY = 86_400_000;
export const plus = (iso: string, n: number) => new Date(Date.parse(iso) + n * DAY).toISOString().slice(0, 10);
export const distance = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
export const todayMsk = () => new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
export const money = (value: number) => value.toLocaleString("ru-RU") + " ₽";
export const dayCount = (n: number) => n + (n === 1 ? " день" : n >= 2 && n <= 4 ? " дня" : " дней");
export const planDate = (ru: string) => ru.slice(0, 10).split(".").reverse().join("-");
export const ru = (iso: string) => iso.split("-").reverse().join(".");
const longDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" });
const weekday = new Intl.DateTimeFormat("ru-RU", { weekday: "short", timeZone: "UTC" });
export const dayLabel = (iso: string) => longDate.format(Date.parse(iso));
export const dayOfWeek = (iso: string) => weekday.format(Date.parse(iso));
export function rangeLabel(from: string, to: string) {
  if (from === to) return dayLabel(from);
  if (from.slice(0, 4) !== to.slice(0, 4)) return ru(from) + " – " + ru(to);
  if (from.slice(0, 7) === to.slice(0, 7)) return Number(from.slice(-2)) + "–" + dayLabel(to);
  return dayLabel(from) + " – " + dayLabel(to);
}

// Нельзя перескочить через занятый день, даже если обе границы свободны.
export function latestEnd(start: string, occupied: { startIso: string }[]) {
  const limit = plus(start, PARKING_MAX_DAYS - 1);
  return occupied.reduce((last, s) =>
    s.startIso > start && s.startIso <= last ? plus(s.startIso, -1) : last,
  limit);
}

/** Возможные вторые нажатия. Первый день тоже можно выбрать последним. */
export function parkingEnds(start: string, occupied: { startIso: string; endIso: string }[], planned: string) {
  if (start > planned || occupied.some(s => s.startIso <= start && start <= s.endIso)) return [];
  const last = latestEnd(start, occupied);
  return Array.from({ length: distance(start, last) + 1 }, (_, index) => plus(start, index));
}

// Первый день поездок уже относится к аренде. Как и на сервере,
// после прощения остатка стоимость не превышает внесённую сумму.
export function resumeQuote(s: Pick<ParkingSession, "startDate" | "freeFirstDay" | "ratePerDay" | "waiver" | "paidAmount">, resume: string) {
  const days = distance(s.startDate, resume);
  const nominal = Math.max(0, days - Number(s.freeFirstDay)) * s.ratePerDay;
  const amount = s.waiver === "full" ? 0 : s.waiver ? Math.min(s.paidAmount, nominal) : nominal;
  return { days, amount };
}

// Сдача в последний день стоянки отличается от выезда в этот день.
export function lastParkingDay(s: Pick<ParkingSession, "startDate" | "endDate" | "prepaid">, returned: string) {
  const end = s.prepaid ? s.endDate : plus(s.startDate, PARKING_MAX_DAYS - 1);
  return returned < s.startDate ? null : returned < end ? returned : end;
}

export function parkingConflict(sessions: Pick<ParkingSession, "days" | "startDate" | "endDate" | "status">[], date: string) {
  const latest = sessions.reduce((last, s) =>
    s.status === "ended" && s.days > 0 && s.endDate > last ? s.endDate : last, "");
  if (latest > date) return "Возврат возможен с " + ru(latest) + ". Проверьте дату сдачи с учётом завершённого паркинга.";
  const active = sessions.filter(s => s.status === "active");
  if (!active.length) return null;
  return active.every(s => s.startDate > date) ? "Отмените запланированный паркинг" : "Завершите или отмените паркинг";
}
