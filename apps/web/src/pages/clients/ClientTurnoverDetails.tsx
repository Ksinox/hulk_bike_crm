import { ChevronDown } from "lucide-react";
import type { ClientStats } from "@/lib/useClientStats";

const rub = (value: number) => value.toLocaleString("ru-RU") + " ₽";
const date = new Intl.DateTimeFormat("ru-RU", {timeZone:"Europe/Moscow"});

export function ClientTurnoverDetails({stats}: {stats: ClientStats}) {
  if (stats.failed) return <p role="alert" className="mt-2 text-sm text-red-ink">Не удалось загрузить историю оплат</p>;
  if (!stats.ready || !stats.periods.length) return null;
  return <details className="group mt-1 text-[13px]" data-turnover="">
    <summary aria-label="Расчёт оборота и дней" title="Расчёт оборота и дней" className="flex min-h-11 cursor-pointer list-none items-center gap-1 font-semibold text-blue-600 focus-visible:outline-blue-600 [&::-webkit-details-marker]:hidden">
      <span>Расчёт<span> оборота и дней</span></span>
      <ChevronDown size={16} className="motion-safe:transition-transform group-open:rotate-180"/>
    </summary>
    <div className="divide-y divide-border border-y border-border tabular-nums">
      {stats.periods.map(p=><div key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 py-2.5">
        <div>
          <strong>№{String(p.id).padStart(4,"0")}</strong>
          <span className="ml-2 text-muted">от {date.format(new Date(p.start))} · {p.days} дн.</span>
        </div>
        <div className="ml-auto text-right">
          <strong>{rub(p.paid)}</strong>
          {p.fromDeposit>0 && <div className="text-xs text-muted">С депозита {rub(p.fromDeposit)}</div>}
        </div>
      </div>)}
    </div>
    <p className="py-2 text-xs leading-relaxed text-muted">В оборот входят поступления по арендам. Возвратный залог и зачёт депозита не учитываются.</p>
  </details>;
}
