import { useState } from "react";
import { Calculator, CheckCircle2, ChevronRight, Plus, Scale } from "lucide-react";
import { useSaleDeals, type SaleDeal } from "@/lib/api/sales";
import { useSaleAccess } from "../sales/SalesAccess";
import { currentBillingPeriod, periodFor } from "@/lib/billingPeriod";
import { toast } from "@/lib/toast";
import {
  useFinancePeople, useCreateFinancePerson, useDeleteFinancePerson, useUpdateFinancePayroll,
  type FinancePayrollRow, type FinancePerson,
} from "@/lib/api/finance";
import { fmtMoney, keyOfPeriod } from "./Finance";
import { Bill, dateOf } from "./FinanceWidgets";
import { Amount, Editor, fullDate, initials, invalidAmount, Jump, useSaving } from "./FinanceForm";
import { FinanceDialog } from "./FinanceDialog";
import { bonusFor } from "./financeReport";

type Row=FinancePayrollRow;
function label(row:Row){
  const period=periodFor(new Date(row.periodKey+"T12:00:00"));
  const end=new Date(+period.end-1);
  return fullDate(row.periodKey)+" – "+end.toLocaleDateString("ru-RU");
}
const current=()=>keyOfPeriod(currentBillingPeriod());
const salaryMax=100_000_000;

export function FinancePayroll({rows,expense}:{rows:Row[];expense:number}){
  const access=useSaleAccess("showCommission");
  const people=useFinancePeople();
  const [dialog,open]=useState<Row|"new"|"compare"|"summary">();
  const close=()=>open(undefined);
  const periods=[...new Set(rows.map(r=>r.periodKey))].sort().reverse();
  const salary=rows.reduce((s,p)=>s+p.salary,0);
  const bonuses=rows.reduce((s,p)=>s+p.salesBonus,0);
  const total=salary+bonuses;
  const person=(r:Row)=>people.data?.find(p=>p.id===r.personId);
  return <div className="fd-detail fw-pay">
    <section className="fd-card fd-wages">
      <Bill salary caption="Начислено за период" value={total} line={(expense?Math.round(total/expense*100):0)+"% всех расходов"} onClick={()=>open("summary")}/>
      <div className="fd-split"><span>Оклады</span><b>{fmtMoney(salary)}</b></div>
      <div className="fd-split"><span>Премии</span><b>{fmtMoney(bonuses)}</b></div>
      {access && !!rows.length && <Jump onClick={()=>open("compare")}><Scale size={19}/>Сверить премии с продажами</Jump>}
    </section>
    <section className="fd-card">
      <div className="fd-heading"><h2>Сотрудники</h2><button onClick={()=>open("new")}><Plus/> Добавить</button></div>
      {people.isError && <p role="alert">Не удалось загрузить должности. <button className="fw-link" onClick={()=>people.refetch()}>Повторить</button></p>}
      {!periods.length&&<p className="fd-empty">За эти даты нет начислений. Зарплата учитывается в первый день расчётного периода.</p>}
      {periods.map(at=><div key={at}>
        {periods.length>1&&<div className="fw-group">С {fullDate(at)}</div>}
        {rows.filter(r=>r.periodKey===at).map(r=><button type="button" className="fw-row" key={r.id} onClick={()=>open(r)}>
          <span className="fw-initial" aria-hidden>{initials(r.personName)}</span>
          <span><b>{r.personName}</b><small>{person(r)?.role || (r.salesPct?r.salesPct+"% с продаж":"Оклад")}</small></span>
          <span className="fw-value">{fmtMoney(r.salary+r.salesBonus)}
            {!!r.salesBonus && <small>Премия {fmtMoney(r.salesBonus)}</small>}</span>
          <ChevronRight size={17}/>
        </button>)}
      </div>)}
    </section>
    {dialog==="new"&&<AddPerson people={people.data??[]} close={close}/>}
    {typeof dialog==="object"&&<PayEditor row={dialog} person={person(dialog)} close={close}/>}
    {dialog==="compare"&&access&&<CompareSales rows={rows} close={close}/>}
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
  const [salary,setSalary]=useState(""), [pct,setPct]=useState("");
  function save(){
    const clean=name.trim();
    if(!clean) return state.setError("Введите имя сотрудника");
    if(people.some(p=>p.name.toLowerCase()===clean.toLowerCase())) return state.setError("Такое имя уже есть. Добавьте фамилию.");
    void state.save(async()=>{
      await create.mutateAsync({name:clean,role:role.trim()||null,salaryDefault:+salary,salesPct:+pct});
      close();
      toast.success("Сотрудник добавлен",clean+" · с "+fullDate(current()));
    });
  }
  return <Editor title="Новый сотрудник" onClose={close} state={state} onSave={save} submit="Добавить сотрудника"
    disabled={invalidAmount(salary,salaryMax)||invalidAmount(pct,100)}
    warning={"Начисления начнутся с текущего периода, с "+fullDate(current())+". Оклад и ставка сохранятся на будущее."}>
    <label>Имя и фамилия<input className="fd-input" maxLength={120} required value={name} onChange={e=>setName(e.target.value)}/></label>
    <label>Должность<input className="fd-input" maxLength={120} placeholder="Необязательно" value={role} onChange={e=>setRole(e.target.value)}/></label>
    <div className="fw-pair">
      <Amount label="Оклад" value={salary} onChange={setSalary} max={salaryMax}/>
      <Amount label="С продаж" value={pct} onChange={setPct} max={100} percent/>
    </div>
  </Editor>;
}

