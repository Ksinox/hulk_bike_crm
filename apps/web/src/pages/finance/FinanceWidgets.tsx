import { plural } from "./EntryDialog";
import { ChevronDown, ArrowDownRight, ArrowUpRight, Bike, Building2, ChevronRight, CircleDollarSign, Megaphone, Repeat, UsersRound, Wallet, Wrench, Wifi, type LucideIcon } from "lucide-react";
import { fmtMoney } from "./Finance";
import { breakdown, total, type Operation } from "./financeReport";
import { Fragment, useState, type ReactNode } from "react";

export const signed = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + fmtMoney(Math.abs(n));
export function dateOf(at: string, short = false) {
  return new Date(at + "T12:00:00").toLocaleDateString("ru-RU", {
    day: "numeric", month: short ? "short" : "long",
  }).replace(".", "");
}

export function Bill({ value, caption, line, onClick, salary }: {
  value:number; caption:string; line:ReactNode; onClick:()=>void; salary?:boolean;
}) {
  return <section className={"fd-bill " + (salary || !value ? "neutral" : value < 0 ? "loss" : "gain")}>
    <svg viewBox="0 0 500 230" preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: 26 }, (_,i) => <path key={i} d={`M${140+i*6},240 C${470-i*5},185 ${352+i*4},${50+i*3} 515,${-42+i*2.7}`} />)}
    </svg>
    <div><h2>{caption}</h2><strong data-wide={Math.abs(value)>=1000000}>{salary ? fmtMoney(value) : signed(value)}</strong><span>{line}</span></div>
    <button onClick={onClick}>Расчёт <ChevronRight size={16}/></button>
  </section>;
}

export function FlowTotals({ income, expense, incomeCount, salaries, onSelect }: {
  income:number; expense:number; incomeCount:number; salaries:number; onSelect:(kind:"income"|"expense")=>void;
}) {
  return <div className="fd-totals">{(["income","expense"] as const).map(kind => {
    const plus = kind === "income", Icon = plus ? ArrowUpRight : ArrowDownRight;
    const value = plus ? income : expense;
    return <button key={kind} onClick={() => onSelect(kind)} className={plus ? "fd-plus" : "fd-minus"}>
      <span><Icon size={18}/>{plus ? "Приход" : "Расход"}<b data-wide={value>=1000000}>{fmtMoney(value)}</b><ChevronRight size={16}/></span>
      <span className="fd-gauge"><i style={{width: value / Math.max(income,expense,1)*100+"%"}}/></span>
      <small>{plus ? (incomeCount ? "Вручную · " + incomeCount + " " + plural(incomeCount,"операция","операции","операций") : "Добавьте приход вручную") : "В том числе зарплаты · " + fmtMoney(salaries)}</small>
    </button>;
  })}</div>;
}

export function BudgetMeter({ spent, limit }: { spent:number; limit:number }) {
  const ratio = Math.min(1, spent / Math.max(1, limit));
  const over = spent > limit;
  return <div className="fd-budget-meter">
    <span className="fd-gauge">
      <i style={{ width: (over ? limit / spent : ratio) * 100 + "%" }} />
      {over && <i className="excess"/>}
    </span>
    <span className="fd-split"><small>{fmtMoney(spent)} из {fmtMoney(limit)}</small>
      <b className={over ? "fd-minus" : "fd-plus"}>{over ? "Перерасход " + fmtMoney(spent-limit) : spent === limit ? "Лимит исчерпан" : "Остаток " + fmtMoney(limit-spent)}</b>
    </span>
  </div>;
}

