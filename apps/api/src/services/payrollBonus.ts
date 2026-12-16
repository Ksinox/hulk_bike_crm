import { createHash } from "node:crypto";
import type { financePayroll, saleDeals } from "../db/schema.js";

type Sale = Pick<typeof saleDeals.$inferSelect, "id" | "managerId" | "price" | "purchasePrice" |
  "managerCommission" | "managerCommissionPct" | "motivationSnapshot" | "scooterName" | "modelName" | "soldAt" | "status">;
type Payroll = Pick<typeof financePayroll.$inferSelect, "id" | "periodKey" | "saleManagerId" | "personName" |
  "salary" | "salesBonus" | "updatedAt" | "bonusApproval">;

export type BonusLine = {
  id: number; at: string; name: string; price: number; base: "revenue" | "profit";
  basis: number; pct: number; amount: number;
};
export type BonusApproval = {
  managerId: number; managerName: string; at: string; by: number; deals: BonusLine[];
};

export const sumBonus = (deals: BonusLine[]) => deals.reduce((n, d) => n + d.amount, 0);

// Берём ставку и сумму из подписанной продажи. Ставка уже учитывает ступени
// календарного месяца, даже если зарплатный период пересекает два месяца.
export function bonusLines(sales: Sale[], from: string, to: string, managerId: number): BonusLine[] {
  return sales.flatMap(d => {
    if (d.status !== "signed" || !d.soldAt || d.managerId !== managerId) return [];
    const at = d.soldAt.toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" });
    if (at < from || at > to) return [];
    const base = d.motivationSnapshot?.base ?? "profit";
    const basis = base === "revenue" ? d.price : Math.max(0, d.price - (d.purchasePrice ?? 0));
    return [{
      id: d.id, at, name: d.scooterName?.trim() || d.modelName?.trim() || "Скутер",
      price: d.price, base, basis, pct: d.managerCommissionPct ?? 0, amount: d.managerCommission ?? 0,
    }];
  }).sort((a,b) => a.at.localeCompare(b.at) || a.id-b.id);
}

export function bonusReview(row: Payroll, deals: BonusLine[]) {
  // jsonb не гарантирует порядок ключей.
  const signature = (list: BonusLine[]) => JSON.stringify(list.map(d =>
    [d.id,d.at,d.name,d.price,d.base,d.basis,d.pct,d.amount]));
  const approved = row.bonusApproval;
  const changed = !!approved && signature(approved.deals) !== signature(deals);
  const version = createHash("sha256").update(JSON.stringify([
    row.id, row.periodKey, row.saleManagerId, row.personName, row.salary, row.salesBonus,
    row.updatedAt, approved?.at, signature(deals),
  ])).digest("hex");
  return { version, approved, changed };
}

export function conflictIn(deals: BonusLine[], other: BonusApproval[]) {
  const claimed = new Set(other.flatMap(a => a.deals.map(d => d.id)));
  return deals.find(d => claimed.has(d.id))?.id;
}
