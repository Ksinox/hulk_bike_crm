import {FinanceHistoryButton} from "../rentals/RentalFinanceHistory";
import { useClientStats } from "@/lib/useClientStats";

const rub = (value: number) => value.toLocaleString("ru-RU") + " ₽";
const date = new Intl.DateTimeFormat("ru-RU", {timeZone:"Europe/Moscow"});

export function ClientTurnoverDetails({clientId}: {clientId: number}) {
  const stats=useClientStats(clientId);
  if (stats.failed) return <p role="alert" className="mt-2 text-sm text-red-ink">Не удалось загрузить историю оплат</p>;
  if (!stats.ready) return <p role="status" className="text-muted">Загружаем оплаты…</p>;
  if (!stats.periods.length) return <FinanceHistoryButton clientId={clientId}/>;
  return <div data-turnover="">
    <div className="cp-totals">
      <div><span>Оборот по арендам</span><strong>{rub(stats.totalPaid)}</strong></div>
      <div><span>Дней в аренде</span><strong>{stats.totalDays}</strong></div>
    </div>
    <FinanceHistoryButton clientId={clientId}/>
    <div className="divide-y divide-border border-b border-border tabular-nums">
      {stats.periods.map(p=><div key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 py-2.5">
        <div>
          <strong>№{String(p.id).padStart(4,"0")}</strong>
          <span className="ml-2 text-muted">от {date.format(new Date(p.start))} · {p.days} дн.</span>
        </div>
        <div className="ml-auto text-right">
          <strong>{rub(p.paid)}</strong>
          {p.fromSecurity>0 && <div className="text-xs text-muted">В том числе из залога {rub(p.fromSecurity)}</div>}
          {p.refunded>0 && <div className="text-xs text-muted">Вычтены возвраты {rub(p.refunded)}</div>}
          {p.fromDeposit>0 && <div className="text-xs text-muted">С депозита {rub(p.fromDeposit)}</div>}
        </div>
      </div>)}
    </div>
    <p className="py-2 text-xs leading-relaxed text-muted">Оборот учитывает удержанный залог и выданные возвраты. Возвратный залог и повторная оплата с депозита исключены.</p>
  </div>;
}
