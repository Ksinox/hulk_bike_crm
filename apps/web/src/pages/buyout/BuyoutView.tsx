import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {Check, SlidersHorizontal, X} from "lucide-react";
import {useMe} from "@/lib/api/auth";
import {api} from "@/lib/api";
import "./buyoutView.css";

export type Layout={priority:"due"|"balance"|"history";compensation:"separate"|"next";scheduleOrder:"nearest"|"chronological"};
const defaults:Layout={priority:"due",compensation:"separate",scheduleOrder:"nearest"};
const route="/api/buyout/layout";
export function useBuyoutView(){
  const {data:me}=useMe();
  const client=useQueryClient();
  const queryKey=["buyout-layout",me?.id];
  const query=useQuery({queryKey,queryFn:()=>api.get<Layout>(route),enabled:!!me,staleTime:60000});
  const save=useMutation({mutationFn:(v:Layout)=>api.put<Layout>(route,v),
    onSuccess:async data=>{await client.cancelQueries({queryKey});client.setQueryData(queryKey,data)}});
  return {query,layout:query.data??defaults,save,director:me?.role==="director"};
}

export function ViewButton({compact=false}:{compact?:boolean}){
  const [open,setOpen]=useState(false);
  return <><button type="button" className={compact?"bo-tool bv-compact":"bv-open"} aria-label="Настройки вида" title="Настройки вида" onClick={()=>setOpen(true)}>
    <SlidersHorizontal size={18}/>{!compact&&<span>Вид</span>}
  </button>{open&&<Preferences close={()=>setOpen(false)}/>}</>;
}
function Preferences({close}:{close:()=>void}){
  const {layout,query,save,director}=useBuyoutView();
  const ref=useRef<HTMLDialogElement>(null);
  const [draft,setDraft]=useState<Layout|null>(null);
  const value=draft??layout;
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close()},[]);
  return createPortal(<dialog className="bv-settings" ref={ref} aria-labelledby="bv-title"
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();if(!save.isPending)close()}}>
    <header><div><h2 id="bv-title" tabIndex={-1} autoFocus>Вид выкупа</h2><small>Только для вашего профиля</small></div>
      <button aria-label="Закрыть" onClick={close} disabled={save.isPending}><X size={20}/></button></header>
    <div className="bv-scroll">
      {query.isError?<button onClick={()=>void query.refetch()}>Загрузить настройки ещё раз</button>:query.isPending?"Загружаем настройки…":<>
      <h3>Что показывать первым</h3>
      <div className="bv-priorities">{([["due","К оплате","Ближайший взнос","3 960 ₽","12 ноября"],["balance","Остаток","Осталось выплатить","23 760 ₽","из 95 040 ₽"],["history","Поступления","Последний платёж","+3 960 ₽","5 ноября · перевод"]] as const).map(([id,title,label,sum,note])=>
        <button key={id} type="button" aria-pressed={value.priority===id} onClick={()=>setDraft({...value,priority:id})}>
          <div className="bv-mini"><span>{label}</span><b>{sum}</b><span>{note}</span></div>
          <strong><i><Check size={13}/></i>{title}</strong>
        </button>)}</div>
      <p>Просрочка видна при любом выборе.</p>
      <h3 id="bv-order-title">Порядок в графике</h3>
      <div className="bv-order" role="group" aria-labelledby="bv-order-title">
        {(["nearest","chronological"] as const).map(order=>
          <button type="button" key={order} aria-pressed={value.scheduleOrder===order}
            onClick={()=>setDraft({...value,scheduleOrder:order})}>
            {order==="nearest"?"С ближайшего":"С первого"}
          </button>)}
      </div>
      <div className="bv-example" aria-live="polite">
        {(value.scheduleOrder==="nearest"
          ? [["12 ноя","К оплате"],["19 ноя","Далее"],["5 ноя","Оплачено"]]
          : [["5 ноя","Оплачено"],["12 ноя","К оплате"],["19 ноя","Далее"]]
        ).map(([day,status])=><div key={day} data-state={status}><b>{day}</b>{status}</div>)}
      </div>
      <p>{value.scheduleOrder==="nearest"?"Сначала просрочка и ближайшие взносы. Внизу — оплаченные, от новых к старым.":"Все взносы по датам, начиная с первоначального."}</p>
      {director&&<><h3>Как начислять ущерб</h3>
        <p>Пример с компенсацией 5 000 ₽. Дату можно изменить в каждом акте.</p>
        <div className="bv-options">{(["separate","next"] as const).map(id=>
          <button type="button" key={id} aria-pressed={value.compensation===id} onClick={()=>setDraft({...value,compensation:id})}>
            <strong><i><Check size={13}/></i>{id==="separate"?"Отдельной датой":"К ближайшему взносу"}</strong>
            <div className="bv-lines">
              {id==="separate"?<><div>8 ноя · Ущерб<b>5 000 ₽</b></div><div>12 ноя · Взнос<b>3 960 ₽</b></div></>:
                <><div>12 ноя · Вместе<b>8 960 ₽</b></div><span>3 960 ₽ + 5 000 ₽ ущерба</span></>}
            </div>
          </button>)}</div>
        <p>Только для новых актов. Старые графики не изменятся.</p></>}
      </>}
      {save.isError&&<p role="alert">Настройки не сохранены. Повторите попытку.</p>}
    </div>
    <footer><button disabled={save.isPending} onClick={close}>Отмена</button>
    <button disabled={save.isPending||!query.data} onClick={()=>save.mutate(value,{onSuccess:close})}>{save.isPending?"Сохраняем…":"Сохранить вид"}</button></footer>
  </dialog>,document.body);
}