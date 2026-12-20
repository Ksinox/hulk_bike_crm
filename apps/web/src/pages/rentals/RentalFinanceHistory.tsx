import {useEffect,useRef,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {ArrowDownLeft, ArrowUpRight, ChevronDown, ChevronRight, History, ReceiptText, X, Bike, SquareParking, HardHat} from "lucide-react";
import {fetchActivityPage, type ApiActivityItem} from "@/lib/api/activity";
import {useApiPayments, type ApiPayment} from "@/lib/api/payments";
import {useClientRentalHistory,useApiScooterSwaps} from "@/lib/api/rentals";
import {useApiScooters} from "@/lib/api/scooters";
import {useParkingSessions} from "@/lib/api/parking";
import {rentalIncomeAmount} from "@/lib/clientTurnover";
import {useClientStats} from "@/lib/useClientStats";
import {actionCategory,formatActivitySummary} from "@/components/ActivityEventRow";
import {RentalAudit} from "@/components/RentalAudit";
import {journalLine,money} from "@/pages/dashboard/journalLine";
import {journalDay,journalTime} from "@/pages/dashboard/journalModel";
import "./rental-finance-history.css";

const code=(id:number)=>"№"+String(id).padStart(4,"0");
const day=(v:string)=>journalDay(v).split("-").reverse().join(".");
const shift=(iso:string,n:number)=>new Date(Date.parse(iso)+n*86400000).toISOString();
const names:Record<string,string>={rent:"Аренда",deposit:"Залог",fine:"Штраф",damage:"Ущерб",refund:"Возврат",swap_fee:"Замена",equipment_fee:"Экипировка",parking:"Паркинг",deposit_forfeit:"Удержание залога",buyout:"Выкуп",debtor:"Погашение долга"};
const methods:Record<string,string>={cash:"Наличные",transfer:"Перевод",card:"Карта",deposit:"Депозит / залог",mixed:"Смешанная оплата"};
type Gear={name:string;price?:number;free?:boolean};
type Conditions={rate?:number;rateUnit?:string;days?:number;sum?:number;equipment?:Gear[];scooterId?:number;deposit?:number};
type Meta={composition?:Conditions;paymentId?:number;paymentIds?:number[];newRate?:number;newRateUnit?:string;extraDays?:number;
  paidPeriod?:{paymentId?:number;endBefore:string;days:number};newEndPlannedAt?:string;extensionStart?:string;amount?:number;
  backdate?:{paymentId?:number};diff?:Record<string,{label?:string;from?:unknown;to?:unknown}>};
const data=(item:ApiActivityItem)=>(item.meta??{}) as Meta;
const gear=(items:Gear[])=>items.map(g=>g.name+(g.free?" · бесплатно":g.price?" +"+money(g.price)+"/сут":"")).join(", ")||"Без экипировки";
const rate=(value:number,unit:string)=>money(value)+(unit==="week"?"/нед.":"/сут.");
const rentalOf=(item:ApiActivityItem)=>item.links?.rentalId??(item.entity==="rental"?item.entityId:null);
function period(m:Meta) {
  const p=m.paidPeriod;
  if(m.newEndPlannedAt&&m.extraDays) return day(m.extensionStart||shift(m.newEndPlannedAt,1-m.extraDays))+" – "+day(m.newEndPlannedAt);
  if(p?.endBefore&&p.days>0)return day(shift(p.endBefore,1))+" – "+day(shift(p.endBefore,p.days));
  return "";
}

async function eventsFor(clientId:number){
  const first=await fetchActivityPage(250,0,{subject:"client",subjectId:clientId});
  const events=[...first.items];
  while(events.length<first.total){
    const next=await fetchActivityPage(250,events.length,{subject:"client",subjectId:clientId,through:first.through});
    if(!next.items.length)throw Error("Неполная история");
    events.push(...next.items);
  }
  return events.filter(e=>!e.action.startsWith("note_")&&(
    actionCategory(e.action)|| /parking|deposit|period|revert_completion|tariff|charge|receipt/.test(e.action)||
    (e.entity==="rental"&&["created","updated","completed"].includes(e.action))||
    ["debtor","damage_report","buyout","sale_deal"].includes(e.entity)&&!e.action.includes("document")
  ));
}
type Props={clientId:number;rentalId?:number};
export function FinanceHistoryButton({clientId,rentalId}:Props){
  const [open,setOpen]=useState(false);
  const stats=useClientStats(clientId);
  const value=rentalId?stats.periods.find(p=>p.id===rentalId)?.paid:stats.totalPaid;
  return <>
    <button type="button" className="rf-entry" aria-haspopup="dialog" onClick={()=>setOpen(true)}>
      <History size={21}/><span><b>Финансовая история</b><small>{rentalId?"Оборот аренды "+code(rentalId):"Все операции клиента"}</small></span>
      <strong>{stats.ready&&value!=null?money(value):stats.pendingLabel}</strong><ChevronRight size={17}/>
    </button>
    {open&&<FinanceHistory clientId={clientId} rentalId={rentalId} close={()=>setOpen(false)}/>}
  </>;
}

function FinanceHistory({clientId,rentalId,close}:Props&{close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  const [scope,setScope]=useState(rentalId??0);
  const [tab,setTab]=useState(0);
  const [search,filter]=useState("");
  const history=useClientRentalHistory(clientId);
  const payments=useApiPayments();
  const scooters=useApiScooters();
  const park=useParkingSessions();
  const swaps=useApiScooterSwaps(scope||null);
  const log=useQuery({queryKey:["activity","finance-history",clientId],queryFn:()=>eventsFor(clientId)});
  useEffect(()=>{
    const d=ref.current!;
    d.showModal();
    return ()=>d.close();
  },[]);
  const leases=history.rows.filter(r=>!scope||r.id===scope);
  const selected=leases[0];
  const ids=new Set(leases.map(r=>r.id));
  const events=(log.data??[]).filter(e=>!scope||rentalOf(e)===scope);
  const byPayment=new Map<number,ApiActivityItem>();
  for(const e of events){
    const m=data(e);
    if(e.action.includes("rolled_back"))continue;
    for(const n of [...(m.paymentIds??[]),m.paymentId,m.paidPeriod?.paymentId,m.backdate?.paymentId])
      if(n&&rentalOf(e)&&!byPayment.has(n))byPayment.set(n,e);
  }
  const receipts=(payments.data??[]).filter(p=>p.paid&&(ids.has(p.rentalId)||(!scope&&!p.rentalId&&p.clientId===clientId)))
    .sort((a,b)=>Date.parse(b.paidAt||b.createdAt)-Date.parse(a.paidAt||a.createdAt)||b.id-a.id);
  const income=receipts.reduce((v,p)=>v+(ids.has(p.rentalId)?rentalIncomeAmount(p):0),0);
  const vehicle=(id?:number|null)=>scooters.data?.find(s=>s.id===id)?.name||(id?"Скутер "+code(id):"Скутер не указан");
  const sessions=(park.data??[]).filter(s=>ids.has(s.rentalId));
  const find=(text:string)=>text.toLowerCase().replace(/\s/g,"").includes(search.toLowerCase().replace(/\s/g,""));
  const body=useRef<HTMLDivElement>(null);
  function reset(){filter("");body.current?.scrollTo(0,0)}
  function show(id:number){setScope(id);reset()}
  const ready=history.ready&&payments.isSuccess;
  const failed=history.failed||payments.isError||log.isError;
  function conditions(e:ApiActivityItem){
    const m=data(e),c=m.composition;
    const value=c?.rate??m.newRate,unit=c?.rateUnit??m.newRateUnit;
    return <>{period(m)&&<span>Период · {period(m)}</span>}
      {value!=null&&unit&&<span>Тариф · {rate(value,unit)}{c?.days||m.extraDays?" · "+(c?.days??m.extraDays)+" дн.":""}</span>}
      {c?.scooterId&&<span>Техника · {vehicle(c.scooterId)}</span>}
      {Array.isArray(c?.equipment)&&<span>Комплект · {gear(c.equipment)}</span>}
      {c?.deposit!=null&&<span>Залог · {money(c.deposit)}</span>}
      {e.action==="rental_extended"&&!c&&<span>Комплект на дату продления не зафиксирован</span>}
    </>;
  }
  function paymentRow(p:ApiPayment){
    const linked=byPayment.get(p.id);
    const e=linked&&rentalOf(linked)===p.rentalId?linked:undefined;
    const name=e?.action==="rental_extended"&&p.type==="rent"?"Продление":names[p.type]??p.type;
    const on=p.paidAt?day(p.paidAt):"Дата не указана";
    const periodText=e?period(data(e)):"";
    const recorded=day(p.createdAt);
    const net=rentalIncomeAmount(p);
    const label=[on,methods[p.method]??p.method,p.rentalId&&code(p.rentalId)].filter(Boolean).join(" · ");
    if(!find([name,label,p.note,periodText,p.amount,p.id,e?.userName].join(" ")))return null;
    const Icon=p.type==="refund"?ArrowUpRight:ArrowDownLeft;
    return <details key={"p"+p.id}>
      <summary><i data-flow={net>0?"in":net<0?"out":"other"}><Icon size={18}/></i>
        <span><b>{name}</b><small>{label}</small>{periodText&&<small>За {periodText}</small>}</span>
        <strong data-flow={net>0?"in":net<0?"out":"other"}>{p.type==="refund"?"−":""}{money(p.amount)}</strong><ChevronDown size={16}/></summary>
      <div className="rf-detail">
        <b>{p.id>0?"Платёж №"+p.id:p.buyoutDealId?"Выкуп "+code(p.buyoutDealId):"Платёж по делу"}</b>
        <span>Внесено в CRM · {recorded} в {journalTime(p.createdAt)}{e?" · "+e.userName:""}</span>
        {p.note&&<span>{p.note}</span>}
        {e&&conditions(e)}
        {!net&&<span>В оборот аренды не входит</span>}
        {e&&<RentalAudit item={e}/>}
      </div>
    </details>
  }
  function eventRow(e:ApiActivityItem){
    const line=journalLine(e), info=formatActivitySummary(e),m=data(e),rid=rentalOf(e);
    const label=[day(e.createdAt),journalTime(e.createdAt),rid&&code(rid)].filter(Boolean).join(" · ");
    if(!find([line.title,e.summary,label,e.userName,m.amount,period(m),line.amount?.text,e.id].join(" ")))return null;
    const Icon=line.icon;
    return <details key={"e"+e.id}>
      <summary><i><Icon size={18}/></i><span><b>{line.title}</b><small>{label}</small>{period(m)&&<small>{period(m)}</small>}</span>
        <strong>{line.amount?.text}</strong><ChevronDown size={16}/></summary>
      <div className="rf-detail"><b>{e.userName} · запись №{e.id}</b>
        {conditions(e)}
        <RentalAudit item={e}/>
        {!m.backdate&&info.extras.map((x,i)=><span key={i}>{x}</span>)}
        {e.summary!==line.title&&<span>{e.summary}</span>}
      </div>
    </details>
  }
  const list=tab===0?receipts.map(paymentRow):events.filter(e=>tab===1||e.action==="rental_extended").map(eventRow);
  return <dialog ref={ref} className="rf-window" aria-label="Финансовая история"
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{e.stopPropagation();if(e.target===ref.current)close()}}>
    <div className="rf-body">
      <header><ReceiptText size={21}/><h2>Финансовая история</h2><button type="button" aria-label="Закрыть историю" onClick={close}><X size={20}/></button></header>
      <div className="rf-total"><select aria-label="Выберите аренду" value={scope} onChange={e=>show(Number(e.target.value))}>
        <option value="0">Все операции клиента</option>
        {history.rows.map(r=><option key={r.id} value={r.id}>Аренда {code(r.id)} · {day(r.startAt)}</option>)}
      </select><span><small>{scope?"Оборот аренды":"Оборот по арендам"}</small><strong>{ready?money(income):"…"}</strong></span></div>
      <nav>{["Платежи","Операции","Продления"].map((t,i)=><button type="button" key={t} aria-pressed={tab===i} onClick={()=>{setTab(i);reset()}}>{t}</button>)}</nav>
      <input type="search" value={search} onChange={e=>filter(e.target.value)} aria-label="Поиск по истории" placeholder="Дата, сумма или операция"/>
      <div className="rf-scroll" ref={body}>
        {failed&&<p role="alert">Часть данных не загрузилась. <button onClick={()=>{void log.refetch();void payments.refetch()}}>Повторить</button></p>}
        {scope!==0&&selected&&<details className="rf-terms" key={scope}>
          <summary><i><Bike size={19}/></i><span><b>{vehicle(selected.scooterId)}</b>
            <small>{day(selected.startAt)} – {day(selected.endActualAt||selected.endPlannedAt)}</small></span>
            <strong>Условия</strong><ChevronDown size={16}/></summary>
          <div className="rf-detail"><b>Последние условия договора</b>
            <span>{rate(selected.rate,selected.rateUnit??"day")} · залог {money(selected.depositOriginal??selected.deposit)}</span>
            <span><HardHat size={16}/> {selected.equipmentJson?.length?gear(selected.equipmentJson):selected.equipment?.join(", ")||"Без экипировки"}</span>
            <b><SquareParking size={16}/> Паркинг · {park.isSuccess?sessions.length:"…"}</b>
            {sessions.map(s=><span key={s.id}>{day(s.startDate)} – {day(s.endDate)} · {s.days} дн. · {money(s.ratePerDay)}/сут.{s.freeFirstDay?" · первый день бесплатно":""} · начислено {money(s.amount)}, внесено {money(s.paidAmount)}</span>)}
            <b>Замены · {swaps.isSuccess?swaps.data.length:"…"}</b>
            {swaps.data?.map(s=><span key={s.id}>{day(s.swapAt)} · {vehicle(s.prevScooterId)} → {vehicle(s.newScooterId)} · {money(s.feeAmount)} {s.reason}</span>)}
            {(park.isError||swaps.isError)&&<span role="alert">Часть условий не загрузилась</span>}
          </div>
        </details>}
        {ready&&log.isSuccess&&!list.some(Boolean)&&<p>{search?"Совпадений нет":"Здесь пока нет записей"}</p>}
        {!failed&&(!ready||log.isPending)&&<p role="status">Загружаем историю…</p>}
        {list}
      </div>
    </div>
  </dialog>;
}
