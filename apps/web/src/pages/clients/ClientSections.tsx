import { useState } from "react";
import { Bike, FileText, History, Search, ShieldAlert, Wallet, Scale, X } from "lucide-react";
import { useActivityTimeline } from "@/lib/api/activity";
import { ActivityTimelineSection } from "@/pages/rentals/ActivityTimelineSection";
import type { CardTab } from "./ClientCard";

const icons = { rentals:Bike, debtor:Scale, timeline:History, instalments:Wallet, incidents:ShieldAlert, docs:FileText };
const short = { rentals:"Аренды", debtor:"Долги", timeline:"События", instalments:"Выкуп", incidents:"Инциденты", docs:"Документы" };

export function ClientSections({tabs,tab,select}:{
  tabs:{id:CardTab;label:string}[]; tab:CardTab; select:(id:CardTab)=>void;
}) {
  return <nav className="cp-tabs" aria-label="История клиента">
    {tabs.map(({id,label})=>{
      const Icon=icons[id];
      return <button key={id} type="button" aria-label={label} title={label} aria-pressed={tab===id}
        onClick={()=>select(id)}>
        <Icon size={17} aria-hidden="true"/>
        <span>{short[id]}</span>
      </button>;
    })}
  </nav>;
}

export function ClientTimelineTab({ clientId }: { clientId: number }) {
  const q = useActivityTimeline("client", clientId);
  const [query, setQuery] = useState("");
  const term=query.trim().toLowerCase();
  const items=q.data?.items??[];
  const result=term?items.filter(i=>[i.summary,i.userName,i.links?.caseNumber,i.links?.rentalId,i.entityId,
    new Date(i.createdAt).toLocaleDateString("ru-RU")].join(" ").toLowerCase().includes(term)):items;
  if(q.isError)return <button type="button" onClick={()=>void q.refetch()}>События не загрузились. Повторить</button>;
  return <div>
    {!!items.length&&<div className="cp-search">
      <Search size={17}/><input aria-label="Поиск по событиям" placeholder="Событие, дата или сотрудник" value={query} onChange={e=>setQuery(e.currentTarget.value)}/>
      <span>{result.length}</span>
      {query&&<button type="button" aria-label="Сбросить поиск" onClick={()=>setQuery("")}><X size={18}/></button>}
    </div>}
    {!result.length&&term?<p className="p-3 text-sm text-muted">По запросу ничего не найдено</p>:<ActivityTimelineSection items={result} loading={q.isLoading}/>}
  </div>;
}