const chartColors = ["#285aea","#88aff9","#f38053","#9b87da","#14ac8a","#526986"];
const positive = ["#00a77b","#61caa5","#16816e","#99d3b3","#2c8877"];
const negative = ["#db455c","#fa907a","#e9ac55","#9f4063"];
export function Chart({rows, onFilter, compact = false}: {
  rows: Operation[]; onFilter:(name:string)=>void; compact?:boolean;
}) {
  const [picked,setPicked] = useState("");
  const [expanded, setExpanded] = useState(false);
  const all = breakdown(rows,compact ? "group" : "category");
  const sum = total(rows);
  if (!sum) return <p className="fd-empty">За этот период операций нет</p>;
  const more = !compact && all.length>6;
  const items = more && !expanded ? all.slice(0,5) : all;
  const shown = items.find(i=>i.name === picked) ?? items[0]!;
  const colors = compact ? rows[0]?.kind === "income" ? positive : negative :
    rows[0]?.kind === "income" ? ["#00886c","#50cba9","#4c84c9","#9673d6","#e89d46","#637c97"] : chartColors;
  let start = 0;
  const gradient = all.map(({amount},i)=>{
    const from = start;
    start += amount / sum * 100;
    return colors[i%colors.length]+" "+from+"% "+start+"%";
  }).join(",");
  const rest = all.slice(items.length).reduce((s,r)=>s+r.amount,0);
  return <div className={compact ? "fd-composition" : "fd-chart"}>
    {compact ? <div className="fd-stack">{items.map(({name,amount},i)=><i key={name}
      style={{width:amount/sum*100+"%",backgroundColor:colors[i%colors.length]}}/>)}</div> :
      <div className="fd-figure">
      <div className="fd-ring" style={{background:"conic-gradient("+gradient+")"}} aria-hidden="true">
        <div><b>{Math.round(shown.amount/sum*100)}%</b><span>{shown.name}</span></div>
      </div>
      <div className="fd-chart-total">
        <small>Итого за период</small><strong>{fmtMoney(sum)}</strong>
        <span className="fd-chart-key"><i style={{backgroundColor:colors[items.indexOf(shown)%colors.length]}}/>{shown.name}</span>
      </div>
      </div>}
    <div className="fd-legend">{items.map(({name,amount},i)=><button key={name}
      onFocus={()=>setPicked(name)} onPointerEnter={()=>setPicked(name)}
      onClick={()=>onFilter(name)}>
      <i style={{backgroundColor:colors[i%colors.length]}}/><span>{name}</span><b>{fmtMoney(amount)}</b>
      {!compact&&<ChevronRight size={15}/>}
    </button>)}
      {more && <button className="fd-show-categories" aria-expanded={expanded} onClick={()=>{setExpanded(!expanded); setPicked("")}}>
        <span>{expanded ? "Свернуть" : "Ещё " + (all.length-5) + " " + plural(all.length-5,"категория","категории","категорий")}</span>
        {!expanded && <b>{fmtMoney(rest)}</b>}<ChevronDown size={16}/>
      </button>}
    </div>
  </div>;
}

function operationIcon(row: Operation): LucideIcon {
  if (!row.entry) return UsersRound;
  const text = row.name+" "+row.category;
  if (/продажа техники|выкуп/i.test(row.category)) return Bike;
  if (/погашение долгов/i.test(row.category)) return CircleDollarSign;
  if (/авито|реклам|продвиж/i.test(text)) return Megaphone;
  if (/обслуж|ремонт|масло/i.test(text)) return Wrench;
  if (/связь|интернет/i.test(text)) return Wifi;
  if (/помещ|коммунал/i.test(text)) return Building2;
  return row.entry.source === "recurring" ? Repeat : Wallet;
}

export function Journal({ rows, onOpen, byDay = false }: {
  rows: Operation[]; onOpen:(row:Operation)=>void; byDay?:boolean;
}) {
  if (!rows.length) return <p className="fd-empty">Операций нет</p>;
  return <div className="fd-journal">{rows.map((row,i)=>{
    const Icon = operationIcon(row);
    const income = row.kind === "income";
    return <Fragment key={row.key}>
      {byDay && rows[i-1]?.at!==row.at && <h3>{dateOf(row.at)}</h3>}
      <button className={income ? "fd-plus" : "fd-minus"} onClick={()=>onOpen(row)}>
        <span className="fd-icon"><Icon size={19}/></span>
        <span><strong>{row.name}</strong><small>{!byDay&&dateOf(row.at,true)+" · "}{row.description}</small></span>
        <span className="fd-category">{row.category}</span>
        <b>{signed(income ? row.amount : -row.amount)}</b><ChevronRight size={16}/>
      </button>
    </Fragment>;
  })}</div>;
}
