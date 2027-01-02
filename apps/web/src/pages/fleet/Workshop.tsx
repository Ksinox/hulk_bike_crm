import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useMe } from "@/lib/api/auth";

type Line = {
  movement:string; shared?:boolean; issuer:string; receiver:string; part:number;
  job:string|null; service:string|null; serviceNumber?:number|null; name:string; status:string; scooter:string; origin:string;
  amount:number; used:number; returned:number; proposed:number|null;
  remaining:number; available:number; free?:number; revision:string;
};
type Policy = "own"|"staff"|"approval";
const modes:Record<Policy,string>={
  own:"Механик в мастерской, директор и администратор",
  staff:"Директор и администратор",
  approval:"Механик подаёт, директор подтверждает",
};
const path="/api/stock/workshop";
export function useWorkshop(){
  const {data:me}=useMe();
  return useQuery({
    queryKey:["stock-workshop",me?.id,me?.role],
    queryFn:()=>api.get<{lines:Line[];mode:Policy;staff:{id:string;name:string}[]}>(path),
    enabled:!!me&&["director","admin","creator","mechanic"].includes(me.role),
    refetchInterval:4000,refetchOnMount:'always',retry:false,
  });
}
export function useStockJobs(){
  return useQuery({queryKey:["stock-jobs"],queryFn:()=>api.get<{id:string;scooter_id:string;name:string;model:string}[]>("/api/stock/jobs"),refetchInterval:30000});
}
const field="min-h-11 w-full min-w-0 rounded-xl border border-current/20 bg-surface px-2";
const btn="min-h-11 rounded-xl bg-surface-soft px-3 text-blue font-bold disabled:opacity-50";
function RecordLine({line:l,mode}:{line:Line;mode:Policy}){
  const me=useMe().data;
  const director=me?.role==="director"||me?.role==="creator";
  const mechanic=me?.role==="mechanic";
  const [amount,quantity]=useState("1"),[job,setJob]=useState("");
  const [error,warn]=useState(""),[busy,wait]=useState(false);
  const jobs=useStockJobs();
  const client=useQueryClient();
  const n=Number(amount),limit=Math.min(l.free??l.available,l.remaining);
  const assigned=!!(l.job||l.service);
  const open=l.service?l.status==="in_work":l.status==="in_progress";
  const valid=Number.isInteger(n)&&n>0&&n<=limit;
  async function send(action:string){
    const value=l.proposed??n;
    if(busy||!window.confirm(l.name+" · "+value+" шт. · "+({use:mechanic&&mode==="approval"?"Отправить директору":"Установлено на скутер",approve:"Подтвердить расход",reject:"Отклонить заявку",return:"Вернуть на "+l.origin} as Record<string,string>)[action]+"?"))return;
    wait(true);warn("");
    try{
      await api.post(path+"/action",{token:crypto.randomUUID(),movement:l.movement,amount:value,action,revision:l.revision,
        ...(!assigned&&job&&action==="use"?{job:Number(job)}:{})});
      quantity("1");
      await Promise.all(["stock-workshop","stock","stock-tasks","stock-repair","hb-movements","hb-availability"].map(key=>client.invalidateQueries({queryKey:[key]})));
    }catch(e){warn(e instanceof Error?e.message:"Обновите список перед повтором");}
    finally{wait(false)}
  }
  return <article className="min-w-0 space-y-1 break-words border-b border-current/10 py-3">
    <strong className="text-base">{l.name}</strong>
    <p>{l.service?"Обслуживание №"+(l.serviceNumber??l.service)+(l.scooter?" · "+l.scooter:""):l.job?"Ремонт №"+l.job+" · "+l.scooter:"Без привязки к ремонту"}</p>
    <p className="text-muted">{l.origin} → Мастерская · выдал {l.issuer}{!l.shared&&", получил "+l.receiver}</p>
    <dl className="grid grid-cols-2 gap-3 rounded-xl bg-surface-soft p-3 sm:grid-cols-4">
      {[["Выдано",l.amount],["Установлено",l.used],["Возвращено",l.returned],["В выдаче",l.remaining]].map(([label,qty])=>
        <div key={label}><dt className="text-sm text-muted">{label}</dt><dd className="text-lg font-bold tabular-nums">{qty}</dd></div>)}
    </dl>
    <p>{l.free==null?'Всего в мастерской':'Свободно в мастерской'} · {l.free??l.available} шт.</p>
    {l.proposed?<div className="flex flex-wrap items-center gap-2">
      Ждёт решения · {l.proposed} шт.
      {director&&<><button className={btn} disabled={busy||!open} onClick={()=>send("approve")}>Подтвердить расход</button>
      <button className={btn} disabled={busy} onClick={()=>send("reject")}>Отклонить</button></>}
    </div>:limit>0&&<details>
      <summary className="cursor-pointer py-3 font-semibold text-blue">Расход и возврат</summary>
      <div className="flex flex-wrap items-end gap-2">
        <label className="w-24">Шт.<input className={field} value={amount} min={1} max={limit} type="number" onChange={e=>quantity(e.target.value)}/></label>
        {!assigned&&<label className="min-w-0 max-w-full">Ремонт<select className={field} value={job} onChange={e=>setJob(e.target.value)}>
          <option value="">Выберите ремонт</option>
          {jobs.data?.map(j=><option key={j.id} value={j.id}>№{j.id} · {j.name} {j.model}</option>)}
        </select></label>}
        {(!mechanic||mode!=="staff")&&(!assigned||open)&&
          <button className={btn} disabled={busy||!valid||!(assigned||job)} onClick={()=>send("use")}>{mechanic&&mode==="approval"?"Директору на согласование":"Установлено на скутер"}</button>}
        <button className={btn} disabled={busy||!valid} onClick={()=>send("return")}>Вернуть на {l.origin}</button>
      </div>
    </details>}
    {error&&<p role="alert" className="text-red-600">{error}</p>}
  </article>
}
export function Workshop({job,expanded}:{job?:number;expanded?:boolean}){
  const me=useMe().data;
  const {data,isError,refetch,isFetchedAfterMount}=useWorkshop();
  const [error,warn]=useState("");
  const [search,find]=useState("");
  if(expanded&&!isFetchedAfterMount&&!isError)return <p role="status">Обновляем выдачи…</p>;
  if(!data||isError)return !job&&isError?<button className={btn} onClick={()=>refetch()}>Повторить загрузку мастерской</button>:expanded?<p role="status">Получаем выдачи…</p>:null;
  const rows=data.lines.filter(l=>(!job||Number(l.job)===job)&&[l.name,l.issuer,l.receiver,l.job,l.serviceNumber??l.service,l.scooter].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  if(job&&!data.lines.some(l=>Number(l.job)===job))return null;
  const body=<>
    {!job&&<input className={field} type="search" aria-label="Поиск по выдачам" placeholder="Товар, сотрудник или ремонт" value={search} onChange={e=>find(e.target.value)}/>}
    {!job&&(me?.role==="director"||me?.role==="creator")&&<label className="mt-2 block">Кто подтверждает расход
      <select className={field} value={data.mode} onChange={async e=>{
        try{await api.post(path+"/policy",{mode:e.target.value});warn("");await refetch();}
        catch{warn("Не удалось сохранить режим")}
      }}>{Object.entries(modes).map(([v,t])=><option value={v} key={v}>{t}</option>)}</select>
    </label>}
    {error&&<p role="alert">{error}</p>}
    {rows.map(l=><RecordLine key={l.movement} line={l} mode={data.mode}/>)}
    {!rows.length&&<p>{search?"Ничего не найдено":"Выдач пока нет"}</p>}
  </>;
  if(expanded)return <div className="hb-dispatch">{body}</div>;
  return <details className="my-2 min-w-0 rounded-xl bg-surface px-3 py-1 text-sm text-ink">
    <summary className="cursor-pointer py-3 font-bold text-blue">{job?"Детали ремонта":"Выдачи, расход и возврат"} · {rows.length}</summary>
    {body}
  </details>
}
