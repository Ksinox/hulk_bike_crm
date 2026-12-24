import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {ChevronDown} from "lucide-react";
import {Switch} from "@/components/ui/switch";
import {api} from "@/lib/api";

type Rule = { id: string; label: string; group: string; required: boolean };
type Changes = Record<string,boolean|null>;
export function StaffApprovals({original, changes, onChange}:{
  original:Record<string,boolean>; changes:Changes; onChange:(v:Changes)=>void;
}) {
  const [open,setOpen]=useState("");
  const q = useQuery({queryKey:["director-policy"], queryFn:()=>api.get<Rule[]>("/api/approvals/policy")});
  if(q.isError)return <button type="button" className="text-accent" onClick={()=>void q.refetch()}>Загрузить правила ещё раз</button>;
  if(!q.data)return <p>Загружаем правила…</p>;
  const value=(k:string)=>k in changes ? changes[k] : original[k];
  function update(id:string, next:boolean|null) {
    const patch={...changes,[id]:next};
    if ((original[id] ?? null) === next) delete patch[id];
    onChange(patch);
  }
  return <>
    <p className="mb-2 text-[13px] leading-snug text-muted">По умолчанию действуют общие правила. Включите запрос, чтобы сотруднику понадобился ваш код или подтверждение. Личное правило имеет приоритет. Исправление выкупа остаётся у директора.</p>
    {[...new Set(q.data.map(r=>r.group))].map(group=>{
      const list=q.data.filter(r=>r.group===group);
      const expanded=open===group;
      const n=list.filter(r=>value(r.id)!=null).length;
      return <div key={group} className="border-t border-border">
        <button type="button" aria-expanded={expanded} className="flex min-h-12 w-full items-center gap-2 text-left text-[14px] font-bold" onClick={()=>setOpen(expanded?"":group)}>
          <span className="flex-1">{group}</span>
          <span className="text-xs font-medium text-muted">{n ? "Личных · "+n : "Общие"}</span>
          <ChevronDown size={16} className={expanded?"rotate-180":""}/>
        </button>
        {expanded && list.map(r=><div key={r.id} className="mb-1 flex items-center gap-3 rounded-xl bg-surface-soft px-3 py-2">
          <div className="min-w-0 flex-1">
            <label htmlFor={"key-"+r.id} className="block cursor-pointer text-sm">{r.label}</label>
            {value(r.id)==null ? <span className="text-xs text-muted">Общее правило · {r.required?"с ключом":"без ключа"}</span> :
              <><span className="block text-xs font-semibold text-blue-700">Личное · {value(r.id)?"с ключом":"без ключа"}</span><button type="button" onClick={()=>update(r.id,null)} className="min-h-11 py-1 text-left text-xs font-semibold text-accent">Вернуть общее правило · {r.required?"с ключом":"без ключа"}</button></>}
          </div>
          <Switch id={"key-"+r.id} checked={value(r.id)??r.required} onChange={v=>update(r.id,v)}/>
        </div>)}
      </div>
    })}
  </>;
}
