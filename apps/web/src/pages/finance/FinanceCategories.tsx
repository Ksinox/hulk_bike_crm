import { useRef, useState } from "react";
import { ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight, Pencil, Plus, Search, X } from "lucide-react";
import {
  useCreateFinanceCategory, useDeleteFinanceCategory, useUpdateFinanceCategory,
  type FinanceCategory, type FinanceKind,
} from "@/lib/api/finance";
import { toast } from "@/lib/toast";
import { fmtMoney } from "./Finance";
import { Amount, Editor, invalidAmount, Jump, useSaving } from "./FinanceForm";
import { budgetUse, categoryRows, duplicateCategory, type Operation, total } from "./financeReport";
import { BudgetMeter, Journal, signed } from "./FinanceWidgets";
import { plural } from "./EntryDialog";

const source={sale:"Из продаж техники",debtor:"Из дел должников",buyout:"Из аренды с выкупом"};
type Group=ReturnType<typeof categoryRows>[number];
function description(g:Group){
  if(g.id===-3) return "Подтверждено директором";
  if(g.id===-1) return "Из начислений";
  if(!g.cat) return "Ранее внесённые операции";
  if(g.cat.systemKey) return source[g.cat.systemKey];
  if(g.cat.kind==="income") return g.list.length ? g.list.length+" "+plural(g.list.length,"операция","операции","операций") : "Нет операций";
  return [g.cat.fixed?"Постоянные":"Переменные",g.cat.monthlyBudget!=null?"лимит\u00a0"+fmtMoney(g.cat.monthlyBudget).replaceAll(" ","\u00a0"):""].filter(Boolean).join(" · ");
}

export function FinanceCategories({categories,rows,onOpen,onAdd,onBudget,initial,periods}:{
  categories:FinanceCategory[];rows:Operation[];onOpen:(r:Operation)=>void;
  onAdd:(kind:FinanceKind,id:number)=>void;onBudget:(id:number)=>void;initial:FinanceKind;periods:string[];
}){
  const [kind,select]=useState(initial);
  const [query,search]=useState<string>();
  const [editor,edit]=useState<FinanceCategory|"new">();
  const [id,pick]=useState<number>();
  const from=useRef<HTMLButtonElement|null>(null), detail=useRef<HTMLElement>(null);
  const income=kind==="income";
  const all=categoryRows(kind,categories,rows);
  const groups=all.filter(g=>!query||g.name.toLowerCase().includes(query.trim().toLowerCase()));
  const active=groups.find(g=>g.id===id)??groups[0];
  const sum=total(rows.filter(r=>r.kind===kind));
  const budgets=budgetUse(rows,categories,periods);
  const budget=budgets.find(b=>b.id===active?.id);
  const cat=active?.cat;
  const tone=income?"fd-plus":"fd-minus";
  function focusDetail(){
    requestAnimationFrame(()=>{
      if(detail.current?.querySelector<HTMLElement>(".fw-return")?.offsetWidth) {
        detail.current.focus({preventScroll:true});
        detail.current.scrollIntoView({block:"start"});
      } else detail.current?.scrollTo(0,0);
    });
  }
  function reset(){
    pick(undefined);
    requestAnimationFrame(()=>{from.current?.focus();from.current?.scrollIntoView({block:"nearest"})});
  }
  return <div className="fw-categories" data-detail={id!=null&&!!active} onKeyDown={e=>{
    if(e.key==="Escape"&&!editor&&id!=null&&detail.current?.querySelector<HTMLElement>(".fw-return")?.offsetWidth)reset();
  }}>
    <section className="fd-card fw-directory">
      <div className="fd-toolbar">
        <div className="fd-segments fw-choice">
          <button className="income" aria-pressed={income} onClick={()=>{select("income");pick(undefined);search(undefined)}}><ArrowUpRight size={17}/>Приход</button>
          <button className="expense" aria-pressed={!income} onClick={()=>{select("expense");pick(undefined);search(undefined)}}><ArrowDownRight size={17}/>Расход</button>
        </div>
        <button aria-label="Поиск категорий" aria-expanded={query!==undefined} onClick={()=>search(query===undefined?"":undefined)}>{query===undefined?<Search size={19}/>:<X size={19}/>}</button>
      </div>
      {query!==undefined&&<input autoFocus type="search" className="fd-input" aria-label="Название категории" placeholder="Найти категорию"
        value={query} onChange={e=>{search(e.target.value);pick(undefined)}} onKeyDown={e=>{if(e.key==="Escape")search(undefined)}}/>}
      <div className="fd-heading"><h2 className={tone}>{fmtMoney(sum)}</h2>
        <button onClick={()=>edit("new")}><Plus/> Категория</button></div>
      {groups.map(g=><button key={g.id} type="button" className="fw-row fw-cat" data-picked={active?.id===g.id}
        onClick={e=>{from.current=e.currentTarget;pick(g.id);focusDetail()}}>
        <span><b>{g.name}</b><small>{description(g)}</small></span>
        <span className={"fw-value "+(g.amount?tone:"fw-muted")}>{fmtMoney(g.amount)}</span><ChevronRight size={16}/>
        <span className={"fw-share "+tone} aria-hidden="true"><i style={{width:(g.amount/Math.max(sum,1)*100)+"%"}}/></span>
      </button>)}
      {!groups.length&&<p className="fd-empty">{query?"Категория не найдена":"Добавьте первую категорию"}</p>}
    </section>
    {active&&<section ref={detail} className="fd-card fw-drill" tabIndex={-1} aria-label={active.name}>
      <button className="fw-return fw-link" onClick={reset}><ChevronLeft size={17}/>Все категории</button>
      <div className="fd-heading"><h2>{active.name}</h2>
        {cat&&!cat.systemKey&&<button onClick={()=>edit(cat)}><Pencil/> Изменить</button>}</div>
      <div className="fw-balance"><strong className={tone}>{signed(income?active.amount:-active.amount)}</strong>
        <small>{sum?Math.round(active.amount/sum*100):0}% {income?"прихода":"расходов"}</small></div>
      {cat?.systemKey&&<p className="fw-hint">{description(active)}. Суммы учитываются автоматически.</p>}
      {budget&&<div className="fw-meter">
        <Jump onClick={()=>onBudget(budget.id)}>Бюджет на месяц <b>{fmtMoney(budget.limit)}</b></Jump>
        {budget.periods.length===1&&<BudgetMeter limit={budget.limit} spent={active.amount}/>}
      </div>}
      <div className="fd-heading"><h3>Операции · {active.list.length}</h3>
        {cat&&!cat.systemKey&&<button onClick={()=>onAdd(kind,cat.id)}><Plus/> {income?"Приход":"Расход"}</button>}</div>
      <Journal rows={active.list} onOpen={onOpen}/>
    </section>}
    {editor&&<CategoryEditor kind={kind} cat={editor==="new"?undefined:editor} categories={categories}
      close={()=>edit(undefined)} done={next=>{edit(undefined);search(undefined);pick(next);if(next)focusDetail()}}/>}
  </div>;
}

