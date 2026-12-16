import { useState } from "react";
import { ChevronRight, Plus, Link2 } from "lucide-react";
import { BonusInbox, BonusLink, BonusSheet, type BonusPage } from "./FinanceBonus";
import { currentBillingPeriod, periodFor } from "@/lib/billingPeriod";
import { toast } from "@/lib/toast";
import {
  useFinancePeople, useCreateFinancePerson, useDeleteFinancePerson, useUpdateFinancePayroll,
  type FinancePayrollRow, type FinancePerson, type PayrollPeriod,
} from "@/lib/api/finance";
import { fmtMoney, keyOfPeriod } from "./Finance";
import { Bill } from "./FinanceWidgets";
import { Amount, Editor, fullDate, initials, invalidAmount, Jump, useSaving } from "./FinanceForm";
import { FinanceDialog } from "./FinanceDialog";


type Row=FinancePayrollRow;
function label(row:Row){
  const period=periodFor(new Date(row.periodKey+"T12:00:00"));
  const end=new Date(+period.end-1);
  return fullDate(row.periodKey)+" – "+end.toLocaleDateString("ru-RU");
}
const current=()=>keyOfPeriod(currentBillingPeriod());
const salaryMax=100_000_000;

export function FinancePayroll({rows,expense,review}:{rows:Row[];expense:number;review?:PayrollPeriod[]}){
  const [page,show]=useState<BonusPage>();
  const period=review?.find(p=>p.key===page?.period.key);
  const target=rows.find(r=>r.id===page?.row?.id);
  const linked=period?.sellers.find(s=>s.rowId===target?.id);
  const link=(row:Row)=>{
    const at=review!.find(p=>p.key===row.periodKey)!;
    const seller=at.sellers.find(s=>s.rowId===row.id);
    close();
    show({row,period:at,seller,linking:!row.confirmed&&!seller?.deals.length});
  };
  const people=useFinancePeople();
  const [dialog,open]=useState<Row|"new"|"summary">();
  const close=()=>{open(undefined);show(undefined)};
  const periods=[...new Set(rows.map(r=>r.periodKey))].sort().reverse();
  const salary=rows.reduce((s,p)=>s+p.salary,0);
  const bonuses=rows.reduce((s,p)=>s+p.salesBonus,0);
  const total=salary+bonuses;
  const person=(r:Row)=>people.data?.find(p=>p.id===r.personId);
  return <div className="fd-detail fw-pay">
    <div className="fb-column"><section className="fd-card fd-wages">
      <Bill salary caption="Начислено за период" value={total} line={(expense?Math.round(total/expense*100):0)+"% всех расходов"} onClick={()=>open("summary")}/>
      <div className="fd-split"><span>Оклады</span><b>{fmtMoney(salary)}</b></div>
      <div className="fd-split"><span>Начисленные премии</span><b>{fmtMoney(bonuses)}</b></div>
    </section>
      {review&&!!rows.length&&<BonusInbox rows={rows} periods={review} open={show}/>}
    </div>
    <section className="fd-card">
      <div className="fd-heading"><h2>Сотрудники</h2><button onClick={()=>open("new")}><Plus/> Добавить</button></div>
      {people.isError && <p role="alert">Не удалось загрузить должности. <button className="fw-link" onClick={()=>people.refetch()}>Повторить</button></p>}
      {!periods.length&&<p className="fd-empty">За эти даты нет начислений. Зарплата учитывается в первый день расчётного периода.</p>}
      {periods.map(at=><div key={at}>
        {periods.length>1&&<div className="fw-group">С {fullDate(at)}</div>}
        {rows.filter(r=>r.periodKey===at).map(r=><button type="button" className="fw-row" key={r.id} onClick={()=>open(r)}>
          <span className="fw-initial" aria-hidden>{initials(r.personName)}</span>
          <span><b>{r.personName}</b><small>{person(r)?.role || "Оклад"}</small></span>
          <span className="fw-value">{fmtMoney(r.salary+r.salesBonus)}
            {!!r.salesBonus && <small>Премия {fmtMoney(r.salesBonus)}</small>}</span>
          <ChevronRight size={17}/>
        </button>)}
      </div>)}
    </section>
    {dialog==="new"&&<AddPerson people={people.data??[]} close={close}/>}
    {typeof dialog==="object"&&<PayEditor row={dialog} person={person(dialog)} close={close} link={review?()=>link(dialog):undefined}/>}
    {page?.linking&&<BonusLink page={page} rows={rows} close={close} current={current()} review={show}/>}
    {page&&!page.linking&&target&&period&&linked&&<BonusSheet page={{row:target,seller:linked,period}} periodLabel={label(target)}
      close={close} link={()=>show({row:target,period,seller:linked,linking:true})}/>}
    {dialog==="summary"&&<FinanceDialog title="Расчёт зарплат" onClose={close}>
      {periods.map(at=>{
        const list=rows.filter(r=>r.periodKey===at);
        return <div key={at}>
          <div className="fw-group">{label(list[0]!)}</div>
          {list.map(r=><button key={r.id} className="fd-split fw-summary-row" onClick={()=>open(r)}>
            <span>{r.personName}<small>{fmtMoney(r.salary)} + {fmtMoney(r.salesBonus)}</small></span>
            <b>{fmtMoney(r.salary+r.salesBonus)}</b><ChevronRight size={16}/>
          </button>)}
        </div>})}
      <div className="fw-result"><span>В расходах</span><b>{fmtMoney(total)}</b></div>
    </FinanceDialog>}
  </div>;
}

