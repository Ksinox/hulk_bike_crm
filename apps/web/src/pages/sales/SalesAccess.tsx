import {DisclosureSummary} from "@/components/ui/DisclosureSummary";
import { useEffect, type ComponentProps } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSensitiveRevealed } from "@/lib/sensitive";
import { useCan } from "@/lib/permissions";
import { useMe } from "@/lib/api/auth";
import { useSalesVisibility, useChangeSalesVisibility, type SalesVisibility } from "@/lib/api/sales";
import { Sensitive as Locked } from "@/components/Sensitive";

export type Metric = "showCost" | "showProfit" | "showCommission";
export function useAdminFlags() {
  const { data:me }=useMe();
  const flags=useSalesVisibility(me?.role==="admin");
  return me?.role==="admin" ? flags.data : undefined;
}
export function useSaleAccess(metric:Metric="showProfit") {
  const allowed=useCan("data.profit");
  const extra=useAdminFlags();
  return allowed || !!extra?.[metric];
}
// Производные показатели (маржа, динамика, цвет результата) закрываются вместе с суммой.
export function useSaleMasked(metric: Metric) {
  const revealed = useSensitiveRevealed();
  const flags = useAdminFlags();
  return !revealed && !flags?.[metric];
}
export function Sensitive({metric="showProfit",...props}:ComponentProps<typeof Locked> & {metric?:Metric}) {
  const flags=useAdminFlags();
  if (flags?.[metric]) return <span className={props.className}>{props.children}</span>;
  return <Locked {...props}/>;
}
export function useRefreshSalesAccess() {
  const flags=useAdminFlags();
  const qc=useQueryClient();
  useEffect(()=>{
    if (flags) void qc.invalidateQueries({queryKey:["sales"],predicate:q=>q.queryKey[1]!=="visibility"});
  },[flags,qc]);
}
const rows:[keyof SalesVisibility,string][]=[
  ["showCost","Закуп и себестоимость"],["showProfit","Прибыль и маржа"],["showCommission","Ставки и вознаграждения"]
];
export function SalesVisibilitySettings() {
  const {data,isError,refetch}=useSalesVisibility();
  const change=useChangeSalesVisibility();
  return <details className="rounded-2xl border border-border px-4 text-ink">
    <DisclosureSummary className="cursor-pointer py-4 text-sm font-bold">Продажи · доступ администратора</DisclosureSummary>
    <p className="pb-2 text-[13px] text-muted">Включённые показатели видны без ключа всем администраторам в продажах. Закуп срочного выкупа указывает сам менеджер.</p>
    {isError && <button type="button" className="min-h-11 text-blue" onClick={()=>refetch()}>Повторить загрузку</button>}
    {data && <VisibilityRows data={data} pending={change.isPending} update={v=>change.mutate(v)}/>}
    {change.isError && <p role="alert" className="py-2 text-sm text-red-600">Не удалось изменить доступ</p>}
  </details>;
}

export function VisibilityRows({data,pending,update}: {
  data:SalesVisibility; pending:boolean; update:(next:SalesVisibility)=>void;
}) {
  return <>
    {rows.map(([k,label])=><button type="button" key={k} role="switch" aria-checked={data[k]}
      className="flex min-h-12 w-full items-center justify-between gap-2 border-t border-border text-left text-sm"
      disabled={pending} onClick={()=>update({...data,[k]:!data[k]})}>{label}
      <span className={"flex h-6 w-11 shrink-0 rounded-full p-0.5 "+(data[k]?"justify-end bg-blue":"bg-muted-2")}><span className="size-5 rounded-full bg-white"/></span>
    </button>)}
  </>;
}
