import { useState, type ReactNode } from "react";
import { Bike, FileText, History, Search, ShieldAlert, Wallet, Scale, X } from "lucide-react";
import { useActivityTimeline } from "@/lib/api/activity";
import { ActivityTimelineSection } from "@/pages/rentals/ActivityTimelineSection";
import type { CardTab } from "./ClientCard";
import type { Client } from "@/lib/mock/clients";
import { useApiClientDocs } from "@/lib/api/documents";
import { useClientExtraDocs } from "./clientStore";

const icons = { rentals:Bike, debtor:Scale, timeline:History, instalments:Wallet, incidents:ShieldAlert, docs:FileText };
const short = { rentals:"Аренды", debtor:"Долги", timeline:"События", instalments:"Выкуп", incidents:"Инциденты", docs:"Документы" };

export function ClientSections({tabs,tab,select,client,rentals,children}:{
  tabs:{id:CardTab;label:string}[]; tab:CardTab; select:(id:CardTab)=>void;
  client:Client; rentals:number; children:ReactNode;
}) {
  const events = useActivityTimeline("client",client.id);
  const docs = useApiClientDocs(client.id);
  const extra = useClientExtraDocs(client.id);
  const eventCount = events.data?.items.length;
  const counts: Partial<Record<CardTab,number|string>> = {
    rentals, debtor:client.debtorCases?.length,
    timeline:eventCount===200?"200+":eventCount,
    docs:docs.data && docs.data.filter(d=>d.kind!=="photo").length+extra.length,
  };
  return <section className="cp-history">
    <div className="cp-sections">
      <nav className="cp-tabs" aria-label="История клиента">
        {tabs.map(({id,label})=>{
          const Icon=icons[id];
          return <button key={id} type="button" aria-label={label} title={label} aria-pressed={tab===id}
            onClick={()=>select(id)}>
            <Icon size={17} aria-hidden="true"/>
            <span>{short[id]}</span>
            {!!counts[id]&&<small>{counts[id]}</small>}
          </button>;
        })}
      </nav>
      <section key={tab} className="cp-section" aria-label={short[tab]}>
        {tab!=="timeline"&&<h3>{tabs.find(t=>t.id===tab)?.label}</h3>}
        {children}
      </section>
    </div>
  </section>;
}

export function ClientTimelineTab({ clientId }: { clientId: number }) {
  const q = useActivityTimeline("client", clientId);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(12);
  const norm=(s:string)=>s.toLowerCase().replace(/[\s₽№]+/g,"");
  const term=norm(query);
  const items=q.data?.items??[];
  const result=term?items.filter(i=>norm([i.summary,i.userName,i.links?.caseNumber,i.links?.rentalId,i.links?.rentalId?String(i.links.rentalId).padStart(4,"0"):"",i.entityId,
    new Date(i.createdAt).toLocaleDateString("ru-RU")].join(" ")).includes(term)):items;
  if(q.isError)return <button type="button" onClick={()=>void q.refetch()}>События не загрузились. Повторить</button>;
  return <div>
    {!!items.length&&<div className="cp-search">
      <Search size={17}/><input aria-label="Поиск по событиям" placeholder="Событие, аренда или дата" value={query} onChange={e=>{setQuery(e.currentTarget.value);setLimit(12)}}/>
      <span>{result.length}</span>
      {query&&<button type="button" aria-label="Сбросить поиск" onClick={()=>setQuery("")}><X size={18}/></button>}
    </div>}
    {!result.length&&term?<p className="p-3 text-sm text-muted">По запросу ничего не найдено</p>:<div className="cp-events">
      <ActivityTimelineSection items={result.slice(0,limit)} loading={q.isLoading}/>
      {result.length>limit&&<button type="button" className="min-h-11 w-full text-sm font-semibold text-blue-600" onClick={()=>setLimit(n=>n+12)}>Показать ещё {Math.min(result.length-limit,12)}</button>}
    </div>}
  </div>;
}
