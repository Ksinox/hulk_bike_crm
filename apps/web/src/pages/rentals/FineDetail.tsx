import type { DebtSummary } from "@/lib/api/debt";

const rub = (n: number) => n.toLocaleString("ru-RU") + " ₽";
const date = (iso: string) => iso.slice(5).split("-").reverse().join(".");
const span = (start: string, end: string) =>
  start === end ? date(end) : date(start) + " – " + date(end);
const plus = (iso: string, n: number) =>
  new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);

export function FineDetail({ bill, days = bill?.days ?? 0, equipment = 0 }: {
  bill?: DebtSummary["fineDetail"];
  days?: number;
  equipment?: number;
}) {
  if (!bill) return null;
  const { daily, perDay, carried, history, end } = bill;
  const charge = days * perDay;
  const current = Math.max(0, charge - (bill.charge - bill.current));
  const paid = Math.min(days*daily,bill.dayCredit ?? 0);
  const sum = days * daily - paid + current + carried;
  if (!sum) return null;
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
    <section data-fine-detail className="my-2 rounded-2xl border border-border bg-surface px-3 py-2 text-[13px] leading-snug tabular-nums text-ink">
      <div className="flex items-center justify-between gap-2 pb-1 font-bold">
        <span>Долг по просрочке</span>
        <span className="whitespace-nowrap text-[16px] text-red-ink">{rub(sum)}</span>
      </div>
      {days > 0 && <>
        <div className="text-[12px] text-muted">
          {span(plus(end, 1), plus(end, days))} · {days} дн.
          {equipment > 0 && equipment <= daily && <> · {rub(daily - equipment)} + {rub(equipment)} за экипировку в сутки</>}
        </div>
        {row("Аренда", days + " × " + rub(daily) + (paid ? " − " + rub(paid) + " внесено" : ""), days * daily - paid)}
        {row("Штраф за эти дни · 50%", days + " × " + rub(perDay) +
          (charge > current ? " − " + rub(charge - current) + " погашено" : ""), current)}
      </>}
      {carried > 0 && <div className="border-t border-border pt-2">
        <div className="font-semibold">Штраф за прошлые дни</div>
        <div className="text-[12px] text-muted">Аренда за эти дни уже оплачена</div>
        {history.map(p => <div key={p.id}>
          {p.paidOn && p.payment && <div className="mt-2 flex justify-between gap-2 rounded-lg bg-surface-soft px-2 py-1.5 text-xs">
            <span>{date(p.paidOn)} · Внесено за аренду</span>
            <b className="shrink-0">{rub(p.payment)}</b>
          </div>}
          {row(p.from && p.to ? "Штраф за " + span(p.from,p.to) : "Перенос от " + date(p.recorded),
            (p.days && p.perDay ? p.days + " × " + rub(p.perDay) : rub(p.charge)) +
            (p.charge > p.balance ? " − " + rub(p.charge-p.balance) + " погашено" : ""),
            p.balance)}
        </div>)}
      </div>}
    </section>
  );
}
