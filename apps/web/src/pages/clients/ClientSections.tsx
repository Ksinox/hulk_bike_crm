import { useTabScroll } from "@/lib/useTabScroll";
import {createPortal} from "react-dom";
import {EventDetails} from "../dashboard/JournalDetail";
import {clientPayment, paymentInfo, type ClientPayment} from "./clientPayment";
import {journalLine, money} from "../dashboard/journalLine";
import "../dashboard/journal.css";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Banknote, CreditCard, StickyNote, Calculator, Bike, ChevronRight, FileText, History, Search, ShieldAlert, Wallet, Scale, X } from "lucide-react";
import { useActivityTimeline, type ApiActivityItem } from "@/lib/api/activity";
import { eventVisual, EVENT_TONE_CLASS, formatActivitySummary } from "@/components/ActivityEventRow";
import { ActivityTimelineSection } from "@/pages/rentals/ActivityTimelineSection";
import type { CardTab } from "./ClientCard";
import type { Client, ClientDetails } from "@/lib/mock/clients";
import { useApiClientDocs } from "@/lib/api/documents";
import { useClientExtraDocs } from "./clientStore";

import type { useClientRentalHistory } from "@/lib/api/rentals";
import { RentalsTab, InstalmentsTab, IncidentsTab, DocsTab } from "./ClientCardTabs";
import { ClientDebtorsTab } from "./ClientDebtorsTab";
import { useClientBoard } from "./ClientStickerBoard";
import { ClientTurnoverDetails } from "./ClientTurnoverDetails";

const tabs: {id:CardTab;label:string}[] = [
  {id:"rentals",label:"Аренды"},
  {id:"debtor",label:"Долговая история"},
  {id:"timeline",label:"Лента событий"},
  {id:"notes",label:"Заметки"},
  {id:"instalments",label:"Аренда с выкупом"},
  {id:"incidents",label:"Инциденты"},
  {id:"docs",label:"Документы"},
  {id:"turnover",label:"Расчёт оборота и дней"},
];
const icons = { notes:StickyNote, turnover:Calculator, rentals:Bike, debtor:Scale, timeline:History, instalments:Wallet, incidents:ShieldAlert, docs:FileText };
const short = { notes:"Заметки", turnover:"Расчёт", rentals:"Аренды", debtor:"Долги", timeline:"События", instalments:"Выкуп", incidents:"Инциденты", docs:"Документы" };

export function ClientSections({tab,select,client,rentals,details,now}:{
  tab:CardTab; select:(id:CardTab)=>void;
  client:Client; rentals:ReturnType<typeof useClientRentalHistory>["rows"]; details:ClientDetails; now:number;
}) {
  const {ref:panel,open:switchTab}=useTabScroll(tab,select,{mode:"card",scope:client.id});
  const [visited,setVisited]=useState<CardTab[]>([tab]);
  useLayoutEffect(()=>{
    setVisited(ids=>ids.includes(tab)?ids:[...ids,tab]);
  },[tab]);

  const board=useClientBoard();
  const views:Record<CardTab,ReactNode>={
    rentals:<RentalsTab client={client} history={rentals} now={now}/>,
    debtor:<ClientDebtorsTab client={client}/>,
    timeline:<ClientTimelineTab clientId={client.id}/>,
    notes:board.history,
    turnover:<ClientTurnoverDetails clientId={client.id}/>,
    instalments:<InstalmentsTab clientId={client.id}/>,
    incidents:<IncidentsTab client={client}/>,
    docs:<DocsTab client={client} d={details}/>,
  };
  const events = useActivityTimeline("client",client.id);
  const docs = useApiClientDocs(client.id);
  const extra = useClientExtraDocs(client.id);
  const eventCount = events.data?.items.length;
  const counts: Partial<Record<CardTab,number|string>> = {
    rentals:rentals.length, notes:board.count, debtor:client.debtorCases?.filter(c=>c.active).length,
    timeline:eventCount===200?"200+":eventCount,
    docs:docs.data && docs.data.filter(d=>d.kind!=="photo").length+extra.length,
  };
  return <section className="cp-history" ref={panel}>
    <div className="cp-sections">
      <nav className="cp-tabs" aria-label="История клиента">
        {tabs.map(({id,label})=>{
          const Icon=icons[id];
          return <button key={id} type="button" aria-label={label} title={label} aria-pressed={tab===id}
            onClick={()=>switchTab(id)}>
            <Icon size={17} aria-hidden="true"/>
            <span>{short[id]}</span>
            {!!counts[id]&&<small>{counts[id]}</small>}
          </button>;
        })}
      </nav>
      {tabs.map(({id,label})=>(tab===id||visited.includes(id))&&
        <section key={id} className="cp-section" hidden={tab!==id} tabIndex={0} aria-label={short[id]}>
          {id!=="timeline"&&id!=="notes"&&id!=="debtor"&&<h3>{label}</h3>}
          {views[id]}
        </section>)}
    </div>
  </section>;
}

