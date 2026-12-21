import { SectionLoader } from "@/components/SectionLoader";
import type { Wages } from "./financeReport";
import type { PayrollPeriod } from "@/lib/api/finance";
import { PeriodBar, type PeriodChoice } from "./PeriodBar";
import { Amount, Editor, invalidAmount, useSaving } from "./FinanceForm";
import { FinancePayroll } from "./FinancePayroll";
import { FinanceCategories } from "./FinanceCategories";
import { FinanceRecurringList } from "./FinanceRecurring";
import { ChartNoAxesCombined, Repeat, Tags } from "lucide-react";
import { createPortal } from "react-dom";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ChartPie, CalendarDays, ChevronLeft, ChevronRight, Ellipsis, Gauge, List, Plus, Search, SlidersHorizontal, UsersRound, X } from "lucide-react";
import { useUpdateFinanceCategory, type FinanceEntry, type FinanceCategory, type FinanceKind, type FinancePayrollRow } from "@/lib/api/finance";
import { toast } from "@/lib/toast";
import { BottomTabs } from "@/mobile/BottomTabs";
import { fmtMoney, type FinanceTab } from "./Finance";
import { plural } from "./EntryDialog";
import { FinanceFlows } from "./FinanceFlows";
import { operations, budgetUse, total, type Operation } from "./financeReport";
import { FlowTotals, Chart, BudgetMeter, Journal, signed } from "./FinanceWidgets";
import { FinanceDialog } from "./FinanceDialog";
import "./financeDesk.css";
import "./financeTools.css";
import { OverviewSettings, useOverviewLayout } from "./OverviewSettings";
import { OverviewTotals } from "./OverviewTotals";
import { initialLayout } from "./overviewLayout";
import "./overviewLayout.css";

const tabs = [
  ["overview","Обзор",ChartPie], ["operations","Операции",List],
  ["budgets","Бюджеты",Gauge], ["payroll","Зарплаты",UsersRound],
] as const;
const tools = [
  ["analysis","Динамика и сравнение периодов",ChartNoAxesCombined], ["recurring","Постоянные платежи",Repeat],
  ["categories","Категории и лимиты",Tags], ["payroll","Сотрудники и начисления",UsersRound],
] as const;

type Props = {
  tab: FinanceTab; setTab: (tab:FinanceTab)=>void;
  embedded:boolean; loading:boolean; failed:boolean;
  range:{from:string;to:string;label:string;sub:string};
  entries:FinanceEntry[]; categories:FinanceCategory[]; payroll:FinancePayrollRow[];
  payrollTotal:number; payrollByPeriod:Wages; review?:PayrollPeriod[];
  periods:string[]; choice:PeriodChoice; onPeriod:(v:PeriodChoice)=>void; children:ReactNode;
};