function PayEditor({row,person,close}:{row:Row;person?:FinancePerson;close:()=>void}){
  const state=useSaving(), update=useUpdateFinancePayroll(), drop=useDeleteFinancePerson();
  const [salary,setSalary]=useState(String(row.salary)), [pct,setPct]=useState(String(row.salesPct));
  const [base,setBase]=useState(String(row.salesBase)), [bonus,setBonus]=useState(String(row.salesBonus));
  const [manual,setManual]=useState(row.salesBonus!==bonusFor(row.salesBase,row.salesPct));
  const [useSalary,rememberSalary]=useState(false),[useRate,rememberRate]=useState(false);
  const auto=bonusFor(+base,+pct);
  const pay=manual?+bonus:auto;
  const changed=+salary!==row.salary||pay!==row.salesBonus||+pct!==row.salesPct||+base!==row.salesBase;
  const invalid=invalidAmount(salary,salaryMax)||invalidAmount(pct,100)||invalidAmount(base)||
    (manual?invalidAmount(bonus,salaryMax):pay>salaryMax);
  const canRemove=person&&row.periodKey===current();
  const salaryDiff=!!person&&person.salaryDefault!==+salary;
  const pctDiff=!!person&&person.salesPct!==+pct;
  const futureSalary=salaryDiff&&useSalary, futurePct=pctDiff&&useRate;
  function save(){
    void state.save(async()=>{
      await update.mutateAsync({id:row.id,salary:+salary,salesPct:+pct,salesBase:+base,salesBonus:pay,
        rememberSalary:futureSalary,rememberPct:futurePct});
      close();
      toast.success("Начисление сохранено",row.personName+" · "+fmtMoney(+salary+pay));
    });
  }
  return <Editor title={row.personName} state={state} onClose={close} onSave={save}
    disabled={invalid||!(changed||futureSalary||futurePct)}
    remove={canRemove?{label:"Исключить из ФОТ",
      detail:row.personName+". Из расходов за "+label(row)+" уйдёт "+fmtMoney(row.salary+row.salesBonus)+". Новых начислений не будет. Прошлые периоды сохранятся.",
      run:()=>state.save(async()=>{ await drop.mutateAsync(person.id); close(); toast.success("Сотрудник исключён из ФОТ") })
    }:undefined}>
    <div className="fw-calc" aria-live="polite">
      <span>{label(row)}</span>
      <strong>{invalid?"Проверьте поля":fmtMoney(+salary+pay)}</strong>
      {!invalid&&<span>Оклад {fmtMoney(+salary)} + премия {fmtMoney(pay)}</span>}
    </div>
    <Amount label="Оклад" value={salary} onChange={setSalary} max={salaryMax} required/>
    <div className="fd-segments fw-choice" aria-label="Расчёт премии">
      <button type="button" aria-pressed={!manual} onClick={()=>setManual(false)}>С продаж, %</button>
      <button type="button" aria-pressed={manual} onClick={()=>{if(!manual&&!invalid)setBonus(String(auto));setManual(true)}}>Вручную</button>
    </div>
    {manual?<Amount label="Премия" value={bonus} onChange={setBonus} max={salaryMax} required/>:
      <><div className="fw-pair">
        <Amount label="Продажи за период" value={base} onChange={setBase}/>
        <Amount label="Ставка" value={pct} onChange={setPct} percent max={100}/>
      </div>
      {pay>salaryMax && <p className="fw-error">Максимальная премия 100 000 000 ₽</p>}
      {!invalid&&<div className="fw-formula"><Calculator size={18}/>{fmtMoney(+base)} × {+pct}% = {fmtMoney(pay)}</div>}</>}
    {salaryDiff&&<label className="fw-check"><input type="checkbox" checked={useSalary} onChange={e=>rememberSalary(e.target.checked)}/>Сохранить оклад для новых периодов</label>}
    {pctDiff&&<label className="fw-check"><input type="checkbox" checked={useRate} onChange={e=>rememberRate(e.target.checked)}/>Сохранить ставку для новых периодов</label>}
  </Editor>;
}

