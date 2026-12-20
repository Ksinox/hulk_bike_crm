import {DisclosureSummary} from "@/components/ui/DisclosureSummary";
import { useState } from "react";
import { CheckCircle2, ChevronRight, CircleAlert, Link2, ReceiptText, Undo2 } from "lucide-react";
import {
  useBonusDecision, type BonusLine, type FinancePayrollRow as Row, type PayrollPeriod, type Seller,
} from "@/lib/api/finance";
import { toast } from "@/lib/toast";
import { fmtMoney } from "./Finance";
import { fullDate, useSaving } from "./FinanceForm";
import { FinanceDialog } from "./FinanceDialog";
import { dateOf } from "./FinanceWidgets";
import { plural } from "./EntryDialog";

export type BonusPage={period:PayrollPeriod; seller?:Seller; row?:Row; linking?:boolean};
const amount=(deals:BonusLine[])=>deals.reduce((n,d)=>n+d.amount,0);
const turnover=(deals:BonusLine[])=>deals.reduce((n,d)=>n+d.price,0);
const count=(n:number)=>n+" "+plural(n,"продажа","продажи","продаж");
const dealId=(id:number)=>"№"+String(id).padStart(4,"0");

export function BonusInbox({periods,rows,open}:{periods:PayrollPeriod[];rows:Row[];open:(b:BonusPage)=>void}){
  const list=periods.flatMap(period=>period.sellers.flatMap(seller=>{
    const row=rows.find(r=>r.id===seller.rowId);
    const review=period.reviews.find(r=>r.id===seller.rowId);
    if(!seller.deals.length&&!review?.approved)return [];
    const confirmed=review?.approved&&!review.changed;
    const Icon=confirmed?CheckCircle2:!row?Link2:review?.changed?CircleAlert:ReceiptText;
    const label=confirmed?"В зарплате":!row?"Связать":review?.changed?"Пересмотреть":
      amount(seller.deals)?"Проверить":"Без премии";
    return [{row,period,seller,confirmed,Icon,label,rank:confirmed?3:review?.changed?0:row?1:2}];
  })).sort((a,b)=>a.rank-b.rank||b.period.key.localeCompare(a.period.key));
  const missing=periods.flatMap(p=>p.missing);
  return <section className="fd-card fb-inbox">
    <h2>Премии с продаж</h2>
    {!list.length&&!missing.length&&<p className="fw-hint">Пока нет подписанных продаж. Продавца можно привязать в карточке сотрудника.</p>}
    {list.map(({row,seller,period,Icon,confirmed,label})=>
      <button key={period.key+"-"+seller.id} type="button" className="fw-row fb-task" data-approved={!!confirmed}
        onClick={()=>open({row,seller,period,linking:!row})}>
        <span className="fw-initial"><Icon size={20}/></span>
        <span><b>{row?.personName||seller.name}</b>
          <small>{periods.length>1&&dateOf(period.key,true)+" · "}{count(seller.deals.length)}</small></span>
        <span className="fw-value">{fmtMoney(amount(seller.deals))}<small>{label}</small></span>
        <ChevronRight size={17}/>
      </button>)}
    {!!missing.length&&<details className="fw-deals"><DisclosureSummary>Без продавца · {missing.length}</DisclosureSummary>
      <p className="fw-hint">Укажите продавца в разделе «Продажи» для сделок {missing.map(dealId).join(", ")}.</p>
    </details>}
  </section>;
}

export function BonusLink({page,rows,current,close,review}:{
  page:BonusPage;rows:Row[];current:string;close:()=>void;review:(p:BonusPage)=>void;
}){
  const {period}=page;
  const [employee,pick]=useState(String(page.row?.id??""));
  const [manager,select]=useState(String(page.seller?.id??""));
  const state=useSaving(), mutation=useBonusDecision();
  const options=rows.filter(r=>r.periodKey===period.key&&r.personId&&(!r.saleManagerId||r.id===page.row?.id));
  const row=options.find(r=>r.id===+employee);
  const seller=period.sellers.find(m=>m.id===+manager);
  const version=period.reviews.find(r=>r.id===row?.id)?.version;
  const canSave=row&&version&&row.saleManagerId!==(seller?.id??null);
  const link=()=>canSave&&state.save(async()=>{
    await mutation.mutateAsync({id:row.id,version,action:"link",managerId:seller?.id??null});
    if(seller&&seller.deals.length) review({row,period,seller});
    else {close();toast.success(seller?"Продажи привязаны":"Связь снята",row.personName)}
  });
  return <FinanceDialog title="Связать с продажами" onClose={state.busy?()=>{}:close}>
    <div className="fw-form">
      {page.row?<div className="fb-owner"><b>{page.row.personName}</b><small>Сотрудник в зарплатах</small></div>:
        <div className="fb-owner"><b>{seller?.name}</b><small>Продавец · {count(seller!.deals.length)} на {fmtMoney(turnover(seller!.deals))}</small></div>}
      {page.row?<label>Продавец в сделках<select className="fd-input" value={manager} onChange={e=>select(e.target.value)}>
        <option value="">Без привязки</option>
        {period.sellers.filter(m=>!m.rowId||m.rowId===page.row?.id).map(m=>
          <option value={m.id} key={m.id}>{m.name} · №{m.id}{m.archived?" (архив)":""}</option>)}
      </select></label>:options.length?<label>Сотрудник в зарплатах<select className="fd-input" value={employee} onChange={e=>pick(e.target.value)}>
        <option value="">Выберите сотрудника</option>
        {options.map(r=><option value={r.id} key={r.id}>{r.personName}</option>)}
      </select></label>:<p>Нет свободных сотрудников. Добавьте сотрудника в «Зарплатах» или проверьте его текущую привязку.</p>}
      <p className="fw-hint">{period.key===current?"Связь действует с "+fullDate(current)+" и на следующие периоды.":"Только для периода с "+fullDate(period.key)+"."} Премию директор подтверждает отдельно.</p>
      {state.error&&<p role="alert" className="fw-error">{state.error}</p>}
      <div className="fw-submit"><button className="fd-primary" disabled={!canSave||state.busy} onClick={link}>
        {state.busy?"Сохраняем…":!seller&&page.row?.saleManagerId?"Снять привязку":seller?.deals.length?"Связать и проверить":"Связать"}
      </button></div>
    </div>
  </FinanceDialog>;
}