export function FinanceDesk({ range, tab, setTab, embedded, entries, categories, payroll, review, payrollTotal,
  payrollByPeriod, loading, failed, periods, choice, onPeriod, children }:Props) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (embedded) setSlot(document.getElementById("finance-header"));
  }, [embedded]);
  const [dialog, show] = useState<"period"|"tools"|"view"|"bill"|"limit"|null>(null);
  const [editor, edit] = useState<{kind:FinanceKind; entry?:FinanceEntry; initialCategory?:number}>();
  const [budgetId, setBudgetId] = useState<number>();
  const [query, search] = useState<string>();
  const [filter, select] = useState<{name:string; key:"group"|"category"}>();
  const [back, setBack] = useState<FinanceTab>("overview");
  const head = useRef<HTMLDivElement>(null);
  const rows = useMemo(()=>operations(entries,categories,payrollByPeriod),[entries,categories,payrollByPeriod]);
  const budgets = useMemo(()=>budgetUse(rows,categories,periods),[rows,categories,periods]);
  const budget = budgets.find(b=>b.id===budgetId) ?? budgets[0];
  const incomes = rows.filter(r=>r.kind==="income");
  const expenses = rows.filter(r=>r.kind==="expense");
  const income = total(incomes), expense=total(expenses);
  const approved = total(expenses.filter(r=>r.key.startsWith("bonus-")));
  const value = income-expense;
  const settings = useOverviewLayout();
  const layout = settings.query.data ?? initialLayout;
  const figures = {income,expense,incomeCount:incomes.length,salaries:payrollTotal,from:range.from,to:range.to,rows};
  const flows = (["income", "expense"] as const).filter(kind=>layout[kind]);
  const isJournal = tab==="operations" || tab==="income" || tab==="expense";
  const active = isJournal ? "operations" : tab;
  const tool = tools.find(t=>t[0]===tab && tab!=='payroll');
  const visible = rows.filter(row=>(tab==="operations"||row.kind===tab)
    && (!filter || row[filter.key]===filter.name)
    && (!query || [row.name,row.category,row.description,row.group,row.amount,row.at,row.entry?.note]
      .join(" ").toLowerCase().includes(query.trim().toLowerCase())));
  const plus = total(visible.filter(r=>r.kind==="income")), minus = total(visible.filter(r=>r.kind==="expense"));
  const change = (next:FinanceTab, name="", key:"group"|"category"="category") => {
    if (!tool && tools.some(t=>t[0]===next)) setBack(tab);
    search(undefined);
    select(name ? {name,key} : undefined);
    show(null);
    setTab(next);
    if (head.current && head.current.getBoundingClientRect().top < 0) head.current.scrollIntoView({block:"start"});
  };
  const open = (row:Operation) => {
    const e = row.entry;
    if (!e) return change("payroll");
    edit({kind:e.kind,entry:e});
  };
  const actions = <div className="fd-actions">
    <button onClick={()=>edit({kind:"income"})}><Plus size={18}/>Приход</button>
    <button onClick={()=>edit({kind:"expense"})}><Plus size={18}/>Расход</button>
  </div>;
  const dates = <button className="fd-date" onClick={()=>show("period")}><CalendarDays size={17}/>{range.label}
    <span>{range.from.slice(0,4)}{range.to.slice(0,4)!==range.from.slice(0,4) ? " – "+range.to.slice(0,4) : ""}</span></button>;
  const more = <button className="fd-more" aria-label="Другие разделы финансов" onClick={()=>show("tools")}><Ellipsis size={22}/></button>;
  const customize = <button className="fv-trigger" aria-label="Вид обзора" title="Вид обзора" onClick={()=>show("view")}>
    <SlidersHorizontal size={17}/><span>Вид обзора</span>
  </button>;
  const nav = <nav className="fd-nav" aria-label="Финансы">
    {tabs.map(([id,label,Icon])=><button key={id} aria-current={active===id?"page":undefined} onClick={()=>change(id)}>
      <Icon size={16}/>{label}</button>)}
  </nav>;
  const controls = <div className="fd-controls">{dates}{more}</div>;
  return <div ref={head} className={"fd"+(embedded?" fd-embedded":"")}>
    <div className="fd-top">{nav}{!embedded && tab==="overview" && customize}{embedded&&!slot&&controls}
      {embedded&&slot&&createPortal(<div className="fd-mobile-tools">
        <button onClick={()=>show("period")} aria-label={"Расчётный период "+range.label}>
          <b>Финансы</b><span>{range.label}<CalendarDays size={13}/></span>
        </button><div className="fv-actions">{tab==="overview"&&customize}{more}</div>
      </div>,slot)}</div>
    {!embedded&&<header className="fd-title"><div><h1>Финансы</h1>{dates}</div>{more}{actions}</header>}
    {embedded&&<BottomTabs phone>{actions}</BottomTabs>}
    {failed ? <p role="alert" className="fd-empty">Не удалось загрузить отчёт. <button onClick={()=>window.location.reload()}>Повторить</button></p> :
    loading ? <SectionLoader label="Загружаем операции…"/> :
    tool ? <>
      <div className="fw-title"><button className="fw-link" aria-label="Назад" onClick={()=>change(back)}><ChevronLeft size={20}/></button><h2>{tool[1]}</h2></div>
      {tab==="categories"?<FinanceCategories categories={categories} rows={rows} onOpen={open} periods={periods}
        initial={back==="income"?"income":"expense"} onAdd={(kind,initialCategory)=>edit({kind,initialCategory})}
        onBudget={id=>{setBudgetId(id);change("budgets")}}/>:
        tab==="recurring"?<FinanceRecurringList categories={categories} rows={rows} onOpen={open}/>:children}
    </> : tab==="overview" ? <>
      <OverviewTotals data={figures} view={layout.view} onOpen={kind=>kind==="result"?show("bill"):change(kind)}/>
      {flows.length>0&&<div className="fd-duo" data-single={flows.length===1}>
        {flows.map(kind => {
          const incoming = kind === "income";
          const caption = incoming ? "Структура приходов" : "Структура расходов";
          return <section key={kind} aria-label={caption} className="fd-card fd-structure" data-flow={kind}>
            <div className="fd-heading">
              <h2>{caption}</h2>
              <button onClick={()=>change(kind)}>{incoming ? "Все приходы" : "Все расходы"} <ArrowRight/></button>
            </div>
            <Chart key={range.from + range.to} rows={incoming ? incomes : expenses} onFilter={name=>change(kind,name)}/>
          </section>;
        })}
      </div>}
      {layout.budgets&&<section className="fd-card fd-budgets">
          <div className="fd-heading"><h2>Бюджеты</h2><button onClick={()=>change("budgets")}>Все бюджеты <ArrowRight/></button></div>
          <div className="fd-budget-grid">
          {budgets.slice(0,3).map(b=><button className="fd-budget" key={b.id} onClick={()=>{setBudgetId(b.id);change("budgets")}}>
            <span className="fd-split">{b.name}<ChevronRight size={16}/></span>
            {b.periods.slice(0,2).map(p=><div key={p.at}>{b.periods.length>1&&<small>С {p.at.split("-").reverse().join(".")}</small>}
              <BudgetMeter spent={p.spent} limit={b.limit}/></div>)}
            {b.periods.length>2&&<small>Ещё периодов · {b.periods.length-2}</small>}
          </button>)}
          {!budget&&<button className="fd-back" onClick={()=>change("categories")}><Plus size={16}/>Задать лимит расходов</button>}
          </div>
      </section>}
      {layout.journal&&<section className="fd-card fv-journal">
        <div className="fd-heading"><h2>Операции</h2><button onClick={()=>change("operations")}>Весь журнал <ArrowRight/></button></div>
        <Journal rows={rows.slice(0,5)} onOpen={open}/>
      </section>}
      <button className="fd-back" onClick={()=>change("analysis")}>Динамика и сравнение периодов <ArrowRight size={17}/></button>
    </> : isJournal ? <>
      <div className="fd-toolbar">
        <div className="fd-segments">
          {([["operations","Все"],["income","Приход"],["expense","Расход"]] as const).map(([id,label])=>
            <button key={id} className={id} aria-pressed={tab===id} onClick={()=>change(id)}>{label}</button>)}
        </div>
        <button aria-label="Поиск операций" aria-expanded={query!=null} onClick={()=>search(query==null?"":undefined)}><Search size={20}/></button>
      </div>
      {query!=null&&<input className="fd-input" type="search" autoFocus aria-label="Поиск" placeholder="Название, категория или сумма" value={query} onChange={e=>search(e.target.value)}/>}
      {filter&&<button className="fd-back" onClick={()=>select(undefined)}>{filter.name}<X size={16}/></button>}
      <section className="fd-card fd-report">
        <div className="fd-split"><h2>{tab==="income"?"Приход":tab==="expense"?"Расход":"Операции"} за период</h2>
          <small>{visible.length} {plural(visible.length,"операция","операции","операций")}</small></div>
        <strong className={plus>minus?"fd-plus":plus<minus?"fd-minus":""}>{signed(plus-minus)}</strong>
        {tab==="operations" ? <FlowTotals income={plus} expense={minus}
          incomeCount={visible.filter(r=>r.kind==="income").length} salaries={total(visible.filter(r=>!r.entry))} onSelect={k=>setTab(k)}/> :
          !!visible.length && <Chart compact rows={visible} onFilter={name=>select(filter?.name===name ? undefined : {name,key:"group"})}/>}
      </section>
      <section className="fd-card fd-list"><Journal rows={visible} onOpen={open} byDay/></section>
    </> : tab==="budgets" ? <>
      <div className="fd-toolbar">
        <div className="fd-segments fd-budget-tabs">{budgets.map(b=>
          <button key={b.id} aria-pressed={b.id===budget?.id} onClick={()=>setBudgetId(b.id)}>{b.name}</button>)}</div>
        <button aria-label="Категории и лимиты" onClick={()=>change("categories")}><SlidersHorizontal size={19}/></button>
      </div>
      {budget ? <div className="fd-detail">
        <section className="fd-card fd-detail-budget">
          <div className="fd-heading"><h2>{budget.name}</h2><button onClick={()=>show("limit")}><SlidersHorizontal/> Лимит</button></div>
          {budget.periods.map(p=><div key={p.at} className="fd-month">
            {budget.periods.length>1&&<b>С {p.at.split("-").reverse().join(".")}</b>}
            <span>{p.left<0?"Сверх лимита":"Доступно"}</span>
            <strong className={p.left<0?"fd-minus":"fd-plus"}>{fmtMoney(Math.abs(p.left))}</strong>
            <BudgetMeter spent={p.spent} limit={budget.limit}/>
          </div>)}
          <div className="fd-split"><span>Расход за период</span><b>{fmtMoney(total(budget.expenses))}</b></div>
        </section>
        <section className="fd-card">
          <div className="fd-heading"><h2>Расходы</h2><button onClick={()=>edit({kind:"expense",initialCategory:budget.id})}><Plus/> Добавить</button></div>
          <Journal rows={budget.expenses} onOpen={open}/>
        </section>
      </div> : <section className="fd-card"><h2>Месячный лимит ещё не задан</h2>
        <button className="fd-back" onClick={()=>change("categories")}>Выбрать категорию <ArrowRight size={17}/></button></section>}
      <button className="fd-back" onClick={()=>change("categories")}>Настроить категории и лимиты <ChevronRight size={16}/></button>
    </> : <FinancePayroll rows={payroll} expense={expense} review={review}/>}
    {dialog==="view"&&<OverviewSettings settings={settings} data={figures} onClose={()=>show(null)}/>}
    {dialog==="tools"&&<FinanceDialog title="Финансы" onClose={()=>show(null)}>
      <button className="fd-option fw-option" onClick={()=>show("view")}><SlidersHorizontal size={20}/>Вид обзора<ChevronRight size={16}/></button>
      {tools.map(([id,label,Icon])=><button className="fd-option fw-option" key={id} onClick={()=>change(id)}><Icon size={20}/>{label}<ChevronRight size={16}/></button>)}
    </FinanceDialog>}
    {dialog==="period"&&<FinanceDialog title="Расчётный период" onClose={()=>show(null)}>
      <PeriodBar value={choice} onApply={v=>{onPeriod(v); show(null)}}/>
    </FinanceDialog>}
    {dialog==="bill"&&<FinanceDialog title="Расчёт итога" onClose={()=>show(null)}>
      <div className="fd-split"><span>Приход</span><b className="fd-plus">{signed(income)}</b></div>
      <div className="fd-split"><span>Расходы без зарплат</span><b className="fd-minus">{signed(payrollTotal-expense)}</b></div>
      <div className="fd-split"><span>До вычета зарплат</span><b>{signed(value+payrollTotal)}</b></div>
      <div className="fd-split"><span>Зарплаты</span><b className="fd-minus">{signed(approved-payrollTotal)}</b></div>
      {!!approved&&<div className="fd-split"><span>Премии с продаж</span><b className="fd-minus">{signed(-approved)}</b></div>}
      <div className="fd-split"><b>Итог периода</b><b>{signed(value)}</b></div>
      <button className="fd-primary" onClick={()=>change("analysis")}>Сравнить с прошлым периодом</button>
    </FinanceDialog>}
    {dialog==="limit"&&budget&&<Limit budget={budget} onClose={()=>show(null)}/>}
    {editor&&<FinanceFlows {...editor} categories={categories} bounds={range} entries={entries} onClose={()=>edit(undefined)}/>}
  </div>;
}

function Limit({budget,onClose}:{budget:ReturnType<typeof budgetUse>[number];onClose:()=>void}){
  const {id,name,limit,periods}=budget;
  const [amount, setAmount] = useState(String(limit));
  const update = useUpdateFinanceCategory();
  const state=useSaving();
  const save=(value:number|null)=>state.save(async()=>{
    await update.mutateAsync({id,monthlyBudget:value});
    onClose();
    toast.success(value==null?"Лимит снят":"Лимит сохранён",name);
  });
  return <Editor title={name} state={state} onClose={onClose} onSave={()=>save(+amount)}
    disabled={invalidAmount(amount)||!amount||+amount===limit} submit="Сохранить лимит"
    remove={{label:"Снять лимит",detail:"Категория «"+name+"» останется в расходах. Контроль бюджета отключится.",run:()=>save(null)}}>
    <Amount label="Лимит на расчётный месяц" value={amount} onChange={setAmount} required/>
    {!invalidAmount(amount)&&!!amount&&periods.map(p=><div key={p.at}>
      {periods.length>1&&<b>С {p.at.split("-").reverse().join(".")}</b>}
      <BudgetMeter spent={p.spent} limit={+amount}/>
    </div>)}
  </Editor>;
}
