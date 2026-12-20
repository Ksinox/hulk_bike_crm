import type { DebtSummary } from "@/lib/api/debt";
import { overdueLines, pendingRentLines } from "./debtLines";

const rub = (n: number) => n.toLocaleString("ru-RU") + " ₽";

function Lines({rows}: {rows: ReturnType<typeof overdueLines>}) {
  return <div className="space-y-2.5 text-[13px] leading-snug tabular-nums text-ink">
    {rows.map(row => (
      <div key={row.key} className="flex items-baseline justify-between gap-2" data-debt-line>
        <span className="min-w-0 text-ink-2">{row.label}</span>
        <span className="shrink-0 whitespace-nowrap font-semibold">{rub(row.amount)}</span>
      </div>
    ))}
  </div>;
}

export function PendingRentDetail({data}: {data: DebtSummary}) {
  const rows = pendingRentLines(data);
  return rows.length ? <Lines rows={rows}/> : null;
}

export function FineDetail({ bill, days = bill?.days ?? 0, equipment = 0, layout = "panel" }: {
  bill?: DebtSummary["fineDetail"];
  days?: number;
  equipment?: number;
  layout?: "panel" | "finance" | "hint";
}) {
  if (!bill) return null;
  const rows = overdueLines(bill, days);
  if (!rows.length) return null;
  const sum = rows.reduce((s, row) => s + row.amount, 0);
  if (layout === "hint") {
    const rent = rows.find(row=>row.key === "rent")?.amount ?? 0;
    return <div data-debt-hint className="space-y-1 tabular-nums">
      {rent > 0 && <div>Аренда{equipment > 0 ? " с экипировкой" : ""} <b>{rub(rent)}</b></div>}
      {sum > rent && <div>Штрафы <b>{rub(sum-rent)}</b></div>}
    </div>;
  }
  return (
    <section data-fine-detail={layout} className={layout === "panel"
      ? "my-2 rounded-2xl border border-border bg-surface px-3 py-2 text-[13px] leading-snug tabular-nums text-ink"
      : undefined}>
      {layout === "panel" && <div className="flex items-center justify-between gap-2 pb-2 font-bold">
        <span>Долг по просрочке</span>
        <span className="whitespace-nowrap text-[16px] text-red-ink">{rub(sum)}</span>
      </div>}
      <Lines rows={rows}/>
    </section>
  );
}
