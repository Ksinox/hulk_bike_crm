import {PaymentImpact} from "./Impact";
import { WalletMethods, useWallet, walletError } from "../rentals/DepositChoice";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronLeft, ChevronRight, KeyRound, X } from "lucide-react";
import { DatePicker } from "@/components/ui/date-picker";
import { splitByMethod, type PayMethod } from "@/components/PayMethodPicker";
import { ApiError } from "@/lib/api";
import { useBuyoutPayment, useBuyoutPayments, usePayoffQuote, type BuyoutDeal } from "@/lib/api/buyout";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { fmt, ruDate } from "@/pages/sales/salesUtils";

const money = (n: number) => fmt(n) + " ₽";

export function PaymentDialog({ deal, closeInitially, onClose }: {
  deal: BuyoutDeal; closeInitially: boolean; onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const paymentArea = useRef<HTMLDivElement>(null);
  const pay = useBuyoutPayment();
  const detail = useBuyoutPayments(deal.id);
  const p = detail.data?.progress ?? deal.progress;
  const due = Math.min(p.left, p.overdueAmount || p.nextDue?.amount || deal.paymentAmount);
  const [closing, setClosing] = useState(closeInitially);
  const [variant, setVariant] = useState<"contract" | "time" | "agreed">("contract");
  const [agreedAmount, setAgreedAmount] = useState("");
  const [reason, setReason] = useState("");
  const agreed = closing && variant === "agreed";
  const reduce = closing && variant === "time";
  const [amount, setAmount] = useState(String(due || ""));
  const [invalidAmount,setInvalidAmount]=useState(false);
  const [method, setMethod] = useState<PayMethod>("cash");
  const [cashPart, setCashPart] = useState(0);
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" });
  const [date, setDate] = useState(today);
  const [dateValid,setDateValid]=useState(true);
  const [error, setError] = useState("");
  const quote = usePayoffQuote(deal.id, date, closing);
  const q = quote.data;
  const changed = !!q && q.left !== p.left;
  const tooEarly = !!q && date < q.earliest;
  const balance = q?.left ?? p.left;
  const agreedValue = Number(agreedAmount);
  const amountError = agreedValue < 1 ? "Введите сумму больше нуля" :
    agreedValue >= balance ? "Для оплаты без скидки выберите «По договору»" : "";
  const discount = agreed ? (amountError ? 0 : balance - agreedValue) : reduce ? q?.reduction ?? 0 : 0;
  const sum = agreed ? (amountError ? 0 : agreedValue) : closing ? balance - discount : invalidAmount?0:Number(amount);
  const needsKey = agreed && q?.agreementKey !== false;
  const wallet=useWallet(deal.clientId,sum,"buyout");
  const { cash, transfer } = splitByMethod(wallet.due, method, cashPart);
  const invalidSplit = walletError(wallet,method,cashPart);
  const invalid = (!closing&&invalidAmount)||!dateValid || !date || date > today || !p.left || sum > p.left || (!sum && !discount) ||
    invalidSplit || (agreed && (!!amountError || !reason.trim())) || (closing && (!q || quote.isFetching || changed || tooEarly || (reduce && !discount)));

  const suggestions = new Map<number, string>();
  if (due && due < p.left) suggestions.set(due, p.overdueAmount ? "Просрочка" : "Ближайший");
  for (const row of detail.data?.payments ?? []) {
    if (row.kind !== "down_payment" && row.amount > 0 && row.amount < p.left &&
        !suggestions.has(row.amount) && suggestions.size < 3) suggestions.set(row.amount, "Ранее");
  }

  if(p.left&&suggestions.size<3)suggestions.set(p.left,"Весь остаток");

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const saved = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    return () => { document.body.style.overflow = saved; prev?.focus(); };
  }, []);

  useEffect(() => {
    if (method === "mixed") paymentArea.current?.scrollIntoView({ block: "nearest" });
  }, [method]);

  function switchMode(next: boolean) {
    setClosing(next);
    setVariant("contract");
    setError("");
  }

  async function send() {
    if (invalid || pay.isPending) return;
    if (!closing && sum === p.left) { switchMode(true); return; }
    setError("");
    try {
      const result = await pay.mutateAsync({
        id: deal.id, amount: sum, payoff: closing, paidAt: date,
        reduction: discount || undefined,
        agreement: agreed ? { reason: reason.trim() } : undefined,
        wallet:wallet.payload, method: !sum ? undefined : wallet.due?method:"cash",
        cashAmount: method === "mixed" && sum ? cash : undefined,
        transferAmount: method === "mixed" && sum ? transfer : undefined,
      });
      toast.success(result.closed ? "Выкуп закрыт · остаток 0 ₽" : "Принято " + money(sum) + " · осталось " + money(result.progress.left));
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 428) return;
      setError(e instanceof ApiError && e.status === 409 ? e.message : "Проверьте поступления перед повторной оплатой");
      void detail.refetch();
      if (closing) void quote.refetch();
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[130] flex items-end justify-center bg-ink/45 sm:items-center sm:p-5 motion-safe:animate-backdrop-in">
      <div role="dialog" tabIndex={-1} aria-modal="true" aria-labelledby="buyout-title" ref={panel}
        className="bp-dialog flex outline-none max-h-[96dvh] w-full max-w-[520px] flex-col overflow-hidden rounded-t-[24px] bg-surface shadow-card-lg sm:max-h-[92dvh] sm:rounded-[24px] motion-safe:animate-modal-in"
        onKeyDown={e => {
          if (e.defaultPrevented || pay.isPending || !panel.current?.contains(e.target as Node)) return;
          if (e.key === "Escape") { e.stopPropagation(); onClose(); }
          if (e.key === "Tab") {
            const nodes = [...panel.current.querySelectorAll<HTMLElement>("button:not(:disabled),input:not(:disabled),textarea:not(:disabled),summary,[tabindex='0']")].filter(el=>el.offsetWidth);
            const first = nodes[0], last = nodes[nodes.length - 1];
            if (e.shiftKey && (e.target === first || e.target === panel.current)) { e.preventDefault(); last?.focus(); }
            if (!e.shiftKey && e.target === last) { e.preventDefault(); first?.focus(); }
          }
        }}>
        <header className="flex shrink-0 items-center justify-between gap-2 px-5 pb-3 pt-4 sm:px-6">
          <div className="min-w-0">
            <h2 id="buyout-title" className="font-display text-xl font-extrabold text-ink">Выкуп №{String(deal.id).padStart(4, "0")}</h2>
            <p className="truncate text-[13px] text-muted">{deal.clientName} · {deal.scooterName}</p>
          </div>
          <button type="button" aria-label="Закрыть окно платежа" disabled={pay.isPending} onClick={onClose}
            className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-soft"><X size={20}/></button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5 pb-4 sm:px-6">
          <fieldset disabled={pay.isPending} className="min-w-0 space-y-4 max-[360px]:space-y-2.5">
            <div className={cn("flex rounded-2xl bg-surface-soft p-1",agreed && "max-[360px]:hidden")} role="group" aria-label="Вид платежа">
              {[false, true].map(v=><button type="button" key={String(v)} aria-pressed={closing === v}
                onClick={()=>switchMode(v)} className={cn("min-h-11 flex-1 rounded-xl text-sm font-bold transition-colors focus-visible:outline-blue-600",
                  closing === v ? "bg-surface text-ink shadow-card-sm" : "text-muted hover:text-ink")}>
                {v ? "Закрыть выкуп" : "Внести платёж"}
              </button>)}
            </div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="buyout-date" className="text-sm font-semibold text-ink">{closing ? "Дата закрытия" : "Дата платежа"}</label>
              <div className="w-40 max-w-[53%]"><DatePicker className="bw-date-right" typeOnly onInputValidityChange={setDateValid} id="buyout-date" value={date || null}
                maxDate={today} clearable={false} onChange={v=>{setDate(v ?? "");setVariant("contract");setError("");}} /></div>
            </div>
            {(!dateValid || !date || date>today) && <p role="alert" className="text-sm text-red-ink">Укажите полную дату не позднее сегодняшней</p>}
            {closing ? <>
              {quote.isError || changed ? <div role="alert" className="text-sm text-red-ink">Обновите данные сделки.
                <button className="ml-1 min-h-11 font-bold text-blue" onClick={()=>{void quote.refetch();void detail.refetch()}}>Повторить</button></div>
              : !q ? <div role="status" className="h-28 animate-pulse rounded-2xl bg-surface-soft p-4 text-sm text-muted">Считаем остаток…</div>
              : tooEarly ? <p role="alert" className="text-sm text-red-ink">Закрыть можно с {ruDate(q.earliest)}. Проверьте начало сделки и последний платёж.</p>
              : <div className="space-y-2">
                <div className="flex items-center justify-between text-[13px] text-muted"><span>Внесено {money(q.paid)}</span><span>из {money(q.originalTotal)}</span></div>
                {agreed ? (
                  <AgreementForm
                    agreedAmount={agreedAmount} reason={reason} amountError={amountError}
                    originalTotal={q.originalTotal} discount={discount} left={balance} price={deal.scooterPrice}
                    onAmount={v=>{setAgreedAmount(v);setError("")}} onReason={v=>{setReason(v);setError("")}}
                    onBack={()=>{setVariant("contract");setError("")}}
                  />
                ) : <>
                {q.canReduce?<PayoffChoices q={q} balance={balance} reduce={reduce} choose={v=>{setVariant(v);setError("")}}/>:<p className="text-sm text-muted">К оплате весь остаток. Изменить сумму закрытия может директор.</p>}
                {q.canReduce && (q.reduction ? <details className="group">
                  <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between text-[13px] font-semibold text-muted [&::-webkit-details-marker]:hidden">
                    <span>Итоговая стоимость</span>
                    <span className="flex items-center gap-1 font-bold text-ink">{money(q.originalTotal - discount)} <ChevronDown size={16} className="group-open:rotate-180"/></span>
                  </summary>
                  <p className="pb-2 text-[13px] leading-5 text-muted">
                    {ruDate(q.start!)} — {ruDate(q.end)}. При перерасчёте наценка за {q.span} дн. снижается с {money(q.markup)} до {money(q.markup-q.reduction)}. Цена техники сохраняется.
                  </p>
                </details> : <p className="text-xs text-muted">{!q.markup ? "В договоре нет наценки за срок." : "Неиспользованных дней для перерасчёта нет."}</p>)}
                </>}
              </div>}
            </> : <div>
              <label htmlFor="buyout-part" className="mb-1.5 flex flex-wrap justify-between gap-1 text-sm font-semibold text-ink">
                Сумма <span className="font-medium text-muted">Остаток {money(p.left)}</span>
              </label>
              <div className="relative">
                <input id="buyout-part" inputMode="numeric" value={amount} aria-invalid={invalidAmount||sum>p.left}
                  onChange={e=>{const v=e.target.value.replace(/\s/g,"");setInvalidAmount(!/^\d{0,10}$/.test(v));setAmount(v);setError("");}}
                  className="h-14 w-full rounded-2xl border border-border bg-surface px-4 pr-10 font-display text-2xl font-extrabold tabular-nums text-ink focus:border-blue-500" />
                <span className="absolute right-4 top-4 text-lg font-bold text-muted">₽</span>
              </div>
              {(invalidAmount||sum>p.left||amount==="0")&&<p role="alert" className="mt-2 text-sm text-red-ink">Введите целую сумму от 1 ₽ до {money(p.left)}</p>}
              <div className="mt-2 flex flex-wrap gap-2">{[...suggestions].map(([v,label])=>
                <button key={v} onClick={()=>{setInvalidAmount(false);setAmount(String(v));setError("")}} type="button"
                  className="min-h-10 rounded-xl bg-surface-soft px-3 text-[13px] font-semibold text-ink">
                  {label} · {money(v)}</button>)}</div>
            </div>}
            {sum > 0 && sum<=p.left && !tooEarly && <div ref={paymentArea}>
              <WalletMethods wallet={wallet} method={method} onMethod={setMethod} cash={cashPart} onCash={setCashPart}/>
            </div>}
            {invalidSplit && !wallet.invalid && <p role="alert" className="text-sm text-red-ink">Укажите обе части платежа</p>}
            {!closing&&sum>0&&sum<=p.left&&<PaymentImpact rows={deal.schedule} sum={sum}/>}
            {error && <p role="alert" className="text-sm text-red-ink">{error}</p>}
          </fieldset>
        </div>
        <footer className="shrink-0 border-t border-border px-5 pt-3 sm:px-6" style={{paddingBottom:"max(14px, env(safe-area-inset-bottom))"}}>
          <div className="bp-after" aria-live="polite"><span>Останется по договору</span>
            <b>{sum>p.left||invalidAmount&&!closing||closing&&(!q||tooEarly||changed||agreed&&amountError)?"—":money(p.left-sum-discount)}</b>
          </div>
          <button type="button" onClick={send} disabled={invalid || pay.isPending}
            className="flex min-h-[52px] w-full items-center justify-center rounded-2xl bg-blue-600 px-2 text-[15px] font-bold text-white transition-colors hover:bg-blue-700 disabled:bg-surface-soft disabled:text-muted">
            {needsKey && !pay.isPending && <KeyRound size={17} className="mr-2 inline-block" />}
            {pay.isPending ? "Подтверждение…" : wallet.enabled && (closing||sum!==p.left) ? (needsKey?"Согласовать оплату":wallet.due?"Принять "+money(wallet.due):"Списать "+money(wallet.amount)) : agreed && q && !tooEarly && !changed
              ? needsKey ? sum ? <>Согласовать {money(sum)}<span className="max-[360px]:hidden"> и закрыть</span></> : "Согласовать с директором"
                : sum ? "Принять " + money(sum) + " и закрыть" : "Закрыть выкуп"
              : !closing && sum === p.left ? "Перейти к закрытию" :
              closing ? !q || tooEarly || changed ? "Закрыть выкуп" : sum ? "Принять " + money(sum) + " и закрыть" : "Закрыть без доплаты" :
              sum ? "Принять " + money(sum) : "Принять платёж"}
          </button>
        </footer>
      </div>
    </div>, document.body);
}

