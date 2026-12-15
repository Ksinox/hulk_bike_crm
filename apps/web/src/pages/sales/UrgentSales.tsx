import { useAllClients } from "@/pages/clients/clientStore";
import { useState, useRef, useEffect } from "react";
import { Plus, X, Trash2, ArrowRight } from "lucide-react";
import { useSaleManagers, useCreateSaleDeal, usePatchSaleDeal, useGenerateSaleContract, type SaleDeal } from "@/lib/api/sales";
import { fmt } from "./salesUtils";

const control="mt-1 h-12 w-full rounded-xl border border-border bg-surface px-3 text-base font-medium text-ink focus:border-blue";
const primary="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-full bg-blue px-4 text-sm font-bold text-white disabled:opacity-50";
const secondary="inline-flex min-h-12 items-center justify-center gap-1 rounded-full bg-surface-soft px-4 text-sm font-bold text-ink disabled:opacity-50";
const invested=(d:SaleDeal)=>d.investments?.reduce((s,v)=>s+v.amount,0)??0;
const money=(n:number)=>fmt(n)+" ₽";
export function UrgentSummary({deals,onOpen}:{deals:SaleDeal[];onOpen?:()=>void}) {
  const items=deals.filter(d=>d.urgent && d.status!=="cancelled");
  const sold=items.filter(d=>d.status==="signed");
  const metrics=[
    ["В наличии", (items.length-sold.length)+" шт."],
    ["Закуп всего", money(items.reduce((s,d)=>s+(d.urgentCost??0),0))],
    ["Вложения", money(items.reduce((s,d)=>s+invested(d),0))],
    ["Продано",sold.length+" шт."],
    ["Выручка",money(sold.reduce((s,d)=>s+d.price,0))]
  ];
  return <section className="rounded-2xl bg-surface p-4 shadow-card-sm sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-1">
      <h2 className="font-display text-lg font-bold">Срочный выкуп <span className="text-sm font-medium text-muted">· за всё время</span></h2>
      {onOpen && <button className="inline-flex min-h-11 items-center gap-1 font-semibold text-blue" onClick={onOpen}>К технике <ArrowRight size={16}/></button>}
    </div>
    <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
      {metrics.map(([label,value])=><div key={label} className="last:col-span-2 sm:last:col-auto"><dt className="text-[13px] text-muted">{label}</dt>
        <dd className="font-display text-lg font-bold tabular-nums">{value}</dd></div>)}
    </dl>
  </section>;
}
type Props={deals:SaleDeal[];start?:number|null;onReset:()=>void;onSign:(id:number)=>void;onView:(id:number)=>void};
export function UrgentSales({deals,start,onReset,onSign,onView}:Props) {
  const [filter,setFilter]=useState<"stock"|"sold"|"cancelled">("stock");
  const [edit,setEdit]=useState<SaleDeal|null|undefined>(undefined);
  const items=deals.filter(d=>d.urgent);
  const groups={stock:items.filter(d=>d.status==="draft"||d.status==="contract"),sold:items.filter(d=>d.status==="signed"),cancelled:items.filter(d=>d.status==="cancelled")};
  const selected=items.find(d=>d.id===start)??edit;
  const close=()=>{setEdit(undefined);onReset()};
  return <>
    <UrgentSummary deals={items}/>
    <section className="rounded-2xl bg-surface p-4 shadow-card-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-0.5">{(["stock","sold","cancelled"] as const).map((k,i)=>
          <button key={k} aria-pressed={filter===k} onClick={()=>setFilter(k)} className={"min-h-11 rounded-full px-2 text-[13px] font-semibold "+(filter===k?"bg-ink text-white":"text-muted")}>
            {["В наличии","Продано","Отмены"][i]} · {groups[k].length}</button>)}</div>
        <button className={primary+" w-full sm:w-auto"} onClick={()=>setEdit(null)}><Plus size={18}/> Добавить технику</button>
      </div>
      {!groups[filter].length && <p className="py-10 text-center text-sm text-muted">{filter==="stock"?"Добавьте скутер для восстановления или сразу оформите продажу.":"За всё время таких сделок нет."}</p>}
      {!!groups[filter].length && <div className="mt-4 hidden grid-cols-[2fr_1fr_1fr_1fr] gap-3 px-2 text-right text-xs font-semibold text-muted md:grid">
        <span className="text-left">Модель и менеджер</span><span>Закуп</span><span>Вложения</span><span>Продажа</span>
      </div>}
      {groups[filter].map(d=><button key={d.id} type="button" onClick={()=>filter==="stock"?setEdit(d):onView(d.id)}
        className="grid w-full grid-cols-3 items-center gap-2 border-b border-border p-2 py-4 text-left text-sm font-semibold tabular-nums last:border-0 hover:bg-surface-soft md:grid-cols-[2fr_1fr_1fr_1fr] md:gap-3 md:text-right">
        <span className="col-span-3 break-words text-left md:col-span-1">{d.modelName}
          <span className="block text-xs font-medium text-muted">№{d.id} · {d.managerName??"Без менеджера"}{d.status==="contract"?" · Договор готов":""}</span></span>
        {[[ "Закуп",money(d.urgentCost??0)],["Вложения",money(invested(d))],["Продажа",d.price?money(d.price):"—"]].map(([label,v])=>
          <span className="break-words" key={label}><span className="block text-xs font-normal text-muted md:hidden">{label}</span>{v}</span>)}
      </button>)}
    </section>
    {selected!==undefined && <UrgentCard initial={selected} close={close} sign={onSign} view={onView}/>}
  </>;
}

