import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Check, TriangleAlert } from "lucide-react";
import { api } from "@/lib/api";
import { SettingToggle } from "./SettingToggle";

function duration(days:number) {
  const n=days%100;
  return days+" "+(n>=11&&n<=14?"дней":days%10===1?"день":days%10>=2&&days%10<=4?"дня":"дней");
}
type Impact={count:number;amount:number;clients:number;immediate:number;token:string};
const money=(n:number)=>n.toLocaleString("ru-RU")+" ₽";
const presets=[3,7,14,30];
const primary="min-h-11 rounded-xl bg-blue-600 px-5 font-semibold text-white disabled:opacity-50";

function DepositTerm({current}:{current:number}){
  const qc=useQueryClient();
  const [custom,setCustom]=useState(!presets.includes(current));
  const [value,setValue]=useState(String(current));
  const [active,setActive]=useState(false);
  const [review,setReview]=useState<Impact>();
  const days=Number(value);
  const valid=Number.isInteger(days)&&days>=1&&days<=3650;
  const save=useMutation({
    mutationFn:async()=>{
      const payload={days,scope:active?"active":"future",expectedDays:current};
      if(active&&!review){
        setReview(await api.post<Impact>("/api/app-settings/surplus-days/preview",payload));
        return;
      }
      await api.put("/api/app-settings/surplus-days",{...payload,token:review?.token,confirmExpiry:!!review?.immediate});
      await Promise.all(["clients","app-settings","activity"].map(key=>qc.invalidateQueries({queryKey:[key]})));
    },
    onError:()=>{setReview(undefined);void qc.invalidateQueries({queryKey:["app-settings"]})},
  });
  const reset=()=>{setReview(undefined);save.reset()};
  return <fieldset disabled={save.isPending} data-surplus-term="" className="min-w-0 rounded-2xl">
    <legend className="sr-only">Срок действия депозита</legend>
    <div className="flex items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-[16px] font-bold"><CalendarClock size={19} className="shrink-0 text-blue-700"/>Срок действия депозита</h3>
      <span className="shrink-0 text-[13px] font-bold text-blue-700">Сейчас {current} дн.</span>
    </div>
    <div className="mt-4 grid grid-cols-5 gap-1">
      {[...presets,0].map(n=><button type="button" key={n} aria-pressed={n?!custom&&days===n:custom}
        className="min-h-11 rounded-xl border border-border bg-white text-[13px] font-semibold aria-pressed:border-blue-600 aria-pressed:bg-blue-600 aria-pressed:text-white"
        onClick={()=>{reset();setCustom(!n);if(n)setValue(String(n))}}>{n?n+" дн.":"Свой"}</button>)}
    </div>
    {custom&&<label className="mt-3 flex items-center justify-between gap-2 text-sm">От 1 до 3 650 дней
      <input type="number" inputMode="numeric" min="1" max="3650" value={value}
        aria-invalid={!valid} className="min-h-11 w-24 rounded-xl border border-border bg-white px-3 text-right"
        onChange={e=>{reset();setValue(e.target.value)}}/>
    </label>}
    <p className="mt-3 max-w-[64ch] text-[14px] leading-relaxed text-ink-2" aria-live="polite">
      {valid?<>Клиент может пользоваться каждой суммой <b>{duration(days)}</b> с момента зачисления. Затем сгорит только её остаток. Новое пополнение не продлевает срок предыдущего.</>:"Укажите целое число дней от 1 до 3 650."}
    </p>
    {days!==current&&valid&&<>
      <h4 className="mt-4 border-t border-blue-100 pt-4 font-bold">К каким суммам применить новый срок?</h4>
      <div className="mt-2 grid gap-2">
        {[false,true].map(all=><label key={String(all)} className="flex cursor-pointer items-start gap-3 rounded-xl bg-white px-3 py-3 has-checked:ring-1 has-checked:ring-blue-500">
          <input type="radio" name="term-scope" checked={active===all} onChange={()=>{reset();setActive(all)}} className="mt-0.5 size-4 shrink-0 accent-blue-600"/>
          <span><b className="block">{all?"К новым и действующим":"Только к новым пополнениям"}</b>
            <span className="mt-1 block text-[13px] leading-relaxed text-muted">{all?"Отсчёт от даты каждого зачисления. Суммы без срока не изменятся.":"Уже зачисленные деньги сохранят свои даты."}</span>
          </span>
        </label>)}
      </div>
      {review&&<div role="status" className="mt-3 rounded-xl bg-white p-3 text-[14px]">
        {review.count?<><span className="block font-semibold">Клиентов с изменением срока · {review.clients}</span>
          <div className="mt-1 flex justify-between gap-2"><span>Пополнений · {review.count}</span><b>{money(review.amount)}</b></div></>:"Нет действующих сумм для пересчёта."}
        {review.immediate>0&&<div className="mt-2 flex items-start gap-2 rounded-lg bg-red-50 p-3 text-red-ink">
          <TriangleAlert size={18} className="shrink-0"/><span><b>Сразу сгорит {money(review.immediate)}.</b> Повторное увеличение срока не вернёт эти деньги.</span>
        </div>}
      </div>}
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        <button type="button" className="min-h-11 rounded-xl px-3 font-semibold" onClick={()=>{reset();setValue(String(current));setCustom(!presets.includes(current));setActive(false)}}>Отмена</button>
        <button type="button" onClick={()=>save.mutate()} className={review?.immediate?primary.replace("bg-blue-600","bg-red-600"):primary}>
          {save.isPending?"Проверяем…":active&&!review?"Проверить изменения":review?.immediate?"Подтвердить списание "+money(review.immediate):"Сохранить срок"}
        </button>
      </div>
    </>}
    {save.isError&&<p role="alert" className="mt-3 text-red-ink">Не удалось сохранить срок. Обновите данные и проверьте расчёт ещё раз.</p>}
  </fieldset>;
}

export function DepositPolicy({current,topup}:{current:number;topup:boolean}){
  const qc=useQueryClient();
  const toggle=useMutation({
    mutationFn:()=>api.put("/api/app-settings/deposit-topup",{enabled:!topup}),
    onSuccess:()=>qc.invalidateQueries({queryKey:["app-settings"]}),
  });
  return <>
    <DepositTerm key={current} current={current}/>
    <div className="mb-5 border-b border-border pb-4">
      <SettingToggle label="Пополнение депозита вручную" checked={topup} pending={toggle.isPending} change={()=>toggle.mutate()}
        help="Если включить, менеджер сможет принять аванс в окне оплаты аренды, когда нет долга и продления. Срок аванса начнётся в момент пополнения."/>
      <p className="flex items-start gap-2 text-[13px] leading-relaxed text-muted">
        {topup&&<Check size={16} className="mt-0.5 shrink-0 text-green-700"/>}
        {topup?"Менеджер может принять отдельный взнос.":"Отдельный взнос отключён. Остатки от платежей и возвратов можно зачислять как обычно."}
      </p>
      {toggle.isError&&<p role="alert" className="text-red-ink">Не удалось изменить настройку.</p>}
    </div>
    <h3 className="mb-1 text-[16px] font-bold">Оплата с депозита</h3>
  </>;
}
