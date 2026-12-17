import { useState } from "react";
import { Plus, X } from "lucide-react";
import { useProgram, type Program, type SaleManager, type SaleDeal } from "@/lib/api/sales";

const month=(date:Date)=>date.toLocaleDateString("sv-SE",{timeZone:"Europe/Moscow"}).slice(0,7);
export function ManagerMotivation({manager,sales,director}:{manager:SaleManager;sales:SaleDeal[];director:boolean}) {
  const update=useProgram();
  const config:Program=manager.motivation??manager.personalProgram??{base:"profit",mode:"month",tiers:[{from:1,pct:manager.commissionPct??0}]};
  const [draft,setDraft]=useState<Program|null>(null);
  const [saved,setSaved]=useState(false);
  if (!director && !manager.motivation && !manager.personalProgram && manager.commissionPct==null) return null;
  const now=new Date();
  const count=sales.filter(d=>d.status==="signed"&&d.soldAt&&month(new Date(d.soldAt))===month(now)).length;
  const ok=draft?.tiers.every(({from,pct},i,a)=>Number.isInteger(from)&&Number.isInteger(pct)&&pct>=0&&pct<=100&&from<=10000&&
    (i===0?from===1:from>a[i-1].from&&pct>a[i-1].pct));
  const set=(i:number,patch:{from?:number;pct?:number})=>draft&&setDraft({...draft,tiers:draft.tiers.map((t,j)=>i===j?{...t,...patch}:t)});
  const choice="min-h-11 rounded-xl px-2 text-sm font-semibold ";
  const input="h-11 w-full rounded-xl border border-border px-3 text-base";
  return <section className="space-y-3 rounded-2xl bg-surface p-4 text-sm shadow-card-sm sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-display text-lg font-bold">Мотивация · {now.toLocaleString("ru-RU",{month:"long",timeZone:"Europe/Moscow"})}</h2>
      {director && !draft && <button className="min-h-11 font-bold text-blue" onClick={()=>{setSaved(false);setDraft(config)}}>Настроить ставки</button>}
    </div>
    <MotivationLevel config={config} count={count}/>
    <p className="text-[13px] text-muted">{config.tiers.length===1?"Единая ставка для всех продаж":config.mode==="month"?"Повышенная ставка применяется ко всем продажам месяца.":"Новая ставка действует с продажи, на которой достигнут порог."}</p>
    <p className="text-[13px] text-muted">При срочном выкупе процент всегда считаем с прибыли после вычета закупки и вложений.</p>
    {saved && <p role="status" className="text-emerald-700">Ставки сохранены. Вознаграждение за месяц пересчитано.</p>}
    {director && draft && <form className="space-y-4 border-t border-border pt-4" onSubmit={async e=>{
      e.preventDefault(); if(!ok||update.isPending)return;
      update.mutate({config:draft,id:manager.id},{onSuccess:()=>{setDraft(null);setSaved(true)}});
    }}>
      {(["base","mode"] as const).map(key=><fieldset key={key}><legend className="mb-1 font-bold">{key==="base"?"База для обычных продаж":"Как применять повышение"}</legend>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-soft p-1">
          {(key==="base"?["profit","revenue"]:["month","progressive"]).map((opt,i)=><button type="button" key={opt} aria-pressed={draft[key]===opt}
            onClick={()=>setDraft({...draft,[key]:opt})} className={choice+(draft[key]===opt?"bg-ink text-white":"text-muted")}>
            {(key==="base"?["Маржа","Выручка"]:["За весь месяц","С этой продажи"])[i]}</button>)}
        </div></fieldset>)}
      <div className="space-y-2">{draft.tiers.map((t,i)=><div className="grid grid-cols-[1fr_1fr_44px] items-end gap-2" key={i}>
        <label>С продажи №<input className={input} required readOnly={!i} min={1} max={10000} type="number" inputMode="numeric" value={t.from||""} onChange={e=>set(i,{from:Number(e.target.value)})}/></label>
        <label>Ставка, %<input className={input} required min={0} max={100} type="number" inputMode="numeric" value={Number.isNaN(t.pct)?"":t.pct} onChange={e=>set(i,{pct:e.target.valueAsNumber})}/></label>
        {i>0&&<button type="button" aria-label="Удалить ступень" className="grid size-11 place-items-center" onClick={()=>setDraft({...draft,tiers:draft.tiers.filter((_,j)=>j!==i)})}><X size={18}/></button>}
      </div>)}
      <button type="button" className="inline-flex min-h-11 items-center gap-1 font-semibold text-blue" disabled={draft.tiers.length>=15||draft.tiers.at(-1)!.pct>=100}
        onClick={()=>{const last=draft.tiers.at(-1)!;setDraft({...draft,tiers:[...draft.tiers,{from:last.from===1?5:last.from+5,pct:Math.min(100,last.pct+5)}]})}}><Plus size={16}/>Добавить ступень</button></div>
      {!ok&&<p role="alert" className="text-red-600">Номер продажи и ставка должны увеличиваться на каждой ступени.</p>}
      <p className="text-muted">Сохранение пересчитает продажи с 1-го числа текущего месяца по Москве. Прошлые месяцы сохранят свои ставки.</p>
      {update.isError&&<p role="alert" className="text-red-600">Не удалось сохранить ставки</p>}
      <div className="flex justify-end gap-3"><button type="button" disabled={update.isPending} className="min-h-11 px-2" onClick={()=>setDraft(null)}>Отмена</button>
        <button className="min-h-12 rounded-full bg-blue px-5 font-bold text-white disabled:opacity-50" disabled={!ok||update.isPending}>Сохранить ставки</button></div>
    </form>}
  </section>;
}

export function MotivationLevel({config,count}:{config:Program; count:number}) {
  const active=config.tiers.filter(t=>t.from<=Math.max(count,1)).at(-1)!;
  const next=config.tiers.find(t=>t.from>Math.max(count,1));
  return <>
    <div className="flex flex-wrap items-baseline justify-between gap-2"><strong className="text-xl">{active.pct}% от {config.base==="profit"?"маржи":"выручки"}</strong><span>Продано за месяц · {count} шт.</span></div>
    {next && <><div role="progressbar" aria-label="Продажи до повышения" aria-valuenow={count} aria-valuemax={next.from} className="h-2.5 overflow-hidden rounded-full bg-surface-soft"><div className="h-full rounded-full bg-blue" style={{width:100*count/next.from+"%"}}/></div>
      <p>До ставки <b>{next.pct}%</b> осталось продать <b>{next.from-count} шт.</b></p></>}
    <div className="flex flex-wrap gap-x-5 gap-y-2">{config.tiers.map(t=><span key={t.from} className={t===active?"font-bold text-blue":"text-muted"}>С {t.from}-й · {t.pct}%</span>)}</div>
  </>;
}