export function AgreementForm({
  agreedAmount, reason, amountError, originalTotal, discount, left, price, onAmount, onReason, onBack,
}: {
  agreedAmount:string; reason:string; amountError:string; originalTotal:number; discount:number;
  left:number; price:number; onAmount:(v:string)=>void; onReason:(v:string)=>void; onBack:()=>void;
}) {
  const total = originalTotal - discount;
  const [focused,setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(()=>{
    if (!inputRef.current?.closest("[inert]")) inputRef.current?.focus({preventScroll:true});
  },[]);
  return (
    <div className="space-y-3">
      <button type="button" onClick={onBack} aria-label="Вернуться к вариантам закрытия"
        className="-ml-1 flex min-h-11 items-center gap-1 text-[15px] font-bold text-blue-700">
        <ChevronLeft size={18}/>По договорённости
      </button>
      <div className="rounded-2xl bg-surface-soft p-3.5">
        <label htmlFor="agreed-amount" className="flex flex-wrap items-center justify-between gap-1 text-[13px]">
          <span className="font-semibold text-ink">Принять сейчас</span>
          <span className="text-muted">Остаток {money(left)}</span>
        </label>
        <div className="relative my-2">
          <input ref={inputRef} id="agreed-amount" type="text" inputMode="numeric"
            autoComplete="off" placeholder="0" aria-invalid={!!agreedAmount && !!amountError}
            aria-describedby="agreed-figures"
            value={focused || !agreedAmount ? agreedAmount : fmt(Number(agreedAmount))}
            onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}
            onChange={e=>{
              const v=e.target.value.replace(/\s/g,"");
              if (/^\d{0,10}$/.test(v)) onAmount(v);
            }}
            className="h-14 w-full rounded-xl border border-border bg-white px-3 pr-10 font-display text-[26px] font-extrabold tabular-nums text-ink outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"/>
          <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xl font-semibold text-muted">₽</span>
        </div>
        <div id="agreed-figures" aria-live="polite">
          {agreedAmount && amountError
            ? <p className="text-[13px] font-medium text-red-ink">{amountError}</p>
            : <div className="grid grid-cols-2 gap-3 pt-1 text-xs text-muted">
              <div>Скидка<b className="mt-1 block font-display text-[17px] font-extrabold tabular-nums leading-tight text-green-ink">{discount ? "−"+money(discount) : "—"}</b></div>
              <div>Итоговая стоимость<b className="mt-1 block font-display text-[17px] font-extrabold tabular-nums leading-tight text-ink">{discount ? money(total) : "—"}</b></div>
            </div>}
          {discount>0 && total<price && <p className="mt-2 text-[13px] font-semibold text-red-ink">
            Итог ниже цены техники на {money(price-total)}
          </p>}
        </div>
      </div>
      <label className="block text-[13px] font-semibold text-ink">
        Причина скидки
        <textarea id="agreed-reason" rows={2} value={reason} maxLength={240} required
          onChange={e=>onReason(e.target.value)} placeholder="Например, оплата одним взносом"
          className="mt-1.5 block min-h-12 w-full resize-none rounded-xl border border-border bg-white px-3 py-2 text-[16px] font-normal leading-5 text-ink outline-none placeholder:text-[13px] focus:border-blue-600 focus:ring-2 focus:ring-blue-100" />
      </label>
    </div>
  );
}

