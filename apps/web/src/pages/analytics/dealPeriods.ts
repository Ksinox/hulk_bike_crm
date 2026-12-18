import type { ApiRental } from "@/lib/api/types";
import type { SaleDeal } from "@/lib/api/sales";
import type { BuyoutDeal } from "@/lib/api/buyout";

type Sale = Pick<SaleDeal, "urgent" | "status" | "createdAt" | "soldAt" | "signedAt" | "profit" | "price" | "purchasePrice">;
type Buyout = Pick<BuyoutDeal, "status" | "signedAt" | "createdAt">;
const DAY = 86_400_000;
const MOSCOW = 3 * 3_600_000;

export function reportWindows(now: Date) {
  const end = now.getTime();
  const day = Math.floor((end + MOSCOW) / DAY) * DAY - MOSCOW;
  const local = new Date(day + MOSCOW);
  return {
    end, day,
    seven: day - 6 * DAY,
    thirty: day - 29 * DAY,
    week: day - ((local.getUTCDay() + 6) % 7) * DAY,
    month: Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - MOSCOW,
  };
}

export function recentCounts(times: number[], now: Date) {
  const { day, seven, thirty, end } = reportWindows(now);
  return [day, seven, thirty].map(from => times.filter(t => t >= from && t <= end).length);
}

export function dealPeriods(sales: Sale[], buyouts: Buyout[], now: Date) {
  const { end, week, month } = reportWindows(now);
  const urgent = sales.filter(s => s.urgent && s.status !== "cancelled");
  const boughtSince = (from: number) => urgent.filter(s => {
    const t = Date.parse(s.createdAt);
    return t >= from && t <= end;
  }).length;
  // Закупка относится к дню создания СВ, прибыль — к дню его продажи.
  // purchasePrice уже включает вложения, повторно их не вычитаем.
  const sold = urgent.filter(s => {
    const t = Date.parse(s.soldAt ?? s.signedAt ?? s.createdAt);
    return s.status === "signed" && t >= month && t <= end;
  });
  const profit = sold.some(s => s.profit == null && s.purchasePrice == null) ? null :
    sold.reduce((sum, s) => sum + (s.profit ?? s.price - s.purchasePrice!), 0);
  const signed = buyouts.filter(b => {
    if (b.status !== "active" && b.status !== "closed" && b.status !== "defaulted") return false;
    const t = Date.parse(b.signedAt ?? b.createdAt);
    return t >= month && t <= end;
  });
  return { week: boughtSince(week), month: boughtSince(month), sold: sold.length, profit, signed: signed.length };
}

type RentalEvent = Pick<ApiRental, "id" | "clientId" | "startAt" | "endActualAt" | "status" | "archivedBy" | "parentRentalId">;

// Сначала выбираем первую выдачу за всю историю клиента, затем применяем окно отчёта.
// Автоархив хранит старые договоры. Отменённые и удалённые вручную в расчёт не входят.
export function rentalEvents(live: RentalEvent[], archive: RentalEvent[]) {
  const first = new Map<number, number>();
  const returned: number[] = [];
  const unique = new Map([...archive, ...live].map(r => [r.id, r]));
  const parents = new Set([...unique.values()].filter(r => !r.archivedBy && r.parentRentalId).map(r => r.parentRentalId));
  for (const r of unique.values()) {
    if (r.archivedBy) continue;
    const time = Date.parse(r.startAt);
    if (!r.parentRentalId && Number.isFinite(time)) {
      first.set(r.clientId, Math.min(time, first.get(r.clientId) ?? Infinity));
    }
    if (!parents.has(r.id) && r.status === "completed" && r.endActualAt) {
      returned.push(Date.parse(r.endActualAt));
    }
  }
  return { first: [...first.values()], returned };
}
