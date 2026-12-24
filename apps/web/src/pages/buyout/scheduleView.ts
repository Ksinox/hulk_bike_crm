import type { BuyoutScheduleRow } from "@/lib/api/buyout";

// Меняем только порядок на экране. Распределение платежа всегда идёт по исходному графику.
export function scheduleView(rows: BuyoutScheduleRow[], nearest: boolean) {
  if (!nearest) return { plan: rows, past: [] };
  const plan = rows.filter(row => row.paidAmount < row.amount);
  const past = rows.filter(row => row.paidAmount >= row.amount).reverse();
  return { plan, past };
}