function CategoryEditor({cat,kind,categories,close,done}:{cat?:FinanceCategory;kind:FinanceKind;categories:FinanceCategory[];close:()=>void;done:(id?:number)=>void}){
  const [name,setName]=useState(cat?.name??"");
  const [limit,setLimit]=useState(cat?.monthlyBudget?.toString()??"");
  const [fixed,setFixed]=useState(!!cat?.fixed);
  const create=useCreateFinanceCategory(),update=useUpdateFinanceCategory(),drop=useDeleteFinanceCategory(),state=useSaving();
  const expense=kind==="expense";
  const clean=name.trim().replace(/\s+/g," ");
  const duplicate=duplicateCategory(categories,kind,clean,cat?.id);
  const save=()=>{
    if(!clean)return state.setError("Укажите название категории");
    if(duplicate)return state.setError("Такое название уже есть");
    void state.save(async()=>{
      const values={name:clean,fixed,monthlyBudget:expense&&limit!==""?+limit:null};
      const {item}=cat? await update.mutateAsync({id:cat.id,...values}):await create.mutateAsync({kind,...values});
      done(item.id);toast.success(cat?"Категория обновлена":"Категория добавлена",item.name);
    });
  };
  return <Editor title={cat?"Настройки категории":expense?"Новая категория расхода":"Новая категория прихода"}
    state={state} onClose={close} submit={cat?"Сохранить":"Добавить категорию"} onSave={save} disabled={invalidAmount(limit)}
    remove={cat?{label:"Убрать категорию",detail:"«"+cat.name+"» исчезнет из списков. Прошлые операции останутся в отчёте без категории.",
      run:()=>state.save(async()=>{await drop.mutateAsync(cat.id);done();toast.success("Категория убрана")})}:undefined}>
    <label>Название<input className="fd-input" maxLength={120} required value={name} onChange={e=>setName(e.target.value)}/></label>
    {expense&&<>
      <Amount label="Лимит на расчётный месяц" value={limit} onChange={setLimit} placeholder="Без лимита"/>
      <div className="fd-segments fw-choice">
        <button type="button" aria-pressed={!fixed} onClick={()=>setFixed(false)}>Переменные</button>
        <button type="button" aria-pressed={fixed} onClick={()=>setFixed(true)}>Постоянные</button>
      </div>
      <p className="fw-hint">Тип расхода влияет на отчёт. Для автоматического повтора откройте «Постоянные платежи».</p>
    </>}
  </Editor>;
}
