import { z } from "zod";

export const program = z.object({
  base: z.enum(["profit", "revenue"]),
  mode: z.enum(["month", "progressive"]).default("month"),
  tiers: z.array(z.object({
    from: z.number().int().min(1).max(10000),
    pct: z.number().int().min(0).max(100),
  }).strict()).min(1).max(15).refine(rows => rows.every((r,i) =>
    i === 0 ? r.from === 1 : r.from > rows[i-1]!.from && r.pct > rows[i-1]!.pct)),
}).strict();
export type Motivation = z.infer<typeof program>;

export function saleMonth(date: Date) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(date).slice(0,7);
}

type CommissionSale = { price: number; purchasePrice: number | null; urgent: boolean };

// В срочном выкупе purchasePrice уже включает закупку, работы и детали.
// Сделка участвует в ступенях месяца, но база у неё всегда своя.
export function commissionBasis(sale: CommissionSale, configured: Motivation["base"] = "profit") {
  const base = sale.urgent ? "profit" : configured;
  const basis = base === "revenue" ? sale.price : Math.max(0, sale.price - (sale.purchasePrice ?? 0));
  return { base, basis };
}

export function rewards(config: Motivation, sales: CommissionSale[]) {
  return sales.map((d,i) => {
    const n = config.mode === "month" ? sales.length : i+1;
    const pct = config.tiers.filter(t => t.from <= n).at(-1)!.pct;
    const { basis } = commissionBasis(d, config.base);
    return { managerCommissionPct: pct, managerCommission: Math.round(basis*pct/100) };
  });
}
