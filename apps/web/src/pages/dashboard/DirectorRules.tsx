import { useWalletRules, walletOperations, type WalletOperation } from "../rentals/DepositChoice";
import { SectionLoader } from "@/components/SectionLoader";
import { SettingToggle } from "../settings/SettingToggle";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api";

type Rule = { id: string; label: string; group: string; required: boolean };
const queryKey = ["director-policy"];
const path = "/api/approvals/policy";

export function DirectorRules() {
  const [search, setSearch] = useState("");
  const [confirm, setConfirm] = useState<string>();
  const cache = useQueryClient();
  const { data = [], isError, isFetching, refetch } = useQuery({
    queryKey, queryFn: () => api.get<Rule[]>(path), retry: 1,
  });
  const change = useMutation({
    mutationFn: (rule: Rule) => api.put<Rule>(path + "/" + rule.id, { required: !rule.required }),
    onSuccess: saved => {
      cache.setQueryData<Rule[]>(queryKey, old => old?.map(r => r.id === saved.id ? saved : r));
      setConfirm(undefined);
    },
  });
  const filtered=data.filter(rule=>(rule.group+" "+rule.label).toLowerCase().includes(search.trim().toLowerCase()));
  return <div>
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <input type="search" aria-label="Найти операцию" placeholder="Например, паркинг или ущерб" className="min-h-11 w-full min-w-0 rounded-xl bg-surface-soft px-4 text-[15px] sm:max-w-sm" value={search} onChange={e=>{setSearch(e.target.value);setConfirm(undefined)}}/>
      {!!data.length&&<span className="text-sm font-semibold text-muted">С ключом · {data.filter(r=>r.required).length} из {data.length}</span>}
    </div>
    {!!data.length&&!filtered.length&&<p role="status">Таких операций нет. Попробуйте другое название.</p>}
    {isFetching && !data.length && <SectionLoader compact label="Загружаем настройки…"/>}
    {isError && <button type="button" onClick={() => refetch()} className="min-h-11 text-blue">Загрузить ещё раз</button>}
    <div className="account-groups">{Array.from(new Set(filtered.map(r => r.group))).map(group => <fieldset key={group} className="min-w-0 rounded-2xl bg-surface-soft px-4 py-2">
      <legend className="float-left mb-1 w-full pt-1 text-[15px] font-bold text-blue-700">{group}</legend>
      {filtered.filter(r => r.group === group).map(rule => <div key={rule.id} className="border-b border-border last:border-0">
        <SettingToggle label={rule.label} checked={rule.required} pending={change.isPending}
          help={"Если включить, сотруднику с доступом понадобится подтверждение директора для операции «"+rule.label+"»"+(rule.id==="urgent_investment_remove"?". Добавлять расходы по-прежнему можно без ключа.":". Отключение не даёт сотруднику дополнительных прав.")}
          change={() => { change.reset(); if (rule.required) setConfirm(confirm === rule.id ? undefined : rule.id); else change.mutate(rule); }}/>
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
    </div>
  </div>;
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

function SurplusTerm({current}:{current:number}){
  const qc=useQueryClient();
  const presets=[3,7,14,30];
  const [custom,setCustom]=useState(!presets.includes(current));
  const [value,setValue]=useState(String(current));
  const days=Number(value);
  const valid=Number.isInteger(days)&&days>=1&&days<=3650;
  const update=useMutation({
    mutationFn:()=>api.put("/api/app-settings/surplus-days",{days}),
    onSuccess:()=>qc.invalidateQueries({queryKey:["app-settings"]}),
  });
  return <fieldset disabled={update.isPending} className="my-3 rounded-2xl bg-surface-2 p-3" data-surplus-term="">
    <legend className="sr-only">Срок хранения излишков</legend>
    <div className="flex items-center justify-between gap-2 text-sm font-bold">
      Срок хранения излишков <span className="text-blue-700">{current} дн.</span>
    </div>
    <div className="my-2 grid grid-cols-5 gap-1">
      {[...presets,0].map(n=><button type="button" key={n}
        aria-pressed={n===0?custom:!custom && days===n}
        className="min-h-11 rounded-xl border border-border bg-white text-xs font-semibold aria-pressed:border-blue-600 aria-pressed:bg-blue-50 aria-pressed:text-blue-700"
        onClick={()=>{setCustom(!n);if(n)setValue(String(n))}}>{n?n+" дн.":"Свой"}</button>)}
    </div>
    {custom&&<label className="flex items-center justify-between gap-2 text-sm">
      От 1 до 3 650 дней
      <input type="number" inputMode="numeric" min="1" max="3650" value={value}
        aria-invalid={!valid} className="min-h-11 w-24 rounded-xl border border-border px-3 text-right"
        onChange={e=>setValue(e.target.value)}/>
    </label>}
    <p className="mt-2 text-xs leading-relaxed text-muted">Для новых переплат и разницы при замене скутера или изменении срока. По истечении срока сгорает только остаток. Предоплата сохраняется.</p>
    {days!==current&&<button type="button" className="mt-2 min-h-11 w-full rounded-xl bg-blue-600 text-sm font-bold text-white disabled:opacity-50"
      disabled={!valid} onClick={()=>update.mutate()}>Сохранить срок</button>}
    {update.isError&&<p role="alert">Срок не сохранён. Повторите попытку.</p>}
  </fieldset>;
}

export function WalletSettings(){
  const qc=useQueryClient();
  const {rules,ready,failed,surplusDays}=useWalletRules();
  const update=useMutation({
    mutationFn:(args:{operation:WalletOperation;enabled:boolean})=>api.put("/api/app-settings/client-wallet",args),
    onSuccess:()=>qc.invalidateQueries({queryKey:["app-settings"]}),
  });
  return <div data-wallet-settings="">
    {ready&&<SurplusTerm key={surplusDays} current={surplusDays}/>}
    <p className="mb-2 text-[13px] text-muted">Где менеджер может списывать деньги с баланса клиента. Залог за скутер хранится отдельно.</p>
    {failed?<p role="alert">Настройки недоступны</p>:!ready?<SectionLoader label="Загружаем настройки" compact/>:
      <div className="account-groups">{([
        ["Аренда",["rental","rentPayment","parking","equipment"]],
        ["Продажи и выкуп",["sale","urgent","buyout"]],
        ["Другие операции",["debt","service"]]
      ] as const).map(([group,items])=><section key={group} className="rounded-2xl bg-surface-soft p-4">
        <h3 className="mb-2 font-bold text-blue-700">{group}</h3>
        {items.map(operation=><SettingToggle key={operation} label={walletOperations[operation]} checked={rules[operation]!==false}
          pending={update.isPending} change={()=>update.mutate({operation,enabled:rules[operation]===false})}
          help={"В разделе «"+walletOperations[operation]+"» менеджер сможет выбрать сумму с депозита клиента. Остаток можно принять деньгами. Автоматического списания нет."}/>)}
      </section>)}</div>}
    {update.isError&&<p role="alert" className="text-sm text-red-ink">Не удалось сохранить. Повторите попытку.</p>}
  </div>;
}
