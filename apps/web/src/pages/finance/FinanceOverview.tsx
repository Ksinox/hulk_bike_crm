import { useState } from "react";
import { ArrowRight, ChevronRight } from "lucide-react";
import type { FinanceCategory, FinanceEntry, FinanceKind, FinancePayrollRow } from "@/lib/api/finance";
import { fmtMoney, type FinanceTab } from "./Finance";
import { breakdown, operations, total, type Operation } from "./financeReport";
import { signed, dateOf } from "./FinanceWidgets";
import { fullDate } from "./FinanceForm";
import { BudgetLine } from "./BudgetLine";

type Dates={from:string;to:string};
const bounds=(v:Dates)=>dateOf(v.from,true)+" – "+dateOf(v.to,true);
export function FinanceOverview({entries,prevEntries,categories,periods,payrollByPeriod,prevPayroll,range,prev,onOpenTab}:{
  entries:FinanceEntry[];prevEntries:FinanceEntry[];categories:FinanceCategory[];periods:string[];
  payrollByPeriod:Record<string,number>;prevPayroll:FinancePayrollRow[];
  range:Dates;prev:Dates;onOpenTab:(tab:FinanceTab)=>void;
}){
  const [picked,pick]=useState<string>();
  const older:Record<string,number>={};
  for(const p of prevPayroll) older[p.periodKey]=(older[p.periodKey]??0)+p.salary+p.salesBonus;
  const now=operations(entries,categories,payrollByPeriod);
  const was=operations(prevEntries,categories,older);
  const sum=(list:Operation[],kind:FinanceKind)=>total(list.filter(r=>r.kind===kind));
  const result=(list:Operation[])=>sum(list,"income")-sum(list,"expense");
  const parts=periods.length>1 ? periods.slice().reverse().map(at=>({
    at,label:dateOf(at,true),rows:now.filter(r=>(r.entry?.periodKey??r.at)===at)
  })):[{at:prev.from,label:bounds(prev),rows:was},{at:range.from,label:bounds(range),rows:now}];
  const high=Math.max(1,...parts.flatMap(p=>[sum(p.rows,"income"),sum(p.rows,"expense")]));
  const chosen=parts.find(p=>p.at===picked)??parts[parts.length-1]!;
  const budgets=categories.filter(c=>c.kind==="expense"&&c.monthlyBudget!=null);
  const fixed=total(now.filter(r=>r.group==="Постоянные"||!r.entry));
  return <>
    <section className="fd-card fw-trends">
      <div>
        <h2>Итог периода</h2>
        <div className="fw-balance"><strong className={result(now)<0?"fd-minus":result(now)>0?"fd-plus":""}>{signed(result(now))}</strong></div>
        <div className="fd-split"><small>{bounds(prev)}</small><b>{signed(result(was))}</b></div>
        <div className="fd-split"><small>Изменение</small><b className={result(now)<result(was)?"fd-minus":"fd-plus"}>{signed(result(now)-result(was))}</b></div>
        <button className="fw-link" onClick={()=>onOpenTab("operations")}>Все операции <ArrowRight size={16}/></button>
      </div>
      <div>
        <div className="fw-chart-detail" aria-live="polite"><b>{parts.length>2?"С "+fullDate(chosen.at):chosen.label}</b>
          <span className="fd-plus">Приход <b>{fmtMoney(sum(chosen.rows,"income"))}</b></span>
          <span className="fd-minus">Расход <b>{fmtMoney(sum(chosen.rows,"expense"))}</b></span>
        </div>
        <div className="fw-bars">{parts.map(p=>
          <button key={p.at} aria-pressed={p===chosen} onClick={()=>pick(p.at)}
            aria-label={p.label+", приход "+fmtMoney(sum(p.rows,"income"))+", расход "+fmtMoney(sum(p.rows,"expense"))}>
            <span>{(["income","expense"] as const).map(kind=><i key={kind} className={kind==="income"?"fd-plus":"fd-minus"}
              style={{height:sum(p.rows,kind)/high*100+"%"}}/>)}</span>{p.label}
          </button>)}</div>
      </div>
    </section>
    <div className="fw-analysis">
      {(["income","expense"] as const).map(kind=>{
        const inc=kind==="income";
        const data=breakdown(now.filter(r=>r.kind===kind),"category");
        const old=breakdown(was.filter(r=>r.kind===kind),"category");
        const all=[...data,...old.filter(a=>!data.some(d=>d.name===a.name)).map(a=>({...a,amount:0}))];
        const amount=sum(now,kind);
        return <section className="fd-card" key={kind}>
          <div className="fd-heading"><h2>{inc?"Приход":"Расход"}</h2><button onClick={()=>onOpenTab(kind)}>Операции <ChevronRight/></button></div>
          <div className="fw-balance"><strong className={inc?"fd-plus":"fd-minus"}>{fmtMoney(amount)}</strong>
            {!inc&&amount>0&&<small>Постоянные с ФОТ · {Math.round(fixed/amount*100)}%</small>}</div>
          <div className="fd-split"><small>{bounds(prev)}</small><b>{fmtMoney(sum(was,kind))}</b></div>
          {!all.length&&<p className="fd-empty">Нет операций за оба периода</p>}
          {all.map(r=>{
            const before=old.find(o=>o.name===r.name)?.amount??0;
            const share=r.amount/Math.max(1,amount)*100;
            return <div key={r.name} className="fw-breakdown">
              <div className="fd-split"><b>{r.name}</b><b>{fmtMoney(r.amount)}</b></div>
              <span className={"fd-gauge "+(inc?"fd-plus":"fd-minus")}><i style={{width:share+"%"}}/></span>
              <div className="fd-split"><small>Доля {Math.round(share)}%</small><small>Было {fmtMoney(before)}{before?" · "+(r.amount>before?"+":"")+Math.round((r.amount-before)*100/before)+"%":""}</small></div>
            </div>
          })}
        </section>
      })}
    </div>
    {!!budgets.length&&<section className="fd-card">
      <div className="fd-heading"><h2>Лимиты расходов</h2><button onClick={()=>onOpenTab("budgets")}>Бюджеты <ChevronRight/></button></div>
      <div className="fw-analysis">{budgets.map(c=><BudgetLine key={c.id} category={c} entries={entries} showName/>)}</div>
    </section>}
  </>;
}
