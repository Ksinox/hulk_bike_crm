import type { ApiActivityItem } from "@/lib/api/activity";
import type { DebtSummary } from "@/lib/api/debt";

type Balance = Pick<DebtSummary,"overdueBalance" | "manualBalance" | "pendingRent" | "pendingSwap" | "parkingBalance">;

// Просрочка уже включает перенесённые штрафы. Ущерб ведётся по актам.
export function rentalBalance(d?: Balance) {
  return d ? d.overdueBalance + d.manualBalance + (d.pendingRent ?? 0) + (d.pendingSwap ?? 0) + (d.parkingBalance ?? 0) : 0;
}

// Состояние штрафа на сегодня, а не новая проводка. Не относим к платежу
// чужой договор, совпавшую сумму или неоднозначный период.
export function withOpenFines(items: ApiActivityItem[], rentalId: number, bill?: DebtSummary["fineDetail"]) {
  if (!bill?.history.length) return items;
  return items.map(item => {
    if (item.entity !== "rental" || item.entityId !== rentalId) return item;
    const meta = item.meta as {paidPeriod?: {endBefore?:string; days?:number}} | null;
    const period = meta?.paidPeriod;
    if (!period?.endBefore || !period.days) return item;
    const start = Date.parse(period.endBefore);
    if (!Number.isFinite(start)) return item;
    const date = (n:number) => new Date(start + n * 86400000).toISOString().slice(0,10);
    const from = date(1), to = date(period.days);
    const matches = bill.history.filter(p => p.from === from && p.to === to);
    if (matches.length !== 1 || !matches[0]?.balance) return item;
    return {...item, meta:{...meta, paidPeriod:{...period, openFine: matches[0].balance}}};
  });
}
