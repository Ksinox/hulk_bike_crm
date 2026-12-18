import type { SaleDeal } from "@/lib/api/sales";

export const money = (n: number) => n.toLocaleString("ru-RU") + " ₽";
export const signedMoney = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + money(Math.abs(n));
export const numberOf = (id: number) => "№" + String(id).padStart(4, "0");
export const investment = (deal: Pick<SaleDeal, "investments">) => deal.investments?.reduce((s, v) => s + v.amount, 0) ?? 0;
export const costOf = (deal: Pick<SaleDeal, "investments" | "urgentCost">) => (deal.urgentCost ?? 0) + investment(deal);

export function urgentGroups(deals: SaleDeal[]) {
  const all = deals.filter(d => d.urgent);
  const stock = all.filter(d => d.status === "draft" || d.status === "contract");
  const sold = all.filter(d => d.status === "signed");
  const cancelled = all.filter(d => d.status === "cancelled");
  const purchase = stock.reduce((s,d) => s + (d.urgentCost ?? 0), 0);
  const repairs = stock.reduce((s,d) => s + investment(d), 0);
  const revenue = sold.reduce((s,d) => s + d.price, 0);
  const soldCost = sold.reduce((s,d) => s + costOf(d), 0);
  return {stock, sold, cancelled, purchase, repairs, revenue, soldCost, profit: revenue - soldCost};
}

export function matchesDeal(d: SaleDeal, query: string) {
  const q = query.trim().toLowerCase().replace(/^[№#]\s*/, "");
  if (!q) return true;
  return [numberOf(d.id), d.modelName, d.vin, d.managerName, d.clientName, d.clientPhone]
    .some(field => field?.toLowerCase().includes(q));
}
