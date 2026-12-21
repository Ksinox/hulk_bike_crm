import { ArrowDownRight, ArrowUpRight, ChevronRight, Wallet } from "lucide-react";
import { fmtMoney } from "./Finance";
import { Bill, FlowTotals, signed } from "./FinanceWidgets";
import { plural } from "./EntryDialog";
import { type View } from "./overviewLayout";

export type Figures = {
  income:number; expense:number; incomeCount:number; salaries:number;
};
type Kind = "income"|"expense"|"result";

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
    const label=result ? (net < 0 ? "Убыток" : net > 0 ? "Прибыль" : "Итог периода") : incoming ? "Приход" : "Расход";
    const amount=result ? net : incoming ? income : expense;
    return <button className={"fv-tile fv-"+kind} onClick={()=>onOpen(kind)} data-wide={Math.abs(amount)>=1000000}>
      <span><Icon size={18}/>{label}<ChevronRight size={16}/></span>
      <strong>{result?signed(net):fmtMoney(amount)}</strong>
      <small>{result ? "До зарплат " + signed(net+salaries) : incoming ?
        incomeCount+" "+plural(incomeCount,"операция","операции","операций") : "Из них зарплаты "+fmtMoney(salaries)}</small>
    </button>;
  };
  return <section className={"fv-summary fv-classic-view "+tone} aria-label="Итоги периода">
    {card("income")}{card("expense")}{card("result")}
  </section>;
}
