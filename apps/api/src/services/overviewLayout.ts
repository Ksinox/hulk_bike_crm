import { z } from "zod";

export const overviewLayout = z.object({
  view: z.enum(["summary", "classic"]),
  income: z.boolean(),
  expense: z.boolean(),
  budgets: z.boolean(),
  journal: z.boolean(),
}).strict();

export function readOverviewLayout(raw: string | null | undefined, role: string) {
  const view = role === "admin" ? "classic" : "summary";
  if (raw) {
    try {
      const saved = JSON.parse(raw);
      // У старых вариантов меняется только вид итогов. Выбор блоков остаётся личным.
      const result = overviewLayout.safeParse({
        ...saved,
        view: overviewLayout.shape.view.safeParse(saved?.view).data ?? view,
      });
      if (result.success) return result.data;
    } catch { /* Повреждённая настройка не должна блокировать отчёт. */ }
  }
  return {view, income:true, expense:true, budgets:true, journal:true};
}
