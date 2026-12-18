import { useEffect, useState } from "react";
import type { ApiEquipmentItem } from "@/lib/api/equipment";
import type { ApiScooterModel } from "@/lib/api/scooter-models";
import type { ApiScooter } from "@/lib/api/types";
import type { Rental } from "@/lib/mock/rentals";
import { moscowDay, returnInfo } from "./clientSummary";

const dayMs = 86400000;
function daysLabel(n: number) {
  const end = n % 10;
  if (n % 100 >= 11 && n % 100 <= 14) return "дней";
  return end === 1 ? "день" : end >= 2 && end <= 4 ? "дня" : "дней";
}

export function rentalProgress(startAt: string, endAt: string, now: number) {
  const start = Date.parse(startAt);
  const end = Date.parse(endAt);
  const due = returnInfo(endAt, now);
  if (!due || !Number.isFinite(start) || end <= start) return null;
  const span = (end - start) / dayMs;
  const elapsed = Math.max(0, Math.min(1, (now - start) / (end - start)));
  const delta = (Date.parse(moscowDay(end)) - Date.parse(moscowDay(now))) / dayMs;
  const state = due.overdue ? "late" : delta < 2 ? "soon" : "active";
  // Число дней — по московскому календарю. Шкала и просрочка — по точному времени.
  const label = due.overdue ? "Возврат просрочен"
    : now < start ? "До выдачи"
    : delta === 0 ? "Возврат сегодня"
    : delta === 1 ? "Возврат завтра"
    : "Осталось " + delta + " " + daysLabel(delta);
  // Сегмент равен суткам. Для длинного договора или неполных суток — непрерывная шкала.
  const segments = Number.isInteger(span) && span <= 14 ? span : 1;
  return { due, state, elapsed, label, segments };
}

export function useClientRentalClock(active:boolean) {
  const [now,setNow] = useState(Date.now);
  useEffect(()=>{
    if (!active) return;
    setNow(Date.now());
    const timer=window.setInterval(()=>setNow(Date.now()),30000);
    return ()=>window.clearInterval(timer);
  },[active]);
  return now;
}

const key = (s: string) => s.trim().toLowerCase().replace(/ё/g,"е");
export function rentalModel(scooter: Pick<ApiScooter,"model"|"modelId"> | undefined, catalog: ApiScooterModel[]) {
  if (!scooter) return;
  if (scooter.modelId != null) return catalog.find(m=>m.id === scooter.modelId);
  const matches = catalog.filter(m=>key(m.name).split(/\s+/).includes(key(scooter.model)));
  return matches.length === 1 ? matches[0] : undefined;
}

export function rentalGear(rental: Pick<Rental,"equipment"|"equipmentJson">, catalog: ApiEquipmentItem[]) {
  const items: {name:string;itemId?:number|null}[] = rental.equipmentJson?.length
    ? rental.equipmentJson : rental.equipment.map(name=>({name}));
  return items.map(({name,itemId})=>{
    const matches = catalog.filter(c=>itemId != null ? itemId === c.id : key(c.name) === key(name));
    return { name, item: matches.length === 1 ? matches[0] : undefined };
  });
}
