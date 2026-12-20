import {DisclosureSummary} from "@/components/ui/DisclosureSummary";
import { dealProfit, useSaleDeals } from "@/lib/api/sales";
import { Sensitive, useSaleAccess } from "../sales/SalesAccess";
import { fmt } from "../sales/salesUtils";

// Договоры купли-продажи не создают платежей аренды. Показываем отдельный итог.
export function SalesInPeriod({start,end,method,compact=false,onDetails}:{
  start:Date; end:Date; method:string; compact?:boolean; onDetails?:()=>void
}) {
  const {data}=useSaleDeals();
  const canProfit=useSaleAccess();
  const sold=data?.items.filter(d=>d.status==="signed" && d.soldAt && new Date(d.soldAt)>=start && new Date(d.soldAt)<end)??[];
  const items=sold.map(d=>({...d,amount:method==="cash"?d.payCash:method==="cashless"?d.payTransfer:d.price-(d.depositSpent??0)})).filter(d=>d.amount);
  if (!items.length) return null;
  const total=items.reduce((s,d)=>s+(d.amount??0),0);
  const profit=items.reduce((s,d)=>s+dealProfit(d),0);
  if(compact && onDetails) return <button type="button" onClick={onDetails}
    className="mb-1.5 flex min-h-9 w-full shrink-0 flex-wrap items-center justify-between gap-1 rounded-lg bg-blue-50 px-2 text-[13px] text-blue-700 hover:bg-blue-100">
    <span>Отдельно · продажи техники ({items.length})</span><strong>{fmt(total)} ₽</strong>
  </button>;
  if(compact) return <div className="mt-2 flex flex-wrap items-baseline justify-between gap-1 text-[13px]">
    <span>Отдельно · продажи техники ({items.length})</span><strong>{fmt(total)} ₽</strong>
  </div>;
  return <details className="mb-3 rounded-2xl bg-surface px-4 py-1 text-sm text-ink shadow-card-sm">
    <DisclosureSummary className="cursor-pointer py-3 font-semibold">Продажи техники · {items.length} шт. · {fmt(total)} ₽</DisclosureSummary>
    <p className="pb-2 text-[13px] text-muted">Отдельно от платежей аренды за выбранный период.</p>
    {canProfit&&method==="all"&&<div className="mb-2">Прибыль до вознаграждений <Sensitive>{fmt(profit)} ₽</Sensitive></div>}
    {items.map(d=><div key={d.id} className="flex items-center justify-between gap-3 border-t border-border py-3">
      <span className="min-w-0 break-words">№{d.id} · {d.scooterName}{d.urgent?" · Срочный выкуп":""}</span>
      <b className="shrink-0 tabular-nums">{fmt(d.amount!)} ₽</b>
    </div>)}
  </details>;
}