function AddPerson({people,close}:{people:FinancePerson[];close:()=>void}){
  const create=useCreateFinancePerson();
  const state=useSaving();
  const [name,setName]=useState(""), [role,setRole]=useState("");
  const [salary,setSalary]=useState("");
  function save(){
    const clean=name.trim();
    if(!clean) return state.setError("Введите имя сотрудника");
    if(people.some(p=>p.name.toLowerCase()===clean.toLowerCase())) return state.setError("Такое имя уже есть. Добавьте фамилию.");
    void state.save(async()=>{
      await create.mutateAsync({name:clean,role:role.trim()||null,salaryDefault:+salary});
      close();
      toast.success("Сотрудник добавлен",clean+" · с "+fullDate(current()));
    });
  }
  return <Editor title="Новый сотрудник" onClose={close} state={state} onSave={save} submit="Добавить сотрудника"
    disabled={invalidAmount(salary,salaryMax)}
    warning={"Начисления начнутся с текущего периода, с "+fullDate(current())+". Оклад сохранится для следующих периодов."}>
    <label>Имя и фамилия<input className="fd-input" maxLength={120} required value={name} onChange={e=>setName(e.target.value)}/></label>
    <label>Должность<input className="fd-input" maxLength={120} placeholder="Необязательно" value={role} onChange={e=>setRole(e.target.value)}/></label>
    <Amount label="Оклад" value={salary} onChange={setSalary} max={salaryMax}/>
  </Editor>;
}

function PayEditor({row,person,close,link}:{row:Row;person?:FinancePerson;close:()=>void;link?:(()=>void)}){
  const state=useSaving(), update=useUpdateFinancePayroll(), drop=useDeleteFinancePerson();
  const [salary,setSalary]=useState(String(row.salary)), [bonus,setBonus]=useState(String(row.salesBonus));
  const [useSalary,rememberSalary]=useState(false);
  const [manual,setManual]=useState(!!row.salesBonus);
  const manualAllowed=!!link&&!row.saleManagerId&&!row.confirmed;
  const pay=manualAllowed?+bonus:row.salesBonus;
  const changed=+salary!==row.salary||pay!==row.salesBonus;
  const invalid=invalidAmount(salary,salaryMax)||(manualAllowed&&invalidAmount(bonus,salaryMax));
  const canRemove=person&&row.periodKey===current()&&!row.confirmed;
  const salaryDiff=!!person&&person.salaryDefault!==+salary;
  const futureSalary=salaryDiff&&useSalary;
  function save(){
    void state.save(async()=>{
      await update.mutateAsync({id:row.id,salary:+salary,rememberSalary:futureSalary,
        ...(pay!==row.salesBonus?{salesBonus:pay}:{})});
      close();
      toast.success("Начисление сохранено",row.personName+" · "+fmtMoney(+salary+pay));
    });
  }
  return <Editor title={row.personName} state={state} onClose={close} onSave={save}
    disabled={invalid||!(changed||futureSalary)}
    remove={canRemove?{label:"Исключить из ФОТ",
      detail:row.personName+". Из расходов за "+label(row)+" уйдёт "+fmtMoney(row.salary+row.salesBonus)+". Новых начислений не будет. Прошлые периоды сохранятся.",
      run:()=>state.save(async()=>{ await drop.mutateAsync(person.id); close(); toast.success("Сотрудник исключён из ФОТ") })
    }:undefined}>
    <div className="fw-calc" aria-live="polite">
      <span>{label(row)}</span>
      <strong>{invalid?"Проверьте поля":fmtMoney(+salary+pay)}</strong>
      {!invalid&&!!pay&&<span>Оклад {fmtMoney(+salary)} + премия {fmtMoney(pay)}</span>}
    </div>
    <Amount label="Оклад" value={salary} onChange={setSalary} max={salaryMax} required/>
    {salaryDiff&&<label className="fw-check"><input type="checkbox" checked={useSalary} onChange={e=>rememberSalary(e.target.checked)}/>Сохранить оклад для новых периодов</label>}
    {link&&!!row.personId&&!changed&&!futureSalary&&<Jump onClick={link}><Link2 size={18}/>{row.saleManagerId?"Премия с продаж":"Связать с продавцом"}</Jump>}
    {manualAllowed&&(manual?<Amount label="Разовая премия" value={bonus} onChange={setBonus} max={salaryMax} required/>:
      <button type="button" className="fw-link" onClick={()=>setManual(true)}><Plus size={16}/>Разовая премия</button>)}
  </Editor>;
}