function CompareSales({rows,close}:{rows:Row[];close:()=>void}){
  const {data,isLoading,isError,refetch}=useSaleDeals();
  const [managerId,setManagerId]=useState(""),[rowId,setRowId]=useState(""),[selected,setSelected]=useState("");
  const periods=[...new Set(rows.map(r=>r.periodKey.slice(0,7)))].sort().reverse();
  const monthOf=(d:SaleDeal)=>d.soldAt ? new Date(d.soldAt).toLocaleDateString("sv-SE",{timeZone:"Europe/Moscow"}).slice(0,7) : "";
  const sales=(data?.items??[]).filter(d=>d.status==="signed"&&d.managerId&&d.soldAt);
  const months=[...new Set([...periods,...sales.map(monthOf)])].sort().reverse();
  const month=selected||periods[0];
  const inMonth=sales.filter(d=>monthOf(d)===month);
  const options=new Map(inMonth.map(d=>[String(d.managerId),d.managerName]));
  const matches=inMonth.filter(d=>String(d.managerId)===managerId);
  const amount=matches.reduce((n,d)=>n+(d.managerCommission??0),0);
  const row=rows.find(r=>String(r.id)===rowId);
  const delta=amount-(row?.salesBonus??0);
  const monthLabel=(v:string)=>new Date(v+"-01T12:00:00Z").toLocaleDateString("ru-RU",{month:"long",year:"numeric"});
  return <FinanceDialog title="Сверка премий" onClose={close}>
    <div className="fw-form">
      <label>Месяц продаж<select className="fd-input" value={month} onChange={e=>{setSelected(e.target.value);setManagerId("")}}>
        {months.map(m=><option key={m} value={m}>{monthLabel(m)}</option>)}</select></label>
      {isError?<button className="fw-link" onClick={()=>refetch()}>Загрузить продажи повторно</button>:
        <label>Менеджер<select className="fd-input" value={managerId} disabled={!options.size} onChange={e=>setManagerId(e.target.value)}>
          <option value="">{isLoading?"Загрузка…":options.size?"Выберите менеджера":"Нет продаж за месяц"}</option>
          {[...options].map(([id,name])=><option value={id} key={id}>{name||"Менеджер"} · №{id}</option>)}</select></label>}
      <label>Сотрудник и расчётный период<select className="fd-input" value={rowId} onChange={e=>setRowId(e.target.value)}>
        <option value="">Выберите начисление</option>
        {rows.map(r=><option key={r.id} value={r.id}>{r.personName} · с {fullDate(r.periodKey)}</option>)}</select></label>
      {!!matches.length && <div aria-live="polite">
        <div className="fd-split"><span>Премия по продажам</span><b>{fmtMoney(amount)}</b></div>
        {row&&<>
          <div className="fd-split"><span>В зарплате</span><b>{fmtMoney(row.salesBonus)}</b></div>
          <div className="fw-result">{!delta?<><CheckCircle2 size={18}/>Суммы совпадают</>:<><span>{delta>0?"Не хватает":"Начислено лишних"}</span><b>{fmtMoney(Math.abs(delta))}</b></>}</div>
        </>}
        <details className="fw-deals"><summary>Продажи за месяц · {matches.length}</summary>
          {matches.map(m=><div key={m.id} className="fd-split"><span>№{m.id} · {dateOf(new Date(m.soldAt!).toLocaleDateString("sv-SE",{timeZone:"Europe/Moscow"}),true)}</span><b>{fmtMoney(m.managerCommission??0)}</b></div>)}
        </details>
      </div>}
      <p className="fw-hint">Продажи считаются с 1-го числа. Сверка не меняет зарплату.</p>
    </div>
  </FinanceDialog>;
}