const shortDay = new Intl.DateTimeFormat("ru-RU",{day:"numeric",month:"short",timeZone:"Europe/Moscow"});
const clock = new Intl.DateTimeFormat("ru-RU",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Moscow"});

const paymentIcons = {cash:Banknote, transfer:CreditCard, deposit:Wallet};

function PaymentIcon({part}:{part:ClientPayment["parts"][number]}) {
  const Icon=paymentIcons[part.kind];
  return <span className="cp-pay-icon" data-kind={part.kind} title={part.label} aria-hidden="true">
    <Icon size={16} strokeWidth={2.2}/>
  </span>;
}

function PaymentDetails({payment}:{payment:ClientPayment}) {
  return <section className="cp-receipt" aria-label="Состав оплаты">
    {payment.total != null && <div>
      <span>{payment.initial ? "Первоначальный взнос" : "Оплачено"}</span>
      <strong>{money(payment.total)}</strong>
    </div>}
    {payment.parts.length ? payment.parts.map(part=><div key={part.kind}>
      <PaymentIcon part={part}/><span>{part.label}</span>
      {part.amount != null && <b>{money(part.amount)}</b>}
    </div>) : <p>{payment.label === "Смешанная оплата"
      ? "Смешанная оплата. В записи нет сумм по способам оплаты."
      : "В записи нет точной разбивки платежа."}</p>}
  </section>;
}

function ClientEventDialog({item,close,payment}:{item:ApiActivityItem;close:()=>void;payment?:ClientPayment}){
  const dialog=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const d=dialog.current!;
    const trigger=document.activeElement;
    d.showModal();
    return ()=>{d.close();if(trigger instanceof HTMLElement)trigger.focus({preventScroll:true})};
  },[]);
  const ref=(item.meta as {rentalId?:number}|null)?.rentalId;
  const rental=item.links?.rentalId??(item.entity==="rental"?item.entityId:ref);
  return createPortal(<dialog className="jr jr-client-event" aria-label="Детали события" ref={dialog}
      onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();close()}}
      onClick={e=>{e.stopPropagation();if(e.target===dialog.current)close()}}>
    <header><span>Детали события</span><button type="button" aria-label="Закрыть детали" onClick={close}><X size={20}/></button></header>
    <EventDetails embedded item={item} exit={close}
      paymentDetails={payment && (payment.total != null || !journalLine(item).amount)
        ? <PaymentDetails payment={payment}/> : undefined}
      parts={rental?{rental:{id:rental,label:"Аренда №"+String(rental).padStart(4,"0")}}:undefined}/>
  </dialog>,document.body);
}

