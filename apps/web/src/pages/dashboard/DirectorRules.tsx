import { DepositPolicy } from "../settings/DepositPolicy";
import { useWalletRules, walletOperations, type WalletOperation } from "../rentals/DepositChoice";
import { SectionLoader } from "@/components/SectionLoader";
import { SettingToggle } from "../settings/SettingToggle";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api";

type Rule = { id: string; label: string; group: string; required: boolean };
const queryKey = ["director-policy"];
const path = "/api/approvals/policy";

const approvalHelp: Record<string, string> = {
  rental_change_cash: "Если после оплаты остаётся сдача, сотрудник сможет выдать её клиенту только с вашим подтверждением.",
  period_refund: "Если срок аренды сократился, вы подтверждаете возврат денег за освободившиеся дни.",
  equipment_cash: "Если за экипировку нужно вернуть деньги, сотрудник сначала запросит ваше подтверждение.",
  early_cash: "Если клиент сдаёт скутер раньше срока, вы подтверждаете выдачу денег за оставшиеся дни.",
  swap_cash: "При замене на более дешёвый скутер сотрудник запросит ваше разрешение вернуть разницу.",
  wallet_payout: "Вы подтверждаете выдачу денег с баланса клиента. Оплата услуг с баланса настраивается в разделе «Депозиты».",
  parking_set: "Перед началом паркинга сотруднику понадобится ваше подтверждение.",
  parking_paid: "Сотрудник запросит подтверждение, чтобы зачислить платёж за паркинг.",
  parking_edit: "Вы подтверждаете исправление уже записанной оплаты паркинга.",
  parking_ended: "Если клиент забирает скутер раньше, завершить паркинг до срока можно только с вашего разрешения.",
  parking_forgiven: "Сотрудник не сможет снять плату за паркинг без вашего подтверждения.",
  parking_deleted: "Чтобы отменить сам паркинг, сотруднику потребуется ваше разрешение.",
  parking_rollback: "Для отката операции, затрагивающей паркинг, понадобится ваше подтверждение. Право на откат зависит от роли.",
  price_item_write: "Администратор запрашивает код или подтверждение на каждое добавление, изменение и удаление позиции. Группами управляет директор.",
  damage_settlement: "Если договорились с клиентом о меньшей сумме ущерба, вы подтверждаете снижение. Для удаления акта тоже нужен ключ.",
  debt_adjust: "Сотруднику нужно ваше согласие, чтобы указать компенсацию при возврате или изменить пеню.",
  debtor_close: "Если клиент заплатил только часть суммы, закрыть дело можно с вашего разрешения.",
  debtor_remove: "Перед удалением дела из списка должников сотрудник запросит ваше подтверждение.",
  sales_profit_reveal: "Чтобы увидеть скрытые показатели продаж, сотрудник запросит ваш ключ. Постоянный доступ задаётся в разделе «Доступ к продажам».",
  urgent_investment_remove: "Вы подтверждаете уменьшение или удаление уже записанных расходов. Новые расходы можно добавлять без ключа.",
  finance_edit: "Вы подтверждаете изменения в существующей записи о приходе или расходе.",
  finance_delete: "Для удаления финансовых записей понадобится ваше разрешение, даже если выбрано несколько операций сразу.",
  rental_delete: "Перед удалением аренды сотрудник запросит ваше подтверждение.",
  payment_edit: "Сотрудник запросит ваше разрешение на исправление уже принятого платежа.",
  rollback_late: "После истечения времени быстрой отмены для отката понадобится ваше подтверждение. Доступ к журналу зависит от роли.",
  buyout_markups: "Сотрудник сможет изменить наценки на аренду с выкупом только с вашего разрешения.",
  buyout_custom: "Чтобы назначить клиенту тариф вручную, сотрудник запросит ваше разрешение.",
  scooter_status_change: "Перед ручной сменой статуса скутера сотруднику потребуется ваше подтверждение.",
  scooter_remove: "Вы подтверждаете снятие скутера с учёта. Полное удаление настраивается отдельно.",
  scooter_purge: "Окончательно удалить скутер можно только с вашим разрешением. Вернуть его кнопкой отмены нельзя.",
  scooter_identity_change: "Сотрудник запросит подтверждение, чтобы изменить данные, по которым CRM отличает один скутер от другого.",
};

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
  const filtered=data.filter(rule=>(rule.group+" "+rule.label).toLowerCase().replaceAll("ё","е").includes(search.trim().toLowerCase().replaceAll("ё","е")));
  return <div>
    <p className="mb-4 max-w-2xl text-sm text-muted">Общие правила действуют для всех администраторов. Исключения задаются в карточке сотрудника. Исправлять действующий выкуп может только директор. Для изменения остатка аренды и штрафа в «Должниках» всегда нужно подтверждение директора.</p>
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
          help={approvalHelp[rule.id] ?? "Для этой операции сотруднику потребуется подтверждение директора."}
          change={() => { change.reset(); if (rule.required) setConfirm(confirm === rule.id ? undefined : rule.id); else change.mutate(rule); }}/>
        {confirm === rule.id && <div className="pb-2 text-[13px]">
          <p>Разрешить это действие без ключа сотрудникам, у которых нет личного правила?</p>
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

export function WalletSettings(){
  const qc=useQueryClient();
  const {rules,ready,failed,surplusDays,manualTopup}=useWalletRules();
  const update=useMutation({
    mutationFn:(args:{operation:WalletOperation;enabled:boolean})=>api.put("/api/app-settings/client-wallet",args),
    onSuccess:()=>qc.invalidateQueries({queryKey:["app-settings"]}),
  });
  return <div data-wallet-settings="">
    {ready&&<DepositPolicy current={surplusDays} topup={manualTopup}/>}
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
