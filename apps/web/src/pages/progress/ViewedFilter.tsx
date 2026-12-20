import {CheckCheck} from "lucide-react";
import type {ViewFilter} from "./useProgressSeen";

export function ViewedFilter({value,change,fresh,total,all}:{value:ViewFilter;change:(v:ViewFilter)=>void;fresh:number;total:number;all:()=>void}){
  return <div className="space-y-1.5">
    <div role="group" aria-label="Просмотр" className="flex items-stretch gap-0.5 rounded-xl bg-surface-soft p-1">
      {(["all","new","seen"] as const).map((id,i)=><button type="button" key={id} aria-pressed={id===value} data-view={id}
        className="min-h-10 grow rounded-[10px] px-1 text-[13px] font-semibold text-muted aria-pressed:bg-white aria-pressed:text-blue-700 aria-pressed:shadow-sm"
        onClick={()=>change(id)}>{["Все","Новые","Просмотренные"][i]}{id==="new"&&fresh>0?" "+fresh:""}</button>)}
    </div>
    {fresh>0?<button type="button" className="flex min-h-9 items-center gap-1.5 rounded-xl px-1.5 text-[13px] font-semibold text-blue-700 hover:bg-blue-50" onClick={all}>
      <CheckCheck size={17}/>Отметить все просмотренными</button>:
      <div role="status" className="flex min-h-9 items-center gap-2 pl-2 text-[13px] text-green-ink"><CheckCheck size={17}/>Просмотрено {total} из {total}</div>}
  </div>
}
