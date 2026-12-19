import { useWalletRules, walletOperations, type WalletOperation } from "../rentals/DepositChoice";
import { SectionLoader } from "@/components/SectionLoader";
import { SalesVisibilitySettings } from "../sales/SalesAccess";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { api } from "@/lib/api";

type Rule = { id: string; label: string; group: string; required: boolean };
const queryKey = ["director-policy"];
const path = "/api/approvals/policy";

export function DirectorRules() {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<string>();
  const cache = useQueryClient();
  const { data = [], isError, isFetching, refetch } = useQuery({
    queryKey, queryFn: () => api.get<Rule[]>(path), enabled: open, retry: 1,
  });
  const change = useMutation({
    mutationFn: (rule: Rule) => api.put<Rule>(path + "/" + rule.id, { required: !rule.required }),
    onSuccess: saved => {
      cache.setQueryData<Rule[]>(queryKey, old => old?.map(r => r.id === saved.id ? saved : r));
      setConfirm(undefined);
    },
  });
  return <><SalesVisibilitySettings/><WalletSettings/><details className="group border-b border-border" onToggle={e => {
    setOpen(e.currentTarget.open);
    setConfirm(undefined);
  }}>
    <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold [&::-webkit-details-marker]:hidden">
      Ключ директора <ChevronDown size={18} className="group-open:rotate-180" />
    </summary>
    <p className="pb-2 text-[13px] text-muted">Включите ключ для действий, которые требуют вашего согласования. Изменения действуют сразу для всей команды.</p>
    {isFetching && !data.length && <SectionLoader compact label="Загружаем настройки…"/>}
    {isError && <button type="button" onClick={() => refetch()} className="min-h-11 text-blue">Загрузить ещё раз</button>}
    {Array.from(new Set(data.map(r => r.group))).map(group => <fieldset key={group} className="my-4 min-w-0">
      <legend className="mb-1 text-[13px] font-bold text-muted">{group}</legend>
      {data.filter(r => r.group === group).map(rule => <div key={rule.id} className="border-b border-border last:border-0">
        <RuleSwitch rule={rule} pending={change.isPending}
          onClick={() => { change.reset(); if (rule.required) setConfirm(confirm === rule.id ? undefined : rule.id); else change.mutate(rule); }}/>
        {confirm === rule.id && <div className="pb-2 text-[13px]">
          <p>Разрешить это действие без ключа всем сотрудникам с доступом?</p>
          <div className="flex items-center justify-between">
            <button type="button" className="min-h-11 font-semibold" onClick={() => setConfirm(undefined)}>Отмена</button>
            <button type="button" disabled={change.isPending} className="min-h-11 font-bold text-red-600" onClick={() => change.mutate(rule)}>Отключить ключ</button>
          </div>
        </div>}
        {change.isError && change.variables?.id === rule.id && <p role="alert" className="pb-2 text-sm text-red-600">Не удалось сохранить. Повторите попытку.</p>}
      </div>)}
    </fieldset>)}
  </details></>;
}

export function RuleSwitch({rule,pending,onClick}:{
  rule:Pick<Rule,"label"|"required">; pending:boolean; onClick:()=>void;
}) {
  return (
    <button type="button" role="switch" aria-checked={rule.required} disabled={pending}
      className="flex min-h-12 w-full items-center justify-between gap-4 py-2 text-left text-sm disabled:opacity-60"
      onClick={onClick}>
      {rule.label}
      <span className={"flex h-6 w-11 shrink-0 rounded-full p-0.5 " + (rule.required ? "justify-end bg-blue" : "bg-muted-2")}>
        <span className="size-5 rounded-full bg-white" />
      </span>
    </button>
  );
}

function WalletSettings(){
  const qc=useQueryClient();
  const {rules,ready,failed}=useWalletRules();
  const update=useMutation({
    mutationFn:(args:{operation:WalletOperation;enabled:boolean})=>api.put("/api/app-settings/client-wallet",args),
    onSuccess:()=>qc.invalidateQueries({queryKey:["app-settings"]}),
  });
  return <details className="group border-b border-border" data-wallet-settings="">
    <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold">
      Оплата с депозита клиента<ChevronDown size={18} className="group-open:rotate-180"/>
    </summary>
    <p className="mb-2 text-[13px] text-muted">Где менеджер может списывать деньги с баланса клиента. Залог за скутер хранится отдельно.</p>
    {failed?<p role="alert">Настройки недоступны</p>:!ready?<SectionLoader label="Загружаем настройки" compact/>:
      (Object.keys(walletOperations) as WalletOperation[]).map(operation=>{
        const enabled=rules[operation]!==false;
        return <button type="button" key={operation} role="switch" aria-checked={enabled} disabled={update.isPending}
          className="flex min-h-12 w-full items-center justify-between gap-4 border-t border-border text-left text-sm text-ink"
          onClick={()=>update.mutate({operation,enabled:!enabled})}>
          {walletOperations[operation]}
          <span className={"flex h-6 w-11 shrink-0 rounded-full p-0.5 "+(enabled?"bg-blue-600":"bg-muted-2")}>
            <span className={"size-5 rounded-full bg-white motion-safe:transition-transform "+(enabled?"translate-x-5":"")}/>
          </span>
        </button>
      })}
    {update.isError&&<p role="alert" className="text-sm text-red-ink">Не удалось сохранить. Повторите попытку.</p>}
  </details>;
}