function UrgentCard({initial,close,sign,view}:{initial:SaleDeal|null;close:()=>void;sign:(id:number)=>void;view:(id:number)=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [id,setId]=useState(initial?.id);
  const [model,setModel]=useState(initial?.modelName??"");
  const [cost,setCost]=useState(String(initial?.urgentCost??""));
  const [price,setPrice]=useState(String(initial?.price||""));
  const clients=useAllClients();
  const [buyer,setBuyer]=useState(initial?.clientId??null);
  const [manager,setManager]=useState(String(initial?.managerId??""));
  const [parts,setParts]=useState((initial?.investments??[]).map(v=>({name:v.name,amount:String(v.amount)})));
  const [error,setError]=useState("");
  const managers=useSaleManagers();
  const create=useCreateSaleDeal(), patch=usePatchSaleDeal(), contract=useGenerateSaleContract();
  const busy=create.isPending||patch.isPending||contract.isPending;
  useEffect(()=>{const el=dialog.current!;el.showModal();return ()=>el.close()},[]);
  const total=parts.reduce((s,v)=>s+Number(v.amount),0);
  async function save(sell:boolean) {
    if(busy) return;
    if(!model.trim()||!cost||parts.some(v=>!v.name.trim()||!Number(v.amount))) return setError("Укажите модель, закуп и заполните каждое вложение.");
    if(sell && (!Number(price)||!manager)) return setError("Для договора нужны цена продажи и менеджер.");
    setError("");
    try {
      const input={urgent:true,clientId:buyer,manualBuyer:!buyer,modelName:model.trim(),urgentCost:Number(cost),price:Number(price),managerId:Number(manager)||null,
        investments:parts.map(v=>({name:v.name.trim(),amount:Number(v.amount)}))};
      const d=id?await patch.mutateAsync({...input,id}):await create.mutateAsync(input);
      setId(d.id);
      if(sell) await contract.mutateAsync(d.id);
      close();
      if(sell) sign(d.id);
    } catch {setError("Проверьте суммы и доступность менеджера, затем повторите попытку.")}
  }
  return <dialog ref={dialog} onCancel={e=>{e.preventDefault();if(!busy)close()}} aria-labelledby="urgent-title"
    className="fixed inset-0 m-auto max-h-none w-full max-w-[600px] bg-surface text-ink shadow-card-lg backdrop:bg-ink/40 sm:rounded-2xl">
    <form className="flex h-[100dvh] flex-col sm:h-auto sm:max-h-[92dvh]" onSubmit={e=>{e.preventDefault();void save((e.nativeEvent as SubmitEvent).submitter?.getAttribute("value")==="sell")}}>
      <header className="flex items-center justify-between border-b border-border px-5 py-2">
        <h2 id="urgent-title" className="font-display text-lg font-bold">{id?"Срочный выкуп №"+id:"Срочный выкуп"}</h2>
        <button type="button" className="grid size-11 place-items-center" aria-label="Закрыть" disabled={busy} onClick={close}><X size={20}/></button>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-sm font-semibold">
        <label className="block">Модель скутера<input autoFocus required maxLength={120} className={control} value={model} onChange={e=>setModel(e.target.value)}/></label>
        <div className="grid grid-cols-2 gap-3"><label>Закуп, ₽<input className={control} required type="number" inputMode="numeric" min={0} max={100000000} value={cost} onChange={e=>setCost(e.target.value)}/></label>
          <label>Продажа, ₽<input className={control} min={1} max={100000000} type="number" inputMode="numeric" value={price} onChange={e=>setPrice(e.target.value)}/></label></div>
        <label className="block">Менеджер<select className={control} value={manager} onChange={e=>setManager(e.target.value)}>
          <option value="">Выбрать перед продажей</option>{managers.data?.items.filter(m=>m.active).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
        </select></label>
        <fieldset className="min-w-0 border-t border-border pt-3">
          <div className="flex items-center justify-between">Вложения · {money(total)}
            <button type="button" disabled={parts.length>=50} className="inline-flex min-h-11 items-center gap-1 text-blue" onClick={()=>setParts([...parts,{name:"",amount:""}])}><Plus size={16}/>Добавить</button></div>
          {parts.map((v,i)=><div className="mt-2 grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_44px] items-end gap-1.5" key={i}>
            <label>Позиция<input required maxLength={100} className={control} value={v.name} onChange={e=>setParts(parts.map((x,j)=>i===j?{...x,name:e.target.value}:x))}/></label>
            <label>Сумма, ₽<input required type="number" inputMode="numeric" min={1} max={10000000} className={control} value={v.amount} onChange={e=>setParts(parts.map((x,j)=>i===j?{...x,amount:e.target.value}:x))}/></label>
            <button type="button" aria-label={"Удалить вложение "+(i+1)} className="grid h-12 place-items-center text-muted hover:text-red-600" onClick={()=>setParts(parts.filter((_,j)=>i!==j))}><Trash2 size={18}/></button>
          </div>)}
        </fieldset>
        <div className="flex justify-between rounded-xl bg-surface-soft p-3">Себестоимость <strong>{money(total+Number(cost))}</strong></div>
        <label className="block">Покупатель в договоре
          <select className={control} value={buyer??""} onChange={e=>setBuyer(Number(e.target.value)||null)}>
            <option value="">Заполнит от руки</option>
            {clients.map(c=><option key={c.id} value={c.id}>{c.name} · №{c.id}</option>)}
          </select>
        </label>
        <p className="text-[13px] font-normal text-muted">Можно сохранить скутер и добавить вложения позже.</p>
        {id && <button type="button" className="min-h-11 text-blue" onClick={()=>{close();view(id)}}>Открыть сделку №{id}</button>}
      </div>
      <footer className="border-t border-border p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {error && <p className="mb-2 text-sm text-red-600" role="alert">{error}</p>}
        <div className="flex gap-2"><button disabled={busy} className={secondary} type="submit">Сохранить</button>
          <button disabled={busy} value="sell" type="submit" className={primary+" flex-1"}>Оформить продажу</button></div>
      </footer>
    </form>
  </dialog>;
}
