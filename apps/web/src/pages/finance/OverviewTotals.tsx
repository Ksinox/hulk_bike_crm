import { useId } from "react";
import { ArrowDownRight, ArrowUpRight, ChevronRight, Equal, Minus, Wallet } from "lucide-react";
import { fmtMoney } from "./Finance";
import { Bill, FlowTotals, signed } from "./FinanceWidgets";
import { plural } from "./EntryDialog";
import { businessToday } from "./entryDateValue";
import { chartEnd, totalsByDate, type View } from "./overviewLayout";
import type { Operation } from "./financeReport";

export type Figures = {
  income:number; expense:number; incomeCount:number; salaries:number;
  from:string; to:string; rows:Operation[];
};
type Kind = "income"|"expense"|"result";

function Rings({income,expense}:Figures) {
  const max = Math.max(income,expense,1);
  return <svg className="fv-rings" viewBox="0 0 160 160" aria-hidden="true">
    {([income,expense]).map((v,i)=><g key={i} transform="rotate(-90 80 80)" fill="none" strokeWidth="13">
      <circle cx="80" cy="80" r={70-i*21} stroke="#edf1f7"/>
      <circle cx="80" cy="80" r={70-i*21} pathLength={100} stroke={i?"#ea596e":"#04b58a"} strokeDasharray={100*v/max+" 100"}/>
    </g>)}
    <Wallet x="63" y="63" width="34" height="34" color="#405679" strokeWidth={1.6}/>
  </svg>;
}

function Trend({data}:{data:Figures}) {
  const id=useId();
  const end = chartEnd(data.rows,data.from,data.to,businessToday());
  const dates = totalsByDate(data.rows,data.from,end);
  const max = Math.max(data.income,data.expense,1);
  const label = (day:string)=>day.slice(8)+"."+day.slice(5,7);
  const single = data.from === end;
  return <div className="fv-trend">
    <section className="fv-plot"><svg viewBox="0 0 480 120" preserveAspectRatio="none" aria-hidden="true">
      {[0,1,2,3,4,5,6].map(i=><path key={i} d={"M"+i*80+" 6V116"} stroke="#ffffff20" strokeDasharray="2 5"/>)}
      {(["expense","income"] as const).map(kind=>{
        if (!data[kind]) return null;
        const color=kind==="expense"?"var(--fd-down)":"var(--fd-up)";
        const y = (v:number)=>115-103*v/max;
        // Касательные в точках горизонтальны, кривая не выходит за пределы сумм.
        let line="M0 115";
        for(let i=1;i<dates.length;i++){
          const a=dates[i-1], b=dates[i], mid=240*(a.x+b.x);
          line+=" C"+mid+" "+y(a[kind])+" "+mid+" "+y(b[kind])+" "+480*b.x+" "+y(b[kind]);
        }
        const same = data.income===data.expense;
        return <g key={kind} style={{color}}>
          <defs><linearGradient id={id+kind} x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".26"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/>
          </linearGradient></defs>
          <path d={line+" V115 H0 Z"} fill={"url(#"+id+kind+")"}/>
          <path d={line} fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round"
            className="fv-light" vectorEffect="non-scaling-stroke" strokeDasharray={same && kind==="income"?"9 8":undefined}/>
          {dates.length<=16 && dates.slice(1,-1).map((p,i)=>p[kind]!==dates[i][kind] &&
            <circle key={i} cx={480*p.x} cy={y(p[kind])} r="3" fill="white" className="fv-light"/>)}
        </g>;
      })}
    </svg>
    {(["income","expense"] as const).map(kind=>data[kind]>0 &&
      <i key={kind} aria-hidden="true" style={{top:(115-103*data[kind]/max)/1.2+"%",color:"var(--fd-"+(kind==="income"?"up":"down")+")"}}/>)}
    </section>
    <div>{!single && <span>{label(data.from)}</span>}{data.income||data.expense ? "Нарастающим итогом":"Нет операций"}<span>{label(end)}</span></div>
  </div>;
}

