import type { FinanceCategory, FinanceEntry } from "@/lib/api/finance";
import { fmtMoney } from "./Finance";

export function BudgetLine({ category, entries, showName = false }: {
  category: FinanceCategory; entries: FinanceEntry[]; showName?: boolean;
}) {
  const limit = category.monthlyBudget;
  if (limit == null) return null;
  const months = new Map<string, number>();
  for (const e of entries) if (e.kind === "expense" && e.categoryId === category.id)
    months.set(e.periodKey, (months.get(e.periodKey) ?? 0) + e.amount);
  if (!months.size) months.set("", 0);
  return <div className="space-y-2 pb-1 text-[13px]">
    {showName && <b className="text-sm">{category.name}</b>}
    {Array.from(months).sort(([a],[b]) => b.localeCompare(a)).map(([key, spent]) => {
      const over = spent - limit;
      return <div key={key} className="space-y-1">
        <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 tabular-nums">
          <span className="text-muted">{key && "С " + key.split("-").reverse().join(".") + " · "}{fmtMoney(spent)} из {fmtMoney(limit)}</span>
          <strong className={over > 0 ? "text-red-600" : "text-green-ink"}>
            {over > 0 ? "Перерасход " + fmtMoney(over) : over === 0 ? "Бюджет израсходован" : "Осталось " + fmtMoney(-over)}
          </strong>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-surface-soft" aria-hidden="true">
          <div className={over > 0 ? "h-full bg-red-500" : "h-full bg-green"} style={{width: (limit ? Math.min(100, 100 * spent / limit) : spent ? 100 : 0) + "%"}} />
        </div>
      </div>;
    })}
  </div>;
}