function ClientEvent({item}:{item:ApiActivityItem}) {
  const [expanded,setExpanded] = useState(false);
  const {icon:Icon,tone} = eventVisual(item.action,item.entity);
  const formatted=formatActivitySummary(item);
  const line=journalLine(item);
  const {extras}=formatted;
  const title=line.title;
  const payment=paymentInfo(item);
  const method=payment?.label;
  const received=(item.meta as {amount?:number}|null)?.amount;
  const headline=line.amount??(method && item.entity==="service_order" && received
    ? {text:"+" + received.toLocaleString("ru-RU") + " ₽",tone:"green"} : formatted.headline);
  const date = new Date(item.createdAt);
  const rentalId = item.links?.rentalId ?? (item.entity==="rental"?item.entityId:null);
  const ref = rentalId ? "Аренда №"+String(rentalId).padStart(4,"0") : item.links?.caseNumber;
  const [action,...context] = title.split(" · ");
  const lead = item.action === "note_pinned" ? "Заметка прикреплена снова" : action;
  const isNote = item.action.startsWith("note_");
  const meta = isNote && item.meta && typeof item.meta === "object" ? item.meta : null;
  const note = meta && "text" in meta && typeof meta.text === "string" ? meta.text
    : isNote ? item.summary.match(/«([\s\S]*)»/)?.[1] : undefined;
  // CRM отдельно регистрирует заметку в аренде и её копию у клиента.
  const source = meta && "rentalId" in meta && typeof meta.rentalId === "number" ? meta.rentalId : null;
  const heading = item.action === "note_added" && item.entity === "client" && source
    ? "Копия из аренды №" + String(source).padStart(4,"0")
    : isNote && item.entity === "rental" && ref ? lead + " · " + ref : lead;
  const period = item.meta && typeof item.meta === "object" && ("paidPeriod" in item.meta && item.meta.paidPeriod || "backdate" in item.meta || "paidOn" in item.meta || item.action.includes("forgiv")) ? extras[0] : "";
  const detail = note || period || context.join(" · ") || ref || item.userName;
  return <li className="cp-event">
    <button type="button" aria-haspopup="dialog" aria-expanded={expanded} onClick={()=>setExpanded(true)}>
      <time dateTime={item.createdAt}>{shortDay.format(date)}<small>{clock.format(date)}</small></time>
      <span className={"cp-symbol "+EVENT_TONE_CLASS[tone]}><Icon size={17}/></span>
      <span className="cp-description"><strong>{heading}</strong><span>{detail}</span></span>
      {(headline || method) && <span className="cp-payment">
        {headline&&<b data-tone={headline.tone}>{headline.text}</b>}
        {payment && (payment.parts.length
          ? <span className="cp-pay-icons" role="img" aria-label={method}>
              {payment.parts.map(part=><PaymentIcon key={part.kind} part={part}/>)}
            </span>
          : <span>{method}</span>)}
      </span>}
      <ChevronRight className="cp-more" size={16}/>
    </button>
    {expanded&&<ClientEventDialog item={item} payment={payment} close={()=>setExpanded(false)}/>}
  </li>;
}

export function ClientTimelineTab({ clientId }: { clientId: number }) {
  const q = useActivityTimeline("client", clientId);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(12);
  const norm=(s:string)=>s.toLowerCase().replace(/[\s₽№]+/g,"");
  const term=norm(query);
  const items=q.data?.items??[];
  const result=term?items.filter(i=>norm([i.summary,clientPayment(i),...(i.meta && typeof i.meta==="object" && "backdate" in i.meta ? ["задним числом", ...formatActivitySummary(i).extras] : []),i.userName,i.links?.caseNumber,i.links?.rentalId,i.links?.rentalId?String(i.links.rentalId).padStart(4,"0"):"",i.entityId,
    new Date(i.createdAt).toLocaleDateString("ru-RU")].join(" ")).includes(term)):items;
  if(q.isError)return <button type="button" onClick={()=>void q.refetch()}>События не загрузились. Повторить</button>;
  return <div>
    {!!items.length&&<div className="cp-search">
      <Search size={17}/><input aria-label="Поиск по событиям" placeholder="Событие, аренда или дата" value={query} onChange={e=>{setQuery(e.currentTarget.value);setLimit(12)}}/>
      <span>{result.length}</span>
      {query&&<button type="button" aria-label="Сбросить поиск" onClick={()=>setQuery("")}><X size={18}/></button>}
    </div>}
    {!result.length&&term?<p className="p-3 text-sm text-muted">По запросу ничего не найдено</p>:<div className="cp-events">
      {!result.length ? <ActivityTimelineSection items={[]} loading={q.isLoading}/> :
        <ol>{result.slice(0,limit).map(item=><ClientEvent key={item.id} item={item}/>)}</ol>}
      {result.length>limit&&<button type="button" className="min-h-11 w-full text-sm font-semibold text-blue-600" onClick={()=>setLimit(n=>n+12)}>Показать ещё {Math.min(result.length-limit,12)}</button>}
    </div>}
  </div>;
}
