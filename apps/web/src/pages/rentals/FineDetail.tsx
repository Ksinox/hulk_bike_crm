import type { DebtSummary } from "@/lib/api/debt";

const rub = (n: number) => n.toLocaleString("ru-RU") + " ₽";
const date = (iso: string) => iso.slice(5).split("-").reverse().join(".");
const span = (start: string, end: string) =>
  start === end ? date(end) : date(start) + " – " + date(end);
const plus = (iso: string, n: number) =>
  new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);

export function FineDetail({ bill, days = bill?.days ?? 0, equipment = 0, layout = "panel" }: {
  bill?: DebtSummary["fineDetail"];
  days?: number;
  equipment?: number;
  layout?: "panel" | "finance" | "hint";
}) {
  if (!bill) return null;
  const { daily, perDay, carried, history, end } = bill;
  const charge = days * perDay;
  const current = Math.max(0, charge - (bill.charge - bill.current));
  const paid = Math.min(days * daily, bill.dayCredit ?? 0);
  const rent = days * daily - paid;
  const fine = current + carried;
  const sum = rent + fine;
  if (!sum) return null;
  const period = span(plus(end, 1), plus(end, days));
  const rate = equipment > 0 && equipment <= daily
    ? rub(daily - equipment) + " + " + rub(equipment) + " за экипировку"
    : rub(daily);
  if (layout === "hint") return <div data-debt-hint className="space-y-1 tabular-nums">
    {rent > 0 && <div>Аренда{equipment > 0 ? " с экипировкой" : ""} <b>{rub(rent)}</b></div>}
    {fine > 0 && <div>Штрафы <b>{rub(fine)}</b></div>}
    {current > 0 && carried > 0 && <div className="text-xs text-muted">
      За текущие дни {rub(current)} · за прошлые {rub(carried)}
    </div>}
  </div>;
  const row = (label: string, hint: string, amount: number) => (
    <div className="flex items-start justify-between gap-2 py-1.5">
      <div className="min-w-0">
        <div className="font-medium">{label}</div>
        <div className="text-[12px] text-muted">{hint}</div>
      </div>
      <span className="shrink-0 font-semibold">{rub(amount)}</span>
    </div>
  );
  return (
    <section data-fine-detail={layout} className={layout === "panel"
      ? "my-2 rounded-2xl border border-border bg-surface px-3 py-2 text-[13px] leading-snug tabular-nums text-ink"
      : "text-[13px] leading-snug tabular-nums text-ink"}>
      {layout === "panel" && <div className="flex items-center justify-between gap-2 pb-1 font-bold">
        <span>Долг по просрочке</span>
        <span className="whitespace-nowrap text-[16px] text-red-ink">{rub(sum)}</span>
      </div>}
      {days > 0 && row("Аренда · " + period,
        days + " дн. × " + (equipment > 0 ? "(" + rate + ")" : rate) +
          (paid ? " − " + rub(paid) + " зачтено" : ""), rent)}
      {charge + carried > 0 && <div className="border-t border-border pt-2">
        <div className="flex items-center justify-between gap-2 font-semibold">
          <span>Штрафы · 50% за день</span><span>{rub(fine)}</span>
        </div>
        <div className="ml-1 mt-1 border-l-2 border-border pl-3 text-xs text-ink-2">
          {days > 0 && row(period + (current ? "" : " · погашено"),
            days + " × " + rub(perDay) + (charge > current ? " − " + rub(charge - current) + " погашено" : ""), current)}
          {history.map(p => <div key={p.id}>
            {row(p.from && p.to ? span(p.from,p.to) + " · аренда оплачена" : "Перенос от " + date(p.recorded),
              (p.days && p.perDay ? p.days + " × " + rub(p.perDay) : rub(p.charge)) +
              (p.charge > p.balance ? " − " + rub(p.charge-p.balance) + " погашено" : ""), p.balance)}
          </div>)}
        </div>
      </div>}
    </section>
  );
}