function Flow({income,expense}:Figures) {
  const id = useId();
  const max = Math.max(income,expense,1);
  const left = 96*income/max, right = 96*expense/max;
  // Общая часть потоков, затем разница между ними.
  const band = (a:number,b:number,c:number,d:number) =>
    "M0 "+a+" C136 "+a+" 144 "+b+" 280 "+b+" V"+d+" C144 "+d+" 136 "+c+" 0 "+c+"Z";
  const common = Math.min(left,right);
  return <svg className="fv-flow" viewBox="0 0 280 120" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id={id}><stop stopColor="#04b58a"/><stop offset="1" stopColor="#ed6075"/></linearGradient></defs>
    <path d={band(12,12,12+common,12+common)} fill={"url(#"+id+")"} opacity=".45"/>
    {left!==right && <path d={band(left>right?12+common:24+common,left>right?24+common:12+common,left>right?108:120,left>right?120:108)}
      fill={left>right?"#04b58a":"#ed6075"} opacity=".22"/>}
    <rect y="12" width="6" height={left} rx="3" fill="#04b58a"/>
    <rect x="274" y="12" width="6" height={right} rx="3" fill="#ed6075"/>
  </svg>;
}

export function OverviewTotals({view,data,onOpen}:{view:View;data:Figures;onOpen:(kind:Kind)=>void}) {
  const {income,expense,incomeCount,salaries}=data;
  const net = income-expense;
  const tone = net===0 ? "neutral" : net>0 ? "gain" : "loss";
  if(view==="summary")return <section className="fd-summary fd-card">
    <Bill caption="Итог периода" value={net} line={<>До вычета зарплат <b>{signed(net+salaries)}</b></>} onClick={()=>onOpen("result")}/>
    <FlowTotals income={income} expense={expense} incomeCount={incomeCount} salaries={salaries} onSelect={onOpen}/>
  </section>;
  const card=(kind:Kind)=>{
    const incoming = kind==="income", result=kind==="result";
    const Icon = result ? Wallet : incoming ? ArrowUpRight : ArrowDownRight;
    const label=result ? "Прибыль" : incoming ? "Приход" : "Расход";
    const amount=result ? net : incoming ? income : expense;
    return <button className={"fv-tile fv-"+kind} onClick={()=>onOpen(kind)} data-wide={Math.abs(amount)>=1000000}>
      <span><Icon size={18}/>{label}<ChevronRight size={16}/></span>
      <strong>{result?signed(net):fmtMoney(amount)}</strong>
      {view==="classic"&&<small>{result ? "До зарплат " + signed(net+salaries) : incoming ?
        incomeCount+" "+plural(incomeCount,"операция","операции","операций") : "Из них зарплаты "+fmtMoney(salaries)}</small>}
    </button>;
  };
  const plus=card("income"),minus=card("expense"),profit=card("result");
  return <section className={"fv-summary fv-"+view+"-view "+tone} aria-label="Итоги периода">
    {view==="classic"&&<>{plus}{minus}{profit}</>}
    {view==="compact"&&<>{plus}<Minus/>{minus}<Equal/>{profit}</>}
    {view==="rings"&&<><Rings {...data}/><div className="fv-pair">{plus}{minus}</div>{profit}</>}
    {view==="flow"&&<>{plus}<Flow {...data}/>{minus}{profit}</>}
    {view==="trend"&&<>{profit}<Trend data={data}/><div className="fv-pair">{plus}{minus}</div></>}
    {view==="receipt"&&<><div className="fv-lines">{plus}{minus}
      <div>В том числе зарплаты <b>{fmtMoney(salaries)}</b></div>
      <div>До вычета зарплат <b>{signed(net+salaries)}</b></div>
    </div>{profit}</>}
    {view==="scale"&&<><div className="fv-scale">{plus}{minus}
      <div className="fv-track" aria-hidden="true"><i style={{width:100*income/(income+expense||1)+"%"}}/><i style={{width:100*expense/(income+expense||1)+"%"}}/></div>
    </div>{profit}</>}
  </section>;
}
