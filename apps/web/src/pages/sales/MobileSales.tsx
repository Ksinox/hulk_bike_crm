import { useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, ArrowRight, BarChart3, CalendarDays, ChevronDown, ChevronRight, Ellipsis, FilePenLine, FileCheck2, Plus, Users, X, Zap } from "lucide-react";
import { ApplicationsButton } from "@/pages/applications/ApplicationsPanel";
import { SensitiveToggle } from "@/components/Sensitive";
import { BottomTabs } from "@/mobile/BottomTabs";
import type { SaleDeal, SaleManager } from "@/lib/api/sales";
import { fmt, plural, soldIn, ruDateShort, type Range, type Totals, type Point } from "./salesUtils";
import { useSaleAccess, useSaleMasked } from "./SalesAccess";
import "./mobileSales.css";

type Tab="overview"|"stock"|"deals"|"urgent"|"managers";
type NavProps={tab:Tab;change:(tab:Tab)=>void;stock:number;sell:()=>void;hidden:boolean};
export function MobileSalesNav({tab,change,stock,sell,hidden}:NavProps) {
  const menu=useRef<HTMLDialogElement>(null);
  function open(t:Tab){
    menu.current?.close();change(t);
    const container=menu.current?.closest("main")?.parentElement?.closest("main");
    container?.scrollTo(0,0);
  }
  return <>
    <nav className="ms-nav" aria-label="Разделы продаж">
      <button aria-pressed={tab==="overview"} onClick={()=>open("overview")}>Обзор</button>
      <button aria-label="В продаже" aria-pressed={tab==="stock"} onClick={()=>open("stock")}>В продаже <span>{stock}</span></button>
      <button aria-pressed={tab==="deals"} onClick={()=>open("deals")}>Сделки</button>
      <button aria-label="Ещё разделы продаж" aria-pressed={tab==="managers"||tab==="urgent"} onClick={()=>menu.current?.showModal()}><Ellipsis size={22}/></button>
    </nav>
    <dialog className="ms-menu" ref={menu} aria-label="Другие разделы продаж" onClick={e=>{if(e.target===menu.current)e.currentTarget.close()}}>
      <div>
        <header><h2>Продажи</h2><button aria-label="Закрыть" onClick={()=>menu.current?.close()}><X size={20}/></button></header>
        <button onClick={()=>open("urgent")}><Zap/>Срочный выкуп<ChevronRight/></button>
        <button onClick={()=>open("managers")}><Users/>Менеджеры<ChevronRight/></button>
        <div className="ms-sensitive" onClickCapture={()=>menu.current?.close()}><SensitiveToggle/></div>
      </div>
    </dialog>
    {!hidden && tab!=="urgent" && tab!=="managers" && <BottomTabs phone>
      <div className="ms-actions"><ApplicationsButton purpose="sale" className="ms-inbox"/>
        <button className="ms-sell" data-tour="fab" onClick={sell}><Plus size={19}/>Новая продажа</button>
      </div>
    </BottomTabs>}
  </>;
}

