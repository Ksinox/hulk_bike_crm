import type { ApiRental } from "@/lib/api/types";
import type { SaleDeal } from "@/lib/api/sales";
import type { BuyoutDeal } from "@/lib/api/buyout";

type Sale = Pick<SaleDeal, "urgent" | "status" | "createdAt" | "soldAt" | "signedAt" | "profit" | "price" | "purchasePrice">;
type Buyout = Pick<BuyoutDeal, "status" | "signedAt" | "createdAt">;
export const DAY = 86_400_000;
export const MOSCOW = 3 * 3_600_000;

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
  const sold = soldStats(urgent, month, end);
  const signed = buyouts.filter(b => {
    if (b.status !== "active" && b.status !== "closed" && b.status !== "defaulted") return false;
    const t = Date.parse(b.signedAt ?? b.createdAt);
    return t >= month && t <= end;
  });
  return { week: boughtSince(week), month: boughtSince(month), sold: sold.count, profit: sold.profit, signed: signed.length };
}

type RentalEvent = Pick<ApiRental, "id" | "clientId" | "startAt" | "endActualAt" | "status" | "archivedBy" | "parentRentalId">;

// Сначала выбираем первую выдачу за всю историю клиента, затем применяем окно отчёта.
// Автоархив хранит старые договоры. Отменённые и удалённые вручную в расчёт не входят.
export function rentalEvents(live: RentalEvent[], archive: RentalEvent[]) {
  const first = new Map<number, number>();
  const started: number[] = [];
  const returned: number[] = [];
  const unique = new Map([...archive, ...live].map(r => [r.id, r]));
  const parents = new Set([...unique.values()].filter(r => !r.archivedBy && r.parentRentalId).map(r => r.parentRentalId));
  for (const r of unique.values()) {
    if (r.archivedBy) continue;
    const time = Date.parse(r.startAt);
    if (!r.parentRentalId && Number.isFinite(time)) {
      started.push(time);
      first.set(r.clientId, Math.min(time, first.get(r.clientId) ?? Infinity));
    }
    if (!parents.has(r.id) && r.status === "completed" && r.endActualAt) {
      returned.push(Date.parse(r.endActualAt));
    }
  }
  return { first: [...first.values()], started, returned };
}

type Receipt = { id: number; paidAt: string; amount: number; depositSpent?: number };

// Платёж может закрыть несколько строк, а строку могут закрывать частями.
// Начальный взнос и досрочное погашение учитываются по дате чека.
export function buyoutReceipts(receipts: Receipt[], from: number, to: number) {
  let total = 0, deposit = 0, count = 0;
  let complete = true;
  const seen = new Set<number>();
  for (const p of receipts) {
    const t = Date.parse(p.paidAt);
    if (!(t >= from && t <= to) || seen.has(p.id)) continue;
    seen.add(p.id);
    total += p.amount;
    if (p.depositSpent == null) complete = false;
    deposit += p.depositSpent ?? 0;
    count++;
  }
  return { total, count, deposit: complete ? deposit : null, money: complete ? total - deposit : null };
}

export function soldStats(sales: Sale[], from: number, to: number) {
  const sold = sales.filter(s => {
    const at = Date.parse(s.soldAt ?? s.signedAt ?? s.createdAt);
    return s.status === "signed" && at >= from && at <= to;
  });
  const sum = (pick: (s: Sale) => number) => sold.reduce((total, s) => total + pick(s), 0);
  return {
    count: sold.length, total: sum(s => s.price),
    profit: sold.some(s => s.profit == null && s.purchasePrice == null)
      ? null : sum(s => s.profit ?? s.price - s.purchasePrice!),
  };
}
