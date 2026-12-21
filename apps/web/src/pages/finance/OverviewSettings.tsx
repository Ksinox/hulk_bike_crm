import { useState } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { Check, RotateCcw } from "lucide-react";
import { api } from "@/lib/api";
import { useMe } from "@/lib/api/auth";
import { FinanceDialog } from "./FinanceDialog";
import { OverviewTotals, type Figures } from "./OverviewTotals";
import { views, blocks, initialLayout, type View, type Layout } from "./overviewLayout";

const route = "/api/finance/overview-layout";
export function useOverviewLayout() {
  const id = useMe().data?.id;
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
  return {query, save};
}

function Sample({view}:{view:View}) {
  const green="#00a77b",red="#eb637e",navy="#233963",grey="#ccd6e8";
  const bar=(x:number,y:number,w:number,h:number,c:string)=><rect x={x} y={y} width={w} height={h} rx={Math.min(5,h/2)} fill={c}/>;
  return <svg viewBox="0 0 124 44" aria-hidden="true">
    {view==="summary"&&<>{bar(4,4,43,36,navy)}{bar(11,19,28,5,"white")}{bar(56,12,56,5,green)}{bar(56,27,42,5,red)}</>}
    {view==="classic"&&[green,red,"white"].map((c,i)=><g key={c} transform={"translate("+ (i*40+4) +" 5)"}>
      {bar(0,0,35,34,i===2?green:"#e5ebf5")}{bar(6,8,11,3,c)}{bar(6,17,23,5,i===2?"white":navy)}</g>)}
    {view==="compact"&&<>{bar(2,9,120,26,"#e8eef8")}{bar(9,19,25,6,green)}{bar(49,19,25,6,red)}{bar(90,19,25,6,navy)}<path d="M37 22h8m32 -2h9m-9 4h9" stroke={navy} strokeWidth="2"/></>}
    {view==="rings"&&<><circle cx="23" cy="22" r="17" fill="none" stroke={green} strokeWidth="5"/><circle cx="23" cy="22" r="10" strokeDasharray="43 24" fill="none" stroke={red} strokeWidth="4"/>{bar(50,13,26,4,green)}{bar(50,27,26,4,red)}{bar(84,17,36,10,navy)}</>}
    {view==="flow"&&<>{bar(4,9,26,6,green)}<path fill="#8adfcf" d="M32 9 Q58 9 82 22V31Q58 22 32 22Z"/><path fill="#f3a5b4" d="M32 25 Q58 25 82 34V40Q58 34 32 34Z"/>{bar(85,26,30,6,red)}</>}
    {view==="trend"&&<>{bar(3,3,118,38,"#080f1c")}{bar(10,11,26,4,"#fff")}{bar(10,20,19,3,"#69f5e1")}
      <path d="M44 32C59 32 51 24 65 24S69 11 84 11" fill="none" stroke="#ff9aab" strokeWidth="2"/>
      <path d="M44 32C65 32 68 20 84 20" fill="none" stroke="#60ffcf" strokeWidth="2"/>
      {bar(91,9,23,10,"#19504e")}{bar(91,23,23,10,"#5a344d")}</>}
    {view==="receipt"&&<>{[8,19,30].map(y=><g key={y}>{bar(6,y,23,4,grey)}{bar(38,y,23,4,navy)}</g>)}<path d="M70 4v36" stroke={grey} strokeDasharray="3 2" strokeWidth="2"/>{bar(78,5,42,34,"#c9f5e6")}{bar(85,19,28,6,green)}</>}
    {view==="scale"&&<>{bar(5,9,32,5,navy)}{bar(88,9,31,5,navy)}{Array.from({length:23},(_,i)=><rect key={i} x={5+i*5} y={19} width="3.5" height="16" rx="1.5" fill={i<14?green:red}/>)}</>}
  </svg>;
}

export function OverviewSettings({data,onClose,settings}:{data:Figures;onClose:()=>void;settings:ReturnType<typeof useOverviewLayout>}) {
  const {query,save}=settings;
  const [draft,setDraft] = useState<Layout>();
  const layout = draft ?? query.data ?? initialLayout;
  return <FinanceDialog title="Вид обзора" onClose={()=>{if(!save.isPending) onClose()}}>
    <div className="fv-options">
      {!query.data ? query.isError ? <button className="fd-back" onClick={()=>query.refetch()}>Загрузить настройки ещё раз</button> : <p>Загружаем настройки…</p> :
      <fieldset disabled={save.isPending}>
        <div className="fv-preview fd" ref={el=>{if(el) el.inert=true}}><OverviewTotals data={data} view={layout.view} onOpen={()=>{}}/></div>
        <div className="fv-picker" role="group" aria-label="Вид итогов за период">
          {(Object.keys(views) as View[]).map(id=><button key={id} aria-pressed={layout.view===id} data-view={id}
             onClick={e=>{
               setDraft({...layout,view:id});
               const scroller=e.currentTarget.closest(".fv-options");
               if (scroller && scroller.scrollTop>0 && e.detail>0) scroller.scrollTo({top:0});
             }}>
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
      <button disabled={!query.data||save.isPending} onClick={()=>setDraft(initialLayout)}><RotateCcw size={16}/>По умолчанию</button>
      <button disabled={!query.data||save.isPending} className="fd-primary" onClick={()=>save.mutate(layout,{onSuccess:onClose})}>{save.isPending?"Сохраняем…":"Сохранить"}</button>
    </footer>
  </FinanceDialog>;
}
