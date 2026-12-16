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

export function rewards(config: Motivation, sales: {price:number;purchasePrice:number|null}[]) {
  return sales.map((d,i) => {
    const n = config.mode === "month" ? sales.length : i+1;
    const pct = config.tiers.filter(t => t.from <= n).at(-1)!.pct;
    const basis = config.base === "revenue" ? d.price : Math.max(0, d.price - (d.purchasePrice ?? 0));
    return { managerCommissionPct: pct, managerCommission: Math.round(basis*pct/100) };
  });
}
