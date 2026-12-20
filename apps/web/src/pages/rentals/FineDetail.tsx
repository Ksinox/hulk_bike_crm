import type { DebtSummary } from "@/lib/api/debt";
import { overdueLines, pendingRentLines, type DebtLine } from "./debtLines";

const rub = (n: number) => n.toLocaleString("ru-RU") + " ₽";

function Line({row, equipment = 0}: {row: DebtLine; equipment?: number}) {
  const basis = row.basis;
  const gear = row.key === "rent" && basis && equipment > 0 && basis.rate > equipment;
  return (
    <div className="flex items-baseline justify-between gap-2 text-[13px] leading-snug tabular-nums" data-debt-line>
      <div className="min-w-0">
        <div className="font-medium text-ink-2">{row.label}</div>
        {basis && <div className="mt-0.5 text-xs leading-4 text-muted" data-debt-formula>
          {basis.days} дн. × {rub(basis.rate)}
          {basis.deduction > 0 && <span className="whitespace-nowrap"> − {rub(basis.deduction)}</span>}
          {row.key !== "rent" && <span className="whitespace-nowrap"> · 50 %</span>}
          {gear && <div>{rub(basis.rate - equipment)} + {rub(equipment)} за экипировку в сутки</div>}
        </div>}
      </div>
      <span className="shrink-0 whitespace-nowrap font-bold text-ink">{rub(row.amount)}</span>
    </div>
  );
}

export function PendingRentDetail({data}: {data: DebtSummary}) {
  return pendingRentLines(data).map(row => <Line key={row.key} row={row}/>);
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
  const rent = rows.find(row => row.key === "rent");
  const fines = rows.filter(row => row.key !== "rent");
  const fineTotal = fines.reduce((sum, row) => sum + row.amount, 0);
  return (
    <section data-fine-detail={layout} data-debt-hint={layout === "hint" || undefined}
      className={"space-y-2.5 text-[13px] leading-snug tabular-nums text-ink" +
        (layout === "panel" ? " my-2 rounded-2xl border border-border bg-surface px-3 py-2" : "")}>
      {rent && <Line row={rent} equipment={equipment}/>}
      {fines.length > 0 && <div className={rent ? "border-t border-border pt-2" : undefined}>
        {fines.length === 1 ? <Line row={fines[0]!}/> : <>
          <div className="space-y-2 border-l-2 border-border pl-2.5">
            {fines.map(row => <Line key={row.key} row={row}/>)}
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2 font-bold" data-fine-subtotal>
            <span>Всего штрафов</span><span className="whitespace-nowrap">{rub(fineTotal)}</span>
          </div>
        </>}
      </div>}
      {layout === "panel" && <div className="flex items-center justify-between gap-2 border-t border-border pt-2 font-bold">
        <span>Долг по просрочке</span>
        <span className="whitespace-nowrap text-[16px] text-red-ink">{rub(fineTotal + (rent?.amount ?? 0))}</span>
      </div>}
    </section>
  );
}
