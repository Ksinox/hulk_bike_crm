import {SettingToggle} from "../settings/SettingToggle";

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
  return <div className="text-ink">

    <p className="pb-2 text-[13px] text-muted">Включённые показатели видны без ключа всем администраторам в продажах. Закуп срочного выкупа указывает сам менеджер.</p>
    {isError && <button type="button" className="min-h-11 text-blue" onClick={()=>refetch()}>Повторить загрузку</button>}
    {data && <VisibilityRows data={data} pending={change.isPending} update={v=>change.mutate(v)}/>}
    {change.isError && <p role="alert" className="py-2 text-sm text-red-600">Не удалось изменить доступ</p>}
  </div>;
}

export function VisibilityRows({data,pending,update}: {
  data:SalesVisibility; pending:boolean; update:(next:SalesVisibility)=>void;
}) {
  return <>
    {rows.map(([k,label])=><SettingToggle key={k} label={label} checked={data[k]} pending={pending}
      change={()=>update({...data,[k]:!data[k]})} help={{
        showCost:"Администратор увидит закупочную цену, стоимость с учётом вложений и точку безубыточности в аренде с выкупом.",
        showProfit:"Администратор увидит, сколько заработали на продаже в рублях и в процентах.",
        showCommission:"Администратор увидит процент менеджера и его премию за сделку."
      }[k]}/>)}
  </>;
}
