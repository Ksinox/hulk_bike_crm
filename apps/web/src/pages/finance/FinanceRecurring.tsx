import { SectionLoader } from "@/components/SectionLoader";
import { useState } from "react";
import { ChevronRight, Pause, Plus, Repeat, X } from "lucide-react";
import { currentBillingPeriod } from "@/lib/billingPeriod";
import { toast } from "@/lib/toast";
import {
  useCreateFinanceCategory, useCreateFinanceRecurring, useDeleteFinanceRecurring, useFinanceRecurring,
  useUpdateFinanceRecurring, type FinanceCategory, type FinanceRecurring,
} from "@/lib/api/finance";
import { fmtMoney, keyOfPeriod } from "./Finance";
import { Amount, Editor, fullDate, invalidAmount, useSaving } from "./FinanceForm";
import { Journal } from "./FinanceWidgets";
import { duplicateCategory, type Operation, total } from "./financeReport";

export function FinanceRecurringList({categories,rows,onOpen}:{categories:FinanceCategory[];rows:Operation[];onOpen:(r:Operation)=>void}){
  const query=useFinanceRecurring();
  const [dialog,edit]=useState<FinanceRecurring|"new">();
  const items=query.data??[];
  const enabled=items.filter(i=>i.active);
  const monthly=enabled.reduce((s,i)=>s+i.amount,0);
  const expenses=rows.filter(r=>r.entry?.source==="recurring"&&r.kind==="expense");
  const cats=categories.filter(c=>c.kind==="expense");
  if(query.isError)return <button className="fw-link" onClick={()=>query.refetch()}>Загрузить платежи повторно</button>;
  if(query.isLoading)return <SectionLoader compact label="Загружаем платежи…"/>;
  return <div className="fd-detail">
    <section className="fd-card">
      <div className="fd-heading"><h2>Каждый месяц</h2><button onClick={()=>edit("new")}><Plus/> Добавить</button></div>
      <div className="fw-balance"><strong>{fmtMoney(monthly)}</strong><small>Активных платежей · {enabled.length}</small></div>
      {[...items].sort((a,b)=>Number(b.active)-Number(a.active)||b.amount-a.amount).map(i=>{
        const category=cats.find(c=>c.id===i.categoryId)?.name;
        return <button className="fw-row" key={i.id} onClick={()=>edit(i)}>
          <span className="fw-initial" data-paused={!i.active}>{i.active?<Repeat size={19}/>:<Pause size={18}/>}</span>
          <span><b>{i.name}</b><small>{i.active?(category&&category!==i.name?category:"С "+fullDate(i.startPeriod)):"На паузе"}</small></span>
          <span className={"fw-value "+(!i.active?"fw-muted":"")}>{fmtMoney(i.amount)}</span><ChevronRight size={17}/>
        </button>
      })}
      {!items.length&&<p className="fd-empty">Добавьте регулярные расходы, например аренду помещения.</p>}
    </section>
    <section className="fd-card">
      <h2>В расходах за выбранные даты</h2>
      <div className="fw-balance"><strong className="fd-minus">{fmtMoney(total(expenses))}</strong></div>
      <Journal rows={expenses} onOpen={onOpen}/>
    </section>
    {dialog&&<RecurringEditor item={dialog==="new"?undefined:dialog} cats={cats} close={()=>edit(undefined)}/>}
  </div>;
}

function RecurringEditor({item,cats,close}:{item?:FinanceRecurring;cats:FinanceCategory[];close:()=>void}){
  const state=useSaving(),create=useCreateFinanceRecurring(),update=useUpdateFinanceRecurring(),drop=useDeleteFinanceRecurring(),addCat=useCreateFinanceCategory();
  const [name,setName]=useState(item?.name??""),[amount,setAmount]=useState(item?.amount.toString()??"");
  const [category,select]=useState(item?.categoryId?.toString()??"");
  const [active,toggle]=useState(item?.active??true);
  const [adding,add]=useState(false),[newName,setNewName]=useState("");
  const first=keyOfPeriod(currentBillingPeriod());
  const clean=name.trim();
  const changed=!!item&&(item.name!==clean||item.categoryId!==+category||+amount!==item.amount);
  const save=()=>{
    if(!clean)return state.setError("Укажите название платежа");
    if(!cats.some(c=>c.id===+category))return state.setError("Выберите категорию");
    void state.save(async()=>{
      if(item){
        // При паузе или переименовании не затираем разовые поправки к сумме.
        await update.mutateAsync({id:item.id,active,
          ...(item.amount!==+amount?{amount:+amount}:{}),
          ...(item.name!==clean?{name:clean}:{}),
          ...(item.categoryId!==+category?{categoryId:+category}:{})});
      }else await create.mutateAsync({name:clean,categoryId:+category,amount:+amount,kind:"expense",startPeriod:first});
      close();
      toast.success(active?"Платёж сохранён":"Повтор приостановлен",clean);
    });
  };
  function addCategory(){
    if(!newName.trim())return state.setError("Введите название категории");
    if(duplicateCategory(cats,"expense",newName))return state.setError("Такая категория уже есть");
    void state.save(async()=>{
      const {item:cat}=await addCat.mutateAsync({kind:"expense",name:newName.trim(),fixed:true});
      select(String(cat.id));add(false);setNewName("");
    });
  }
  return <Editor title={item?"Постоянный платёж":"Новый платёж"} onClose={close} state={state} onSave={adding?addCategory:save}
    disabled={!adding&&(invalidAmount(amount)||!!item&&!changed&&active===item.active)}
    submit={adding?"Создать категорию":item?"Сохранить":"Добавить платёж"}
    warning={adding?undefined:!item?"С "+fullDate(first)+" и в начале каждого следующего периода.":
      changed?"Изменения затронут текущий и следующие периоды. Прошлые расходы сохранятся.":
      active?"Расход учитывается в начале каждого периода.":"Новые расходы не появятся. Уже внесённые останутся."}
    remove={item&&!adding?{label:"Убрать платёж",detail:"Повтор «"+item.name+"» прекратится. Внесённые расходы останутся.",
      run:()=>state.save(async()=>{await drop.mutateAsync(item.id);close();toast.success("Платёж убран")})}:undefined}>
    {adding?<><label>Новая категория<input className="fd-input" maxLength={120} required value={newName} onChange={e=>setNewName(e.target.value)}/></label>
      <button className="fw-link" type="button" onClick={()=>{add(false);state.setError("")}}><X size={15}/>Отмена</button></>:<>
    <label>Название<input className="fd-input" required maxLength={200} value={name} onChange={e=>setName(e.target.value)}/></label>
    <Amount label="Сумма за месяц" required value={amount} onChange={setAmount}/>
    <label>Категория<select className="fd-input" required value={category} onChange={e=>{if(e.target.value==="new")add(true);else select(e.target.value)}}>
      <option value="">Выберите категорию</option>
      <option value="new">+ Новая категория</option>
      {cats.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
    </select></label>
    {item&&<button type="button" className="fw-toggle" role="switch" aria-checked={active} onClick={()=>toggle(!active)}>Повторять каждый месяц<i/></button>}
    </>}
  </Editor>;
}