type HomeProps={
  picker:ReactNode;
  data:Totals;points:Point[];range:Range;managers:SaleManager[];managerId:number|null;onManager:(id:number|null)=>void;
  period:ReactNode;deals:SaleDeal[];resume:(d:SaleDeal)=>void;open:(id:number)=>void;more:()=>void;
  report:boolean;toggle:()=>void;stock:()=>void;units:number;
}
export function MobileSalesHome({picker,data,points,range,managers,managerId,onManager,period,deals,resume,open,more,report,toggle,stock,units}:HomeProps){
  const [filter,setFilter]=useState(false);
  const allow=useSaleAccess(),masked=useSaleMasked("showProfit");
  const pending=deals.filter(d=>(d.status==="draft"||d.status==="contract")&&(!managerId||d.managerId===managerId))
    .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
  const manager=managers.find(m=>m.id===managerId);
  let sum=0;
  const running=points.map(p=>sum+=p.revenue);
  const line=running.map((v,i)=>"H"+((i+1)*128/running.length).toFixed(2)+"V"+(58-53*v/(data.revenue||1)).toFixed(2)).join("");
  const date=(d:Date)=>d.toLocaleDateString("ru-RU",{day:"numeric",month:"short",...(range.from.getFullYear()===range.to.getFullYear()?{}:{year:"2-digit"})}).replace(/\./g,"");
  const first=date(range.from);
  const last=date(range.to);
  const rangeText=first===last?first:first+" – "+last;
  return <div className="ms-home">
    <section className="ms-balance">
      <div className="ms-row">
        <h2>Выручка</h2>
        <button aria-expanded={filter} onClick={()=>setFilter(!filter)}><CalendarDays size={16}/>{rangeText}<ChevronDown size={16}/></button>
      </div>
      <button className="ms-revenue" onClick={toggle} aria-label="Динамика продаж">
        <strong>{fmt(data.revenue)} ₽</strong>
        {!!data.revenue && <svg viewBox="0 0 135 66" aria-hidden="true">
          <defs><linearGradient id="sales-area" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="white" stopOpacity=".33"/><stop offset="1" stopColor="white" stopOpacity="0"/>
          </linearGradient></defs>
          <path d={"M1 58"+line+"V66H1Z"} fill="url(#sales-area)"/>
          <path d={"M1 58"+line} stroke="white" strokeWidth="2.6" strokeLinejoin="round" fill="none"/>
          <circle cx="128" cy="5" r="4" fill="white"/>
        </svg>}
      </button>
      <div className="ms-stats">
        <span>Продано<b>{data.units} {plural(data.units,["скутер","скутера","скутеров"])}</b></span>
        <span>Средний чек<b>{data.units?fmt(data.avgCheck)+" ₽":"—"}</b></span>
      </div>
      {allow&&!masked && <div className="ms-stats">
        <span>Прибыль<b>{fmt(data.profit)} ₽</b></span><span>Маржа<b>{data.marginPct}%</b></span>
      </div>}
      <div className="ms-links">
        <button onClick={()=>setFilter(!filter)} aria-expanded={filter}><Users size={16}/><span>{manager?.name??"Все менеджеры"}</span><ChevronDown size={14}/></button>
        <button onClick={toggle} aria-expanded={report}><BarChart3 size={16}/>{report?"Свернуть":"Аналитика"}</button>
      </div>
    </section>
    {picker}
    {filter&&<section className="ms-filter">
      <div className="ms-row"><h3>Период и менеджер</h3><button onClick={()=>setFilter(false)}>Готово</button></div>
      {period}
      <select aria-label="Менеджер" value={managerId??""} onChange={e=>onManager(Number(e.target.value)||null)}>
        <option value="">Все менеджеры</option>
        {managers.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
    </section>}
    {!report && <>
      <div className="ms-row ms-title">
        <h3>В работе <span>{pending.length}</span></h3>
        <button onClick={more}>Все сделки <ArrowRight size={16}/></button>
      </div>
      {pending.length?<div className="ms-queue">
        {pending.slice(0,3).map(d=>{
          const contract=d.status==="contract",Icon=contract?FileCheck2:FilePenLine;
          const missing=!d.clientId&&!d.manualBuyer;
          const start=d.urgent&&!d.price;
          return <button key={d.id} onClick={()=>resume(d)}>
            <span className={contract?"ready":""}><Icon size={20}/></span>
            <span><b>{d.scooterName||d.modelName||"Продажа"} · №{d.id}</b>
              <small>{contract?"Принять оплату":start?"Срочный выкуп":!d.scooterId&&!d.urgent?"Выбрать технику":missing?"Указать покупателя":"Проверить условия"}</small></span>
            <strong>{d.price?fmt(d.price)+" ₽":""}</strong><ChevronRight size={16}/>
          </button>
        })}
      </div>:<button className="ms-empty" onClick={stock}>В продаже · {units} шт.<ArrowUpRight size={18}/></button>}
      {soldIn(deals,range,managerId).length>0&&<>
        <div className="ms-row ms-title"><h3>Последние продажи</h3></div>
        <div className="ms-queue">
          {soldIn(deals,range,managerId)
            .sort((a,b)=>(b.soldAt??"").localeCompare(a.soldAt??"")).slice(0,4)
            .map(d=><button key={d.id} onClick={()=>open(d.id)}>
              <span className="closed"><ArrowUpRight size={20}/></span>
              <span><b>{d.scooterName??d.modelName} · №{d.id}</b><small>{ruDateShort(d.soldAt)} · {d.managerName??"Без менеджера"}</small></span>
              <strong>+{fmt(d.price)} ₽</strong><ChevronRight size={16}/>
            </button>)}
        </div>
      </>}
    </>}
  </div>
}