export function PayoffChoices({q, balance, reduce, choose}: {
  q: { reduction:number; elapsed:number; span:number; payable:number; left:number; agreementKey:boolean };
  balance:number; reduce:boolean; choose:(next:"contract"|"time"|"agreed")=>void;
}) {
  return <>
    {([false,true] as const).map(v=>v && !q.reduction ? null :
      <button type="button" key={String(v)} aria-pressed={v===reduce} onClick={()=>{choose(v?"time":"contract")}}
        className={cn("flex min-h-[68px] w-full items-center gap-2 rounded-2xl border px-3 py-3 text-left transition-colors",
          v === reduce ? "border-blue-500 bg-blue-50/60" : "border-border hover:bg-surface-soft")}>
        <span className={cn("grid size-5 shrink-0 place-items-center rounded-full border",v===reduce ? "border-blue-600 bg-blue-600 text-white" : "border-border bg-surface")}>
          {v===reduce && <Check size={14} strokeWidth={3}/>}</span>
        <span className="min-w-0 flex-1 text-[13px] min-[380px]:text-[14px] font-bold leading-tight text-ink">
          {v ? "С перерасчётом" : "По договору"}
          <span className="mt-1 block text-xs font-medium text-muted">{v ? q.elapsed+" из "+q.span+" дн." : "Без снижения"}</span>
        </span>
        <span className="text-right font-display text-base min-[380px]:text-[17px] font-extrabold leading-tight tabular-nums text-ink">
          {money(v ? q.payable : q.left)}
          {v && <span className="mt-1 block text-xs font-bold text-emerald-700">−{money(q.reduction)}</span>}
        </span>
      </button>)}
    {typeof q.agreementKey === "boolean" && balance > 1 && <button type="button" onClick={()=>{choose("agreed")}}
      className="flex min-h-[60px] w-full items-center gap-2 rounded-2xl border border-border px-3 py-2 text-left hover:bg-surface-soft focus-visible:outline-blue-600">
      <span className="grid size-5 shrink-0 place-items-center rounded-full border border-border"/>
      <span className="min-w-0 flex-1 text-[14px] font-bold text-ink">По договорённости
        <span className="mt-0.5 block text-xs font-medium text-muted">Указать сумму вручную</span>
      </span>
      {q.agreementKey !== false && <KeyRound size={16} aria-label="Нужно подтверждение директора" className="text-muted"/>}
      <ChevronRight className="text-muted" size={17}/>
    </button>}
  </>;
}
