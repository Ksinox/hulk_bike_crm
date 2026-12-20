import { DepositButton, DepositBreakdown, useDepositDetails } from "../clients/DepositBreakdown";
import { useAppSettings } from "@/lib/api/app-settings";
import { useApiClient } from "@/lib/api/clients";
import { PayMethodPicker, type PayMethod } from "@/components/PayMethodPicker";
import { useState } from "react";
import { Check, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";

const rub = (v: number) => v.toLocaleString("ru-RU") + " ₽";

// Выбор привязан к конкретному клиенту, чтобы не списать деньги другого человека при смене анкеты.
export const walletOperations = {
  rental:"Новая аренда", rentPayment:"Платежи и продление аренды", equipment:"Экипировка", parking:"Паркинг",
  sale:"Обычная продажа", urgent:"Срочный выкуп", buyout:"Аренда с выкупом", debt:"Погашение долга", service:"Ремонт",
};
export type WalletOperation=keyof typeof walletOperations;
export type WalletPayment={clientId:number;amount:number;expectedBalance:number};
export function useWalletRules(){
  const q=useAppSettings();
  const raw=q.data?.find(x=>x.key==="client_wallet")?.value;
  const rules:Partial<Record<WalletOperation,boolean>>=raw?JSON.parse(raw):{};
  return {rules,manualTopup:q.data?.some(row=>row.key==="deposit_topup"&&row.value==="true")??false,ready:q.isSuccess,failed:q.isError,surplusDays:Number(q.data?.find(x=>x.key==="surplus_days")?.value??7)};
}
export function useDepositChoice(clientId: number | null, balance: number, total: number, operation:WalletOperation) {
  const {rules,ready}=useWalletRules();
  const allowed=ready && rules[operation]!==false;
  const [choice, set] = useState<{ id: number | null; value: string } | null>(null);
  const detail=useDepositDetails(clientId,allowed&&balance>0&&total>0);
  const available=detail.data?.available??balance;
  const changed=detail.data!=null&&(detail.data.balance!==balance||available!==balance);
  const max = Math.min(allowed?available:0, Math.max(total, 0));
  const enabled = !!choice && choice.id === clientId && max > 0;
  const raw = enabled ? choice.value : "";
  const amount = enabled ? Math.min(Number(raw), max) : 0;
  const interrupted=!!choice&&choice.id===clientId&&!enabled&&total>0;
  const invalid = interrupted || enabled && (changed || detail.isError || amount <= 0 || Number(raw) > max);
  const payload=clientId&&amount&&!invalid?{clientId,amount,expectedBalance:balance}:undefined;
  return { clientId, max, enabled, amount, invalid, balance:available, raw, payload, interrupted, changed, due: Math.max(0, total - amount),
    change(value: string | null) { set(value == null ? null : { id: clientId, value }); },
  };
}

export function DepositChoice({ value: v, onChange, disabled, sourceChoice }: {
  sourceChoice?: boolean;
  value: ReturnType<typeof useDepositChoice>; onChange?: () => void; disabled?: boolean;
}) {
  if(v.interrupted)return <button type="button" className="min-h-11 text-sm text-red-ink" onClick={()=>v.change(null)}>Депозит недоступен. Перейти к оплате деньгами</button>;
  if (v.max <= 0) return null;
  const change = (raw: string | null) => { v.change(raw); onChange?.(); };
  return <div data-deposit-choice className={cn("rounded-2xl border transition-colors motion-reduce:transition-none",
    v.enabled ? "border-blue-600 bg-blue-50" : "border-border bg-surface hover:border-blue-300")}>
    {sourceChoice ? <div className="p-1">
      <div role="group" aria-label="Источник оплаты" className="grid grid-cols-2 gap-1 rounded-xl bg-surface-soft p-1">
        {([false,true] as const).map(deposit=>
          <button type="button" disabled={disabled} key={String(deposit)}
            aria-pressed={v.enabled===deposit}
            onClick={()=>{ if(deposit!==v.enabled) change(deposit ? String(v.max) : null); }}
            className={cn("min-h-12 rounded-lg px-1 text-[13px] font-semibold focus-visible:ring-2 focus-visible:ring-blue-600",
              v.enabled===deposit ? "bg-surface text-blue-700 shadow-sm" : "text-muted")}>
            {deposit ? "С депозита" : "От клиента"}
          </button>)}
      </div>
      {!v.enabled&&<div className="flex items-center justify-between gap-2 px-2 text-sm tabular-nums text-ink-2">
        <span>Доступно <b>{rub(v.balance)}</b></span>
        {v.clientId&&<DepositButton id={v.clientId} balance={v.balance} mode="payment"/>}
      </div>}
    </div> : <button type="button" disabled={disabled} aria-pressed={v.enabled} onClick={() => change(v.enabled ? null : String(v.max))}
      className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-blue-600">
      <Wallet className="shrink-0 text-blue-700" size={21}/>
      <span className="flex-1 text-[14px] font-semibold text-ink">С депозита
        <span className="block text-xs font-normal tabular-nums text-ink-2">Доступно {rub(v.balance)}</span>
      </span>
      <span className={cn("grid size-6 shrink-0 place-items-center rounded-lg border",
        v.enabled ? "border-blue-600 bg-blue-600 text-white" : "border-muted-2 bg-surface")}>
        {v.enabled && <Check size={16} strokeWidth={3}/>}
      </span>
    </button>}
    {v.enabled && <div className="px-3 pb-3">
      {v.clientId&&<DepositBreakdown clientId={v.clientId} compact/>}
      {v.changed&&<p role="alert" className="my-2 text-sm text-red-ink">Остаток изменился. Откройте расчёт заново.</p>}
      <label className="flex items-center justify-between gap-2 text-sm text-ink">
        Списать
        <span className="flex min-h-11 items-center gap-1 rounded-xl border border-border bg-surface px-3 focus-within:ring-2 focus-within:ring-blue-600">
          <input type="text" inputMode="numeric" disabled={disabled} aria-label="Сумма с депозита" aria-invalid={v.invalid}
            value={v.raw} placeholder="0" onFocus={e => e.currentTarget.select()}
            onChange={e => change(e.target.value.replace(/\D/g, "").slice(0, 9))}
            className="w-24 bg-transparent text-right text-base font-bold tabular-nums outline-none placeholder:text-ink"/>
          ₽
        </span>
      </label>
      <div aria-live="polite" className={cn("mt-1.5 text-xs tabular-nums",v.invalid ? "text-red-700" : "text-blue-800")}>
        {v.invalid ? `Введите от 1 до ${rub(v.max)}` : `Останется на депозите ${rub(v.balance - v.amount)}`}
      </div>
    </div>}
  </div>;
}


export function useWallet(clientId:number|null|undefined,total:number,op:WalletOperation) {
  const client=useApiClient(clientId||null);
  return useDepositChoice(clientId||null,client.data?.depositBalance??0,total,op);
}
export type WalletChoice = ReturnType<typeof useDepositChoice>;
export function walletError(v:WalletChoice,method:PayMethod,cash:number){
  return v.invalid || (v.due>0 && method==="mixed" && (cash<=0||cash>=v.due));
}
export function WalletMethods({wallet,method,onMethod,cash,onCash,busy,showSummary=true}:{
  showSummary?: boolean;wallet:WalletChoice;method:PayMethod;onMethod:(m:PayMethod)=>void;cash:number;onCash:(n:number)=>void;busy?:boolean;
}){
  return <div className="grid min-w-0 gap-3" data-wallet-methods="">
    <DepositChoice value={wallet} disabled={busy}/>
    {wallet.due>0&&<PayMethodPicker total={wallet.due} method={method} onMethod={onMethod} cash={cash} onCash={onCash} touch/>}
    {showSummary&&wallet.enabled&&!wallet.invalid&&<div className="flex flex-wrap justify-between gap-1 text-[13px] text-muted" aria-live="polite">
      <span>С депозита {rub(wallet.amount)}</span><b className="text-ink">{wallet.due?"Доплата "+rub(wallet.due):"Без доплаты"}</b>
    </div>}
  </div>;
}
