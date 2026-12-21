import { useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { Check, RotateCcw } from "lucide-react";
import { api } from "@/lib/api";
import { useMe } from "@/lib/api/auth";
import { FinanceDialog } from "./FinanceDialog";
import { OverviewTotals, type Figures } from "./OverviewTotals";
import { views, blocks, defaultLayout, type View, type Layout } from "./overviewLayout";

const route = "/api/finance/overview-layout";
export function useOverviewLayout() {
  const me = useMe().data;
  const id = me?.id;
  const defaults = defaultLayout(me?.role);
  const client = useQueryClient();
  const queryKey = ["finance-overview-layout",id];
  const query = useQuery({queryKey, queryFn:()=>api.get<Layout>(route), enabled:!!id, retry:1});
  const save = useMutation({
    mutationFn:(layout:Layout)=>api.put<Layout>(route,layout),
    onSuccess:async layout=>{
      await client.cancelQueries({queryKey});
      client.setQueryData(queryKey,layout);
    },
  });
  return {query, save, defaults};
}

function Sample({view}:{view:View}) {
  const green="#00a77b",red="#eb637e",navy="#233963";
  const bar=(x:number,y:number,w:number,h:number,c:string)=><rect x={x} y={y} width={w} height={h} rx={Math.min(5,h/2)} fill={c}/>;
  return <svg viewBox="0 0 124 44" aria-hidden="true">
    {view==="summary"&&<>{bar(4,4,43,36,navy)}{bar(11,19,28,5,"white")}{bar(56,12,56,5,green)}{bar(56,27,42,5,red)}</>}
    {view==="classic"&&[green,red,"white"].map((c,i)=><g key={c} transform={"translate("+ (i*40+4) +" 5)"}>
      {bar(0,0,35,34,i===2?green:"#e5ebf5")}{bar(6,8,11,3,c)}{bar(6,17,23,5,i===2?"white":navy)}</g>)}
  </svg>;
}

export function OverviewSettings({data,onClose,settings}:{data:Figures;onClose:()=>void;settings:ReturnType<typeof useOverviewLayout>}) {
  const {query,save,defaults}=settings;
  const [draft,setDraft] = useState<Layout>();
  const layout = draft ?? query.data ?? defaults;
  return <FinanceDialog title="Вид обзора" onClose={()=>{if(!save.isPending) onClose()}}>
    <div className="fv-options">
      {!query.data ? query.isError ? <button className="fd-back" onClick={()=>query.refetch()}>Загрузить настройки ещё раз</button> : <p>Загружаем настройки…</p> :
      <fieldset disabled={save.isPending}>
        <div className="fv-preview fd" ref={el=>{if(el) el.inert=true}}><OverviewTotals data={data} view={layout.view} onOpen={()=>{}}/></div>
        <div className="fv-picker" role="group" aria-label="Вид итогов за период">
          {(Object.keys(views) as View[]).map(id=><button key={id} aria-pressed={layout.view===id} data-view={id}
             onClick={()=>setDraft({...layout,view:id})}>
            <Sample view={id}/>{views[id]}{layout.view===id&&<Check size={16}/>}
          </button>)}
        </div>
        <h3>Показывать в обзоре</h3>
        <div className="fv-switches">
          {(Object.keys(blocks) as (keyof typeof blocks)[]).map(id=>
            <button role="switch" key={id} aria-checked={layout[id]} data-block={id}
              onClick={()=>setDraft({...layout,[id]:!layout[id]})}>{blocks[id]}<i/></button>)}
        </div>
        <p>Только для вашего профиля. Скрытые блоки по-прежнему доступны в разделах финансов.</p>
      </fieldset>}
    </div>
    <footer className="fv-save">
      {save.isError&&<span role="alert">Настройки не сохранены. Попробуйте ещё раз.</span>}
      <button disabled={!query.data||save.isPending} onClick={()=>setDraft(defaults)}><RotateCcw size={16}/>По умолчанию</button>
      <button disabled={!query.data||save.isPending} className="fd-primary" onClick={()=>save.mutate(layout,{onSuccess:onClose})}>{save.isPending?"Сохраняем…":"Сохранить"}</button>
    </footer>
  </FinanceDialog>;
}
