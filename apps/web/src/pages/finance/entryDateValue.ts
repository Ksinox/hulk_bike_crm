import { parseDate, today } from "@internationalized/date";

export const businessToday = () => today("Europe/Moscow").toString();
export const displayDate = (iso: string) => iso.split("-").reverse().join(".");

// Короткая запись означает число просматриваемого месяца.
// Не допускаем календарного переноса, например 31 апреля на 1 мая.
export function readEntryDate(input: string, month: string) {
  const raw = input.trim();
  const day = /^\d{1,2}$/.test(raw);
  const ru = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(raw);
  const iso = day ? month.slice(0,7) + "-" + raw.padStart(2,"0")
    : ru ? [ru[3],ru[2]!.padStart(2,"0"),ru[1]!.padStart(2,"0")].join("-")
    : /^\d{8}$/.test(raw) ? [raw.slice(4),raw.slice(2,4),raw.slice(0,2)].join("-") : raw;
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(iso)) return "";
  try {
    return parseDate(iso).toString() === iso ? iso : "";
  } catch {
    return "";
  }
}
