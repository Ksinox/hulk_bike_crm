import type { ApiRental } from "@/lib/api/types";

const zone = "Europe/Moscow";
const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone:zone, year:"numeric", month:"2-digit", day:"2-digit" });
const time = new Intl.DateTimeFormat("ru-RU", { timeZone:zone, hour:"2-digit", minute:"2-digit" });
const date = new Intl.DateTimeFormat("ru-RU", { timeZone:zone, day:"numeric", month:"short" });
export const moscowDay = (v:number) => calendar.format(v);

export function returnInfo(iso:string, now:number) {
  const end=Date.parse(iso);
  if (!Number.isFinite(end)) return null;
  const day=moscowDay(end);
  const delta=(Date.parse(day)-Date.parse(moscowDay(now)))/86400000;
  const when=delta===0?"Сегодня":delta===1?"Завтра":date.format(end)+(day.slice(0,4)!==moscowDay(now).slice(0,4)?" "+day.slice(0,4):"");
  return { when, at:time.format(end), overdue:end<now };
}

// Дата фактической сдачи важнее даты создания и номера договора.
export function lastReturn(history: Pick<ApiRental,"status"|"endPlannedAt"|"endActualAt"|"id">[]) {
  let last:typeof history[number]|undefined;
  const end=(r:typeof history[number])=>Date.parse(r.endActualAt||r.endPlannedAt);
  for(const r of history) if(r.status==="completed"&&(!last||end(r)>end(last))) last=r;
  return last;
}