export function Deals({deals}:{deals:BonusLine[]}){
  return <div className="fb-lines">
    {deals.map(d=><div key={d.id} className="fb-deal">
      <div><b>{d.name}</b><b>{fmtMoney(d.price)}</b></div>
      <small>{dealId(d.id)} · {dateOf(d.at,true)}</small>
      <div className="fb-formula"><span>{d.base==="revenue"?d.pct+"% от выручки":"Прибыль "+fmtMoney(d.basis)+" × "+d.pct+"%"}</span><strong>{fmtMoney(d.amount)}</strong></div>
    </div>)}
  </div>;
}

export function BonusSheet({page,periodLabel,close,link}:{
  page:BonusPage;periodLabel:string;close:()=>void;link:()=>void;
}){
  // Сумма под пальцем директора не меняется при фоновом обновлении.
  const [{row:person,seller:manager,period}]=useState(page);
  const row=person!,seller=manager!;
  const {version,approved,changed}=period.reviews.find(r=>r.id===row.id)!;
  const [undo,setUndo]=useState(false);
  const state=useSaving(), decision=useBonusDecision();
  const deals=seller.deals;
  const proposed=amount(deals);
  const final=!!approved&&!changed;
  const replacing=row.salesBonus>0&&!approved;
  const active=proposed||row.salesBonus;
  const total=row.salary+(undo?0:active);
  function confirm(){
    void state.save(async()=>{
      await decision.mutateAsync({id:row.id,version,action:undo?"revoke":"approve"});
      close();
      toast.success(undo?"Подтверждение отменено":"Премия подтверждена",row.personName+" · к выплате "+fmtMoney(total));
    });
  }
  return <FinanceDialog title={undo?"Отменить начисление?":"Премия с продаж"} onClose={state.busy?()=>{}:close}>
    <div className="fb-sheet" aria-busy={state.busy}>
      <div className="fb-owner"><b>{row.personName}</b><small>{periodLabel}</small></div>
      {undo?<p>Из зарплаты и расходов уйдёт {fmtMoney(row.salesBonus)}. Сделки сохранятся, премию можно будет подтвердить снова.</p>:<>
        {seller.name!==row.personName&&<p className="fw-hint">В сделках — {seller.name}</p>}
        {changed&&<details className="fb-prior fw-deals"><DisclosureSummary>Продажи изменились · было {fmtMoney(row.salesBonus)}</DisclosureSummary>
          <Deals deals={approved!.deals}/></details>}
        {replacing&&<p className="fw-error">Новая сумма заменит ручную премию {fmtMoney(row.salesBonus)}.</p>}
        {final&&<div className="fb-status"><CheckCircle2 size={18}/>Подтверждено {new Date(approved.at).toLocaleDateString("ru-RU",{timeZone:"Europe/Moscow"})}</div>}
        <div className="fb-volume"><span>{count(deals.length)}</span><b>{fmtMoney(turnover(deals))}</b></div>
        <Deals deals={deals}/>
        {!proposed&&<p className="fw-hint">{deals.length?"Проверьте ставку в разделе «Продажи» → «Менеджеры».":"Подписанных продаж за период больше нет."}</p>}
      </>}
      <div className="fb-totals">
        <div><span>Оклад</span><b>{fmtMoney(row.salary)}</b></div>
        <div><span>{undo?"Снимаем премию":changed&&!proposed?"Начислено ранее":changed?"Новая премия":"Премия"}</span><b>{undo?"−":"+"}{fmtMoney(undo?row.salesBonus:active)}</b></div>
        <div><strong>{final||undo||!proposed?"К выплате":"После подтверждения"}</strong><strong>{fmtMoney(total)}</strong></div>
      </div>
      {state.error&&<p role="alert" className="fw-error">{state.error}</p>}
      {undo?<div className="fw-submit">
        <button className="fw-link" disabled={state.busy} onClick={()=>setUndo(false)}>Назад</button>
        <button className="fd-primary fw-alert" disabled={state.busy} onClick={confirm}>Отменить премию</button>
      </div>:<>
        {approved?<button className="fw-link fb-undo" disabled={state.busy} onClick={()=>setUndo(true)}><Undo2 size={16}/>Отменить подтверждение</button>:
          <button className="fw-link fb-undo" disabled={state.busy} onClick={link}>Изменить привязку</button>}
        {!final&&!!proposed&&<div className="fw-submit"><button className="fd-primary" disabled={state.busy} onClick={confirm}>
          {state.busy?"Сохраняем…":(replacing||changed?"Заменить на ":"Подтвердить ")+fmtMoney(proposed)}
        </button></div>}
      </>}
    </div>
  </FinanceDialog>;
}
