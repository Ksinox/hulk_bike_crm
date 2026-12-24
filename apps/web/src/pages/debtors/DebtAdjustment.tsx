import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {ChevronRight,SlidersHorizontal,X} from "lucide-react";
import {api} from "@/lib/api";
import {useMe} from "@/lib/api/auth";
import {useApiClients} from "@/lib/api/clients";
import {useDebtAggregate} from "@/lib/api/debt";
import {toast} from "@/lib/toast";
import {money,num} from "./account";

export function AdjustmentButton({rentalId}:{rentalId?:number}){
  const [open,setOpen]=useState(false);
  const me=useMe().data;
  if(!me||!["admin","director","creator"].includes(me.role))return null;
  const title=rentalId?"Изменить долг и штраф":"Корректировка долга по действующей аренде";
  return <>
    <button className="db-btn" type="button" onClick={()=>setOpen(true)} title={title} aria-label={title}>
      <SlidersHorizontal size={17}/><span className={rentalId?"":"hidden lg:inline"}>{rentalId?title:"Изменить долг"}</span>
    </button>
    {open&&createPortal(<AdjustmentDialog id={rentalId} close={()=>setOpen(false)}/>,document.body)}
  </>;
}
function AdjustmentDialog({id,close}:{id?:number;close:()=>void}){
  const [rid,setRid]=useState(id);
  const [name,setName]=useState("");
  const [busy,setBusy]=useState(false);
  const root=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const previous=document.activeElement;
    root.current?.focus();
    const key=(e:KeyboardEvent)=>{
      if(!root.current?.contains(document.activeElement))return;
      if(e.key==="Escape"){e.stopImmediatePropagation();if(!busy)close()}
      if(e.key==="Tab"){
        const controls=root.current.querySelectorAll<HTMLElement>("button:not(:disabled),input,textarea");
        const first=controls[0],last=controls[controls.length-1];
        if(e.shiftKey && first===document.activeElement){e.preventDefault();last?.focus()}
        if(!e.shiftKey && last===document.activeElement){e.preventDefault();first?.focus()}
      }
    };
    window.addEventListener("keydown",key,true);
    return ()=>{window.removeEventListener("keydown",key,true);if(previous instanceof HTMLElement)previous.focus()};
  },[busy,close]);
  return <div className="fixed inset-0 z-[160] flex items-end justify-center bg-slate-950/35 sm:items-center sm:p-4">
    <div role="dialog" aria-modal="true" tabIndex={-1} aria-label="Долг и штраф" ref={root}
      className="max-h-[92dvh] w-full max-w-[490px] overflow-y-auto overscroll-contain rounded-t-3xl bg-surface p-5 pb-[calc(20px+env(safe-area-inset-bottom))] text-ink shadow-xl outline-none sm:rounded-3xl">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div><h2 className="text-xl font-bold">{rid?"Долг и штраф":"Долги по активным арендам"}</h2>
          {rid&&<p className="mt-1 text-sm text-muted">Аренда {num(rid)} {name}</p>}</div>
        <button type="button" disabled={busy} className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-soft" aria-label="Закрыть" onClick={close}><X size={18}/></button>
      </div>
      {rid?<Change rid={rid} close={close} busy={busy} setBusy={setBusy}/>:<Chooser pick={(id,label)=>{setRid(id);setName("· "+label)}}/>}
    </div>
  </div>;
}
function Chooser({pick}:{pick:(id:number,name:string)=>void}){
  const clients=useApiClients(), debts=useDebtAggregate();
  const [q,setQ]=useState("");
  const names=new Map(clients.data?.map(c=>[c.id,c.name]));
  const rows=debts.data?.filter(d=>d.overdueBalance+d.manualBalance>0&&
    [names.get(d.clientId),num(d.rentalId)].join(" ").toLowerCase().includes(q.trim().toLowerCase()));
  if(debts.isError||clients.isError)return <p>Не удалось загрузить список аренд.</p>;
  return <><input className="h-11 w-full rounded-xl bg-surface-soft px-3 text-base" aria-label="Поиск аренды" placeholder="Клиент или номер аренды" value={q} onChange={e=>setQ(e.target.value)}/>
    {!rows?.length&&<p className="mt-4 text-sm text-muted">{!rows?"Загружаем…":q?"Ничего не найдено":"Нет долгов по активным арендам"}</p>}
    {rows?.map(d=><button key={d.rentalId} onClick={()=>pick(d.rentalId,names.get(d.clientId)??"")} className="flex w-full items-center gap-2 border-b border-border py-3 text-left text-sm">
      <span className="flex-1">{names.get(d.clientId)}<span className="block text-xs text-muted">Аренда {num(d.rentalId)}</span></span>
      <b>{money(d.overdueBalance+d.manualBalance)}</b><ChevronRight size={16}/></button>)}</>;
}
type State={rent:number;fine:number;daily:number;credit:number;days:number;fixedRent:number;asOf:string;end:string;lastId:number};
function Change({rid,close,busy,setBusy}:{rid:number;close:()=>void;busy:boolean;setBusy:(b:boolean)=>void}){
  const path="/api/debtors/rentals/"+rid+"/adjustment";
  const qc=useQueryClient();
  const query=useQuery({queryKey:["adjustment",rid],queryFn:()=>api.get<State>(path),gcTime:0,refetchOnWindowFocus:false,retry:false});
  const [values,set]=useState<Partial<Record<"rent"|"fine",string>>>({});
  const [reason,write]=useState("");
  const [error,warn]=useState("");
  const [confirm,review]=useState(false);
  const s=query.data;
  if(!s)return <p>{query.isError?"Проверьте статус аренды и повторите попытку.":"Загружаем остаток…"}</p>;
  const rent=Number(values.rent??s.rent),fine=Number(values.fine??s.fine);
  const days=s.daily?Math.min(s.days,Math.max(0,Math.floor((s.rent-rent-s.fixedRent+s.credit)/s.daily))):0;
  const valid=values.rent!==""&&values.fine!==""&&reason.trim().length>=3&&(rent!==s.rent||fine!==s.fine);
  const save=async()=>{
    if(!valid||busy)return;
    if(!confirm){review(true);return}
    setBusy(true);warn("");
    try{
      await api.post(path,{before:s,rent,fine,reason:reason.trim()});
      void qc.invalidateQueries();
      toast.success("Долг скорректирован","Изменение записано в журнал");
      close();
    }catch{warn("Изменения не сохранены. Проверьте согласование и текущий остаток перед повтором.");review(false)}
    finally{setBusy(false)}
  };
  return <div className="space-y-4 text-sm">
    <div className="grid grid-cols-2 gap-3">{(["rent","fine"] as const).map(k=><label key={k} className="min-w-0 font-semibold">
      {k==="rent"?"Долг по аренде":"Штраф"}, ₽
      <span className="my-1 block font-normal text-muted">Сейчас {money(s[k])}</span>
      <input inputMode="numeric" aria-label={k==="rent"?"Долг по аренде":"Штраф"} readOnly={confirm} value={values[k]??s[k]} onChange={e=>{
        if(/^\d{0,8}$/.test(e.target.value))set({...values,[k]:e.target.value})}}
        className="h-12 w-full rounded-xl border border-border px-3 text-lg tabular-nums focus:border-blue-500"/>
    </label>)}</div>
    <label className="block font-semibold">Причина изменения
      <textarea className="mt-1 block min-h-20 w-full rounded-xl border border-border p-3 text-base font-normal" value={reason} maxLength={300} readOnly={confirm} onChange={e=>write(e.target.value)} placeholder="Что согласовали с клиентом"/>
    </label>
    <div className="rounded-2xl bg-surface-soft p-3" aria-live="polite">
      <div className="flex flex-wrap justify-between gap-1"><span>Аренда и штраф</span><strong>{money(s.rent+s.fine)} → {money(rent+fine)}</strong></div>
      {days>0&&<p className="mt-1">Срок аренды сдвинется на {days} дн.</p>}
      <p className="mt-1 text-[13px] text-muted">Поступления, паркинг и ущерб останутся без изменений.</p>
    </div>
    {error&&<p role="alert" className="text-red-600">{error}</p>}
    <div className="flex gap-2">{confirm&&<button disabled={busy} className="min-h-12 rounded-xl bg-surface-soft px-4" onClick={()=>review(false)}>Назад</button>}
      <button disabled={!valid||busy} onClick={save} className="min-h-12 flex-1 rounded-xl bg-blue-600 px-2 font-semibold text-white disabled:opacity-45">
        {busy?"Сохраняем…":confirm?"Подтвердить изменение":"Проверить изменения"}
      </button></div>
  </div>;
}
