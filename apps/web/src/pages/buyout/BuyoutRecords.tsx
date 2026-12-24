import {useState} from "react";
import {ChevronDown, Printer, Undo2} from "lucide-react";
import type {BuyoutDeal} from "@/lib/api/buyout";
import {localDay} from "./portfolio";

export type EntryKind="credit"|"investment"|"damage"|"fine";
export type Entry={kind:EntryKind;date:string;cost:number;charge:number;credit?:{basis:number;amount:number;dueDate:string};dueDate?:string;items:{title:string;amount:number}[]};
type Terms=Pick<BuyoutDeal,"period"|"termMonths"|"downPayment"|"total"|"startDate"|"paymentsCount"|"scooterPrice">;
export type Revision={id:number;createdAt:string;author:string;entry:Entry|null;reason:string;before:Terms;after:Terms;
  dates:{id:number;from:string;to:string}[];reversedAt:string|null;reversalReason:string|null};
export const labels={credit:"Снижение начисления",investment:"Вложение в технику",damage:"Акт ущерба",fine:"Штраф",terms:"Условия и график",dates:"Даты поступлений",undo:"Откат изменения",home:"Управление выкупом"};
export const rub=(n:number)=>n.toLocaleString("ru-RU")+" ₽";
export const date=(v:string)=>v.split("-").reverse().join(".");
export const received=(v:string)=>date(localDay(v));

export function EntryDetail({entry:e}:{entry:Entry}){
  if(e.credit)return <div className="bc-entry"><div><span>Снижение по записи №{e.credit.basis} · {date(e.credit.dueDate)}</span><b>−{rub(e.credit.amount)}</b></div></div>;
  return <div className="bc-entry">
    {e.items.map((row,i)=><div key={i}><span>{row.title}</span><b>{rub(row.amount)}</b></div>)}
    {e.kind!=="fine"&&<div><span>Вложение компании</span><b>{rub(e.cost)}</b></div>}
    <div><span>{e.kind==="damage"?"Компенсация клиента":"К долгу клиента"}</span><b>{rub(e.charge)}</b></div>
    {e.dueDate&&<div><span>Срок оплаты</span><b>{date(e.dueDate)}</b></div>}
  </div>
}

function printAct(d:BuyoutDeal,r:Revision){
  const e=r.entry!;
  const frame=document.createElement("iframe");
  frame.style.cssText="position:fixed;left:-2000px;width:800px;height:1100px";
  document.body.append(frame);
  const win=frame.contentWindow!,doc=win.document;
  doc.documentElement.lang="ru";
  doc.title="Акт ущерба №"+r.id;
  const style=doc.createElement("style");
  style.textContent="@page{margin:20mm}body{font:15px/1.6 Arial;color:#111;overflow-wrap:anywhere}p{white-space:pre-wrap}h2{font-size:17px;border-top:1px solid #bbb;padding-top:12px}";
  doc.head.append(style);
  function line(text:string,tag="p"){const el=doc.createElement(tag);el.textContent=text;doc.body.append(el)}
  line("Акт ущерба №"+r.id+" от "+date(e.date),"h1");
  line("Аренда с выкупом №"+d.id+" · "+(d.scooterName??"")+(d.vin?" · VIN "+d.vin:""));
  line("Клиент — "+(d.clientName??"—"));
  line("Обстоятельства","h2");line(r.reason);
  line("Повреждения и согласованная компенсация","h2");
  e.items.forEach((v,i)=>line((i+1)+". "+v.title+" — "+rub(v.amount)));
  line("Всего к возмещению — "+rub(e.charge)+(e.dueDate?" до "+date(e.dueDate):""),"h2");
  line("Общая сумма по договору после изменения — "+rub(r.after.total));
  line("Составил(а) "+r.author+" ____________________");
  line("Клиент ____________________");
  win.onafterprint=()=>frame.remove();
  win.focus();win.print();
  setTimeout(()=>frame.remove(),60000);
}

export function Records({records,deal,undo,credit}:{credit:(id:number)=>void;records:Revision[];deal:BuyoutDeal;undo:(id:number)=>void}){
  const [opened,setOpen]=useState<number>();
  const last=records.find(r=>!r.reversedAt);
  return <section className="bc-records">
    <h3>История изменений</h3>
    {!records.length&&<p>Изменений пока нет</p>}
    {records.map(r=>{
      const e=r.entry,open=opened===r.id;
      return <div key={r.id}>
        <button type="button" aria-expanded={open} onClick={()=>setOpen(open?undefined:r.id)}>
          <span>{e?labels[e.kind]:r.dates.length?"Изменены даты оплаты":"Изменены условия"} №{r.id}
            <small>{r.reversedAt?"Отменено · ":""}{received(r.createdAt)} · {r.author}</small>
          </span>
          <ChevronDown size={18}/>
        </button>
        {open&&<div className="bc-record">
          <p>{r.reason}</p>
          {e&&<><small>Дата операции · {date(e.date)}</small><EntryDetail entry={e}/></>}
          <div className="bc-entry">
            <div><span>По договору</span><b>{rub(r.before.total)} → {rub(r.after.total)}</b></div>
            {r.before.startDate!==r.after.startDate&&<div><span>Начало графика</span><b>{r.before.startDate?date(r.before.startDate):"—"} → {r.after.startDate?date(r.after.startDate):"—"}</b></div>}
            {r.before.paymentsCount!==r.after.paymentsCount&&<div><span>Взносов</span><b>{r.before.paymentsCount} → {r.after.paymentsCount}</b></div>}
            {r.before.downPayment!==r.after.downPayment&&<div><span>Первый взнос</span><b>{rub(r.before.downPayment)} → {rub(r.after.downPayment)}</b></div>}
            {r.dates.map(p=><div key={p.id}><span>Платёж №{p.id}</span><b>{received(p.from)} → {received(p.to)}</b></div>)}
          </div>
          {r.reversedAt?<p>Отменено {received(r.reversedAt)} · {r.reversalReason}</p>:<>
            {e?.kind==="damage"&&<button type="button" onClick={()=>printAct(deal,r)}><Printer size={16}/>Печать акта</button>}
            {deal.status==="active"&&deal.charges?.some(c=>c.id===r.id&&c.amount>0)&&<button type="button" onClick={()=>credit(r.id)}>Уменьшить начисление</button>}
            {last===r&&deal.status==="active"&&<button type="button" onClick={()=>undo(r.id)}><Undo2 size={16}/>Откатить изменение</button>}
          </>}
        </div>}
      </div>
    })}
  </section>
}
