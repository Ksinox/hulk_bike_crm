import {PhotoPicker,ScheduleChanges} from "./Impact";
import {useBuyoutView} from "./BuyoutView";
import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {CalendarRange,ArrowRight,ChevronLeft,ChevronRight,Clock3,ReceiptText,TriangleAlert,Check,CircleCheck,History,Wrench,X,Trash2,Undo2,Plus} from "lucide-react";
import {api} from "@/lib/api";
import {toast} from "@/lib/toast";
import type {BuyoutDeal,BuyoutPaymentRecord,BuyoutProgress,BuyoutScheduleRow} from "@/lib/api/buyout";
import {installmentPlan,periodDate} from "../../../../api/src/services/buyoutPlan";
import {buyoutCost,localDay} from "./portfolio";
import {Records,EntryDetail,labels,date,rub,received,type Revision,type Entry} from "./BuyoutRecords";
import "./correction.css";

type Result={version:string;progress:BuyoutProgress;old:BuyoutProgress;terms:BuyoutDeal;schedule:BuyoutScheduleRow[]};
type Mode=keyof typeof labels;
const actions=[
  ["terms",CalendarRange,"Первый взнос, сроки и суммы"],
  ["dates",Clock3,"Изменить дату оплаты"],
  ["investment",Wrench,"Расходы за счёт компании"],
  ["damage",ReceiptText,"Повреждения и компенсация"],
  ["fine",TriangleAlert,"Сумма и срок оплаты"],
] as const;
const valid=(s:string)=>/^\d{1,10}$/.test(s)&&Number(s)<=2147483647;
const numeric=(s:string)=>s.replace(/\s/g,"");

export function CorrectSchedule({deal:live,payments,close}:{deal:BuyoutDeal;payments:BuyoutPaymentRecord[];close:()=>void}){
  const [deal]=useState(live);
  const [mode,setMode]=useState<Mode>("home");
  const history=useQuery({queryKey:["buyout","revisions",deal.id],queryFn:()=>api.get<{items:Revision[]}>("/api/buyout/deals/"+deal.id+"/revisions")});
  const records=history.data?.items??[];
  const acts=records.filter(r=>!r.reversedAt&&r.entry?.kind==="damage");
  const [undo,setUndo]=useState<number>();
  const [creditId,setCreditId]=useState<number>();
  const [cut,setCut]=useState("");
  const [cutDay,setCutDay]=useState("");
  const source=deal.charges?.find(r=>r.id===creditId);
  const [basis,setBasis]=useState<number>();
  const [items,setItems]=useState(()=>deal.schedule.map(r=>({id:r.id,dueDate:r.dueDate,value:String(r.amount),removed:false})));
  const [reason,setReason]=useState("");
  const [error,setError]=useState("");
  const [result,setResult]=useState<Result|null>(null);
  const [busy,setBusy]=useState(false);
  const [first,setFirst]=useState(deal.schedule[0]?.dueDate??"");
  const [months,setMonths]=useState(String(deal.termMonths));
  const [period,setPeriod]=useState(deal.period);
  const [down,setDown]=useState(String(deal.downPayment));
  const [base,setBase]=useState(String(deal.scooterPrice));
  const [contract,setContract]=useState(String(deal.total));
  const [pendingPlan,setPendingPlan]=useState(false);
  const [actual,setActual]=useState<Record<number,string>>({});
  const today=localDay();
  const {layout}=useBuyoutView();
  const [photos,setPhotos]=useState<string[]>([]);
  const [reading,setReading]=useState(false);
  const [placement,setPlacement]=useState<"next"|"separate">("separate");
  const [day,setDay]=useState(today);
  const [due,setDue]=useState(deal.progress.nextDue?.date??today);
  const [cost,setCost]=useState("");
  const [fine,setFine]=useState("");
  const [parts,setParts]=useState([{title:"",amount:""}]);
  const dialog=useRef<HTMLDialogElement>(null);
  const scroll=useRef<HTMLDivElement>(null);
  const query=useQueryClient();
  useEffect(()=>{const d=dialog.current!;d.showModal();return ()=>d.close()},[]);
  useEffect(()=>{scroll.current?.scrollTo(0,0)},[result,mode]);
  const expected=deal.schedule.map(({id,dueDate,amount,paidAmount})=>({id,dueDate,amount,paidAmount}));
  const editing=mode==="terms";
  const kept=items.filter(r=>!r.removed);
  const rows=editing?kept.map(r=>({id:r.id,dueDate:r.dueDate,amount:Number(r.value)})):expected.map(({paidAmount,...r})=>r);
  const terms=editing?{termMonths:Number(months),period,downPayment:Number(down),scooterPrice:Number(base)}:undefined;
  const dates=mode==="dates"?payments.filter(p=>actual[p.id]!==undefined&&actual[p.id]!==localDay(p.paidAt))
    .map(p=>({id:p.id,from:localDay(p.paidAt),to:actual[p.id]})):undefined;
  const charge=mode==="damage"?parts.reduce((s,p)=>s+Number(p.amount),0):mode==="fine"?Number(fine):0;
  const nearest=deal.schedule.find(r=>r.dueDate>=day&&r.amount>r.paidAmount);
  const separate=mode==="damage"&&placement==="separate";
  const dueDay=mode==="damage"&&!separate?nearest?.dueDate??"":due;
  const occupied=separate&&deal.schedule.some(r=>r.dueDate===dueDay);
  const safeCharge=Number.isSafeInteger(charge)&&charge>=0&&charge<=2147483647;
  const creditLimit=Math.min(source?.amount??0,expected.filter(r=>r.dueDate===cutDay).reduce((s,r)=>s+r.amount-r.paidAmount,0));
  const entry:Entry|undefined=mode==="credit"&&source?{kind:"credit",cost:0,charge:0,date:today,items:[],
    credit:{basis:source.id,amount:Number(cut),dueDate:cutDay}}:mode==="damage"||mode==="investment"||mode==="fine"?{
    kind:mode,date:day,cost:mode==="fine"?0:Number(cost),charge,dueDate:charge?dueDay:undefined,
    items:mode==="damage"?parts.map(p=>({title:p.title.trim(),amount:Number(p.amount)})):[],
  }:undefined;
  const total=rows.reduce((s,r)=>s+r.amount,terms?.downPayment??deal.downPayment)+charge-(entry?.credit?.amount??0);
  const paid=deal.downPayment+deal.progress.paid;
  const changed=editing?items.some((r,i)=>r.removed||r.dueDate!==expected[i]?.dueDate||Number(r.value)!==expected[i]?.amount)||
    Number(down)!==deal.downPayment||Number(base)!==deal.scooterPrice||Number(months)!==deal.termMonths||period!==deal.period
    :mode==="dates"?!!dates?.length:true;
  const planError=!valid(months)||Number(months)<1||Number(months)>24?"Укажите срок от 1 до 24 месяцев."
    :!valid(down)||Number(down)>paid?"Первый взнос должен быть от 0 до "+rub(paid)+"."
    :!valid(contract)||Number(contract)<=paid?"По договору уже получено "+rub(paid)+". Укажите сумму больше."
    :!first?"Укажите дату первого платежа.":"";
  const invalid=editing?(planError||(pendingPlan?"Нажмите «Рассчитать график заново», чтобы применить условия.":!valid(base)?"Проверьте цену техники."
    :!rows.length?"Оставьте хотя бы один взнос."
    :kept.some(r=>!valid(r.value)||Number(r.value)<1)?"Введите целые суммы от 1 ₽."
    :rows.some((r,i)=>!r.dueDate||i>0&&r.dueDate<=rows[i-1].dueDate)?"Даты взносов должны идти по порядку."
    :total>2147483647?"Сумма графика слишком велика."
    :total<=paid?"Итог должен быть больше полученной суммы."
    :!deal.customTariff&&total<Number(base)+(deal.extraCharges??0)?"Итог ниже стоимости техники с начислениями.":""))
    :dates?.some(d=>!d.to||d.to>today)?"Поступление не может быть позже сегодня."
    :mode==="credit"&&cut&&(!valid(cut)||Number(cut)<1||Number(cut)>creditLimit)?"Укажите от 1 ₽ до "+rub(creditLimit)+"."
    :entry&&(!entry.date||entry.date>today)?"Проверьте дату операции."
    :mode==="damage"&&(!safeCharge||parts.some(p=>p.amount&&!valid(p.amount)))?"Укажите компенсацию целым числом от 0 ₽."
    :charge&&occupied?"На эту дату уже есть взнос. Выберите другой день или добавьте сумму к взносу."
    :charge&&(!dueDay||dueDay<day)?"Срок оплаты не может быть раньше начисления."
    :mode==="investment"&&cost&&(!valid(cost)||!Number(cost))?"Введите целое число от 1 ₽."
    :mode==="fine"&&fine&&(!valid(fine)||!Number(fine))?"Введите целое число от 1 ₽."
    :mode==="damage"&&cost&&!valid(cost)?"Проверьте расходы компании.":"";
  const ready=!reading&&changed&&(mode!=="credit"||Number(cut)>0)&&!invalid&&reason.trim().length>=5&&(mode!=="investment"||Number(cost)>0)&&
    (mode!=="fine"||charge>0)&&(mode!=="damage"||parts.every(p=>p.title.trim().length>=2&&valid(p.amount)));
  const changeItems=(next:typeof items)=>{
    setItems(next);
    if(!pendingPlan){
      const kept=next.filter(r=>!r.removed);
      setContract(String(kept.reduce((s,r)=>s+Number(r.value),Number(down))));
      setFirst(kept[0]?.dueDate??"");
    }
  };
  const update=(i:number,patch:Partial<typeof items[number]>)=>changeItems(items.map((r,j)=>i===j?{...r,...patch}:r));
  function generate(){
    if(planError)return;
    if(Number(contract)<=Number(down))return;
    const plan=installmentPlan(Number(contract)-Number(down),Number(months),period,first);
    setPendingPlan(false);
    setItems(plan.map((r,i)=>({id:expected[i]?.id??-i-1,dueDate:r.dueDate,value:String(r.amount),removed:false})));
    setError("");
  }
  function go(m:Mode){
    if(m==="damage"||m==="fine"){
      setPhotos([]); setParts([{title:"",amount:""}]);setFine("");setDay(today);
      let free=today;
      while(deal.schedule.some(r=>r.dueDate===free))free=new Date(Date.parse(free)+86400000).toISOString().slice(0,10);
      setDue(m==="damage"?free:deal.progress.nextDue?.date??today);
      setPlacement(layout.compensation==="next"&&deal.progress.nextDue?"next":"separate");
    }
    setMode(m);setError("");setReason("");setBasis(undefined);setCost("");setResult(null)}
  const back=()=>{if(result){setResult(null);setError("")}else if(mode==="home")close();else go("home")};
  async function submit(){
    if(busy||!ready)return;
    setError("");setBusy(true);
    try{
      const data=await api.post<Result>("/api/buyout/deals/"+deal.id+"/correction",{
        expected,rows,terms,dates,entry,reason,basis,photos:mode==="damage"&&photos.length?photos:undefined,undo:mode==="undo"?undo:undefined,confirm:result?.version,
      });
      if(!result){setResult(data);return;}
      await query.invalidateQueries();
      toast.success(mode==="undo"?"Изменение отменено":"Изменения сохранены","Остаток "+rub(data.progress.left));
      close();
    }catch(e){setError(e instanceof Error?e.message:"Не удалось проверить график");setResult(null)}
    finally{setBusy(false)}
  }
  const historyItem=records.find(r=>r.id===undo);
  const invested=(deal.investments??[]).reduce((s,r)=>s+r.cost,0);
  const totalCost=buyoutCost(deal);
  const net=totalCost===null?null:paid-totalCost;
  const delta=result?result.progress.left-result.old.left:invalid?0:
    mode==="undo"&&historyItem?historyItem.before.total-historyItem.after.total:total-deal.total;
  const percent=deal.total>0?Math.max(0,Math.min(deal.progress.left?99:100,Math.round(paid/deal.total*100))):0;
  const entryCost=mode==="undo"?-(historyItem?.entry?.cost??0):entry?.cost??0;
  const afterNet=net===null||!Number.isFinite(entryCost)?null:net-entryCost;

  const signedDelta=(delta>0?"+":"−")+rub(Math.abs(delta));
  const balance=<aside className="bc-ledger">
    <div className="bc-progress">
      <div><span>Осталось выплатить</span><strong>{rub(deal.progress.left)}</strong></div>
      <svg viewBox="0 0 76 76" aria-label={"Внесено "+percent+"%"} role="img">
        <circle cx="38" cy="38" r="32" fill="none" stroke="#ffffff42" strokeWidth="6"/>
        <circle cx="38" cy="38" r="32" fill="none" stroke="#90eed5" strokeWidth="6" strokeLinecap="round" pathLength="100" strokeDasharray={percent+" 100"} transform="rotate(-90 38 38)"/>
        <text x="38" y="44" textAnchor="middle" fill="white" fontSize="16" fontWeight="700">{percent}%</text>
      </svg>
      <div className="bc-received">Внесено {rub(paid)} из {rub(deal.total)}</div>
    </div>
    <dl>
      <div><dt>Вложения</dt><dd>{rub(invested)}</dd></div>
      <div><dt>{net===null?"Нет цены закупки":net<0?"До окупаемости":"Прибыль"}</dt>
        <dd className={net!==null&&net>0?"bc-green":""}>{net===null?"—":rub(Math.abs(net))}</dd></div>
    </dl>
    {mode!=="home"&&<div className="bc-projection">
      <h3>{result?"После сохранения":"После изменения"}</h3>
      <dl>
        <div><dt>По договору</dt><dd>{invalid?"—":rub(deal.total+delta)}</dd></div>
        <div><dt>К выплате</dt><dd>{invalid?"—":rub(deal.progress.left+delta)}</dd></div>
        {entryCost!==0&&<div><dt>Вложения</dt><dd>{invalid?"—":rub(invested+entryCost)}</dd></div>}
        {afterNet!==null&&<div><dt>{afterNet<0?"До окупаемости":"Прибыль"}</dt><dd>{invalid?"—":rub(Math.abs(afterNet))}</dd></div>}
      </dl>
    </div>}
  </aside>;
  return createPortal(<dialog ref={dialog} data-mode={mode} className="bo-correct" aria-labelledby="bc-title"
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();if(!busy&&!reading)back()}}>
    <header>
      {mode!=="home"&&<button type="button" aria-label="Назад" onClick={back} disabled={busy||reading}><ChevronLeft size={19}/></button>}
      <div className="grow"><small>Выкуп №{String(deal.id).padStart(4,"0")} · {deal.clientName}</small>
      <h2 id="bc-title">{result?"Проверьте изменения":labels[mode]}</h2></div>
      <button type="button" aria-label="Закрыть" onClick={close} disabled={busy||reading}><X size={19}/></button>
    </header>
    <div className="bc-body">
    {mode!=="home"&&balance}
    <div className="bc-scroll" ref={scroll}>
      {mode==="home"?<>
        <div className="bc-home">
        {balance}
          {deal.status==="active"&&<div className="bc-actions">{actions.map(([key,Icon,hint])=><button type="button" className="bc-choice" data-action={key} key={key} onClick={()=>go(key)}>
            <i><Icon size={20}/></i><span>{labels[key]}<small>{hint}</small></span><ChevronRight size={17}/>
          </button>)}</div>}
        <section className="bc-history">
        <h3><History size={18}/>История изменений</h3>
        {history.isError?<button onClick={()=>void history.refetch()}>Загрузить историю повторно</button>:
          history.isPending?<p>Загружаем историю…</p>:<Records records={records} deal={deal} credit={id=>{
            const c=deal.charges!.find(r=>r.id===id)!;
            const open=deal.schedule.filter(r=>r.amount>r.paidAmount);
            setCreditId(id);setCut("");setCutDay(open.find(r=>r.dueDate===c.dueDate)?.dueDate??open.at(-1)?.dueDate??"");go("credit");
          }} undo={id=>{setUndo(id);go("undo")}}/>}
        </section></div>
      </>:!result?<fieldset disabled={busy} onChange={()=>setError("")}>
        {mode==="undo"&&historyItem&&<div className="bc-note"><Undo2 size={18}/><div>Отменяем изменение №{undo} · {historyItem.reason}. Запись об отмене останется в журнале.</div></div>}
        {editing&&<>
          <div className="bc-grid" onChange={()=>setPendingPlan(true)}>
            <label>По договору, ₽<input inputMode="numeric" value={contract} onChange={e=>setContract(numeric(e.target.value))}/></label>
            <label>Первый взнос, ₽<input inputMode="numeric" value={down} onChange={e=>setDown(numeric(e.target.value))}/></label>
            {!deal.customTariff&&<label>Цена техники, ₽<input inputMode="numeric" value={base} onChange={e=>setBase(numeric(e.target.value))}/></label>}
            <label>Срок, мес.<input inputMode="numeric" value={months} onChange={e=>setMonths(e.target.value)}/></label>
            <label>Начало графика<input type="date" value={first} onChange={e=>setFirst(e.target.value)}/></label>
            <label>Взносы<select value={period} onChange={e=>setPeriod(e.target.value as BuyoutDeal["period"])}><option value="week">Раз в неделю</option><option value="month">Раз в месяц</option></select></label>
          </div>
          <button type="button" className="bc-generate" disabled={!!planError} onClick={generate}>Рассчитать график заново</button>
          <p>Первый взнос входит в полученные {rub(paid)}. Пересчёт заменит график ниже.</p>
          <div className="bc-line bc-label"><span>Дата взноса</span><span>Сумма, ₽</span></div>
          {items.map((r,i)=><div className="bc-line" key={r.id}>
            {r.removed?<><del>{date(r.dueDate)}</del><del>{rub(Number(r.value))}</del></>:<>
              <input type="date" aria-label={"Дата взноса "+(i+1)} value={r.dueDate} onChange={e=>update(i,{dueDate:e.target.value})}/>
              <input inputMode="numeric" maxLength={10} aria-label={"Сумма взноса "+(i+1)} value={r.value} onChange={e=>update(i,{value:numeric(e.target.value)})}/>
            </>}
            <button type="button" disabled={!r.removed&&kept.length===1} onClick={()=>update(i,{removed:!r.removed})}
              aria-label={(r.removed?"Вернуть взнос ":"Убрать взнос ")+(i+1)}>{r.removed?<Undo2 size={17}/>:<Trash2 size={17}/>}</button>
          </div>)}
          <button type="button" className="bc-generate" disabled={items.length>=120||!items.at(-1)?.dueDate}
            onClick={()=>changeItems([...items,{id:-items.length-1,dueDate:periodDate(items.at(-1)!.dueDate,period,1),value:items.at(-1)!.value,removed:false}])}><Plus size={16}/>Добавить взнос</button>
        </>}
        {mode==="dates"&&<>
          <p>Выберите фактическую дату оплаты. Сумма чека и график сохранятся.</p>
          {!payments.length&&<p>Поступлений пока нет.</p>}
          {payments.map(p=><label key={p.id} className="bc-paid">
            <span>{rub(p.amount)}<small>{p.kind==="down_payment"?"Первый взнос":"Платёж"} №{p.id}</small></span>
            <input type="date" max={today} value={actual[p.id]??localDay(p.paidAt)} onChange={e=>setActual({...actual,[p.id]:e.target.value})}/>
          </label>)}
        </>}
        {mode==="credit"&&source&&<>
          <p>{source.kind==="fine"?"Штраф":"Акт ущерба"} №{source.id} · {rub(source.amount)}. Полученные деньги сохранятся.</p>
          <label className="bc-reason">Уменьшить взнос
            <select value={cutDay} onChange={e=>setCutDay(e.target.value)}>
              {expected.filter(r=>r.amount>r.paidAmount).map(r=><option key={r.id} value={r.dueDate}>{date(r.dueDate)} · остаток {rub(r.amount-r.paidAmount)}</option>)}
            </select>
          </label>
          <label className="bc-reason">На сколько снизить, ₽
            <input inputMode="numeric" placeholder={"До "+rub(creditLimit)} value={cut} onChange={e=>setCut(numeric(e.target.value))}/>
          </label>
        </>}
        {entry&&mode!=="credit"&&<>
          <div className="bc-grid">
            <label>Дата операции<input type="date" max={today} value={day} onChange={e=>{setDay(e.target.value);if(due<e.target.value)setDue(e.target.value);if(!deal.schedule.some(r=>r.dueDate>=e.target.value&&r.amount>r.paidAmount))setPlacement("separate")}}/></label>
            {mode==="fine"?<label>Сумма штрафа, ₽<input inputMode="numeric" placeholder="0" value={fine} onChange={e=>setFine(numeric(e.target.value))}/></label>:
              <label>Расход компании, ₽<input inputMode="numeric" placeholder="0" value={cost} onChange={e=>setCost(numeric(e.target.value))}/></label>}
          </div>
          {mode!=="fine"&&<small className="bc-caption">Расход увеличит себестоимость. В кассе новой записи не будет.</small>}
          {mode==="damage"&&<>
            <PhotoPicker photos={photos} setPhotos={setPhotos} reading={reading} setReading={setReading}/>
            <h3 className="bc-part-title">Компенсация клиента</h3>
            <div className="bc-part bc-label" data-single={parts.length===1}><span>Повреждение</span><span>Сумма, ₽</span></div>
            {parts.map((part,i)=><div key={i} className="bc-part" data-single={parts.length===1}>
              <input aria-label={"Повреждение "+(i+1)} value={part.title} maxLength={120} placeholder="Повреждение" onChange={e=>setParts(parts.map((p,j)=>j===i?{...p,title:e.target.value}:p))}/>
              <input inputMode="numeric" aria-label={"Компенсация "+(i+1)} placeholder="Сумма, ₽" value={part.amount} onChange={e=>setParts(parts.map((p,j)=>j===i?{...p,amount:numeric(e.target.value)}:p))}/>
              {parts.length>1&&<button type="button" aria-label="Убрать позицию" onClick={()=>setParts(parts.filter((_,j)=>j!==i))}><Trash2 size={16}/></button>}
            </div>)}
            <button type="button" className="bc-generate" disabled={parts.length>=30} onClick={()=>setParts([...parts,{title:"",amount:""}])}><Plus size={16}/>Добавить позицию</button>
            {!charge&&<small className="bc-caption">Для акта без компенсации укажите 0 ₽.</small>}
          </>}
          {mode==="damage"&&safeCharge&&charge>0&&<div className="bi-modes" role="group" aria-label="Как добавить в график">
            <button type="button" aria-pressed={separate} onClick={()=>setPlacement("separate")}>Отдельно<small>{rub(charge)} · {due?date(due):"Дата"}</small></button>
            <button type="button" aria-pressed={!separate} disabled={!nearest} onClick={()=>setPlacement("next")}>К взносу<small>{nearest?date(nearest.dueDate):"Нет будущих взносов"}</small></button>
          </div>}
          {charge>0&&safeCharge&&mode==="damage"&&!separate&&nearest&&<div className="bi-sum">
            <span>Взнос {date(nearest.dueDate)}</span><b>{rub(nearest.amount-nearest.paidAmount)} + {rub(charge)} = {rub(nearest.amount-nearest.paidAmount+charge)}</b>
          </div>}
          {charge>0&&safeCharge&&(mode!=="damage"||separate)&&<label className="bc-reason">Оплатить до<input type="date" min={day} value={due} onChange={e=>setDue(e.target.value)}/></label>}
          {mode==="damage"&&!invalid&&<div className="bi-share">
            <span>{Number(cost)>=charge?"За счёт компании после оплаты":"Сверх затрат после оплаты"}</span>
            <b>{rub(Math.abs(Number(cost)-charge))}</b>
          </div>}
          {!invalid&&<div className="bc-effect" aria-live="polite">
            <div><span>{charge?"К сумме договора":"Долг клиента"}</span><b>{charge?"+"+rub(charge):"Без изменений"}</b></div>
            {afterNet!==null&&entryCost>0&&<div><span>{afterNet<0?"До окупаемости":"Прибыль"}</span><b>{rub(Math.abs(afterNet))}</b></div>}
          </div>}
        </>}
        {acts.length>0&&(editing||mode==="dates")&&<label className="bc-reason">Основание
          <select value={basis??""} onChange={e=>setBasis(Number(e.target.value)||undefined)}><option value="">Другая причина</option>
            {acts.map(r=><option key={r.id} value={r.id}>Акт №{r.id} · {date(r.entry!.date)} · {rub(r.entry!.charge)}</option>)}
          </select>
        </label>}
        <label className="bc-reason">{mode==="damage"?"Обстоятельства для акта":"Причина для журнала"}
          <textarea maxLength={500} placeholder="Укажите причину, минимум 5 символов" value={reason} onChange={e=>setReason(e.target.value)}/>
        </label>
      </fieldset>:<>
        <div className="bc-summary">
          <div className="bc-verdict"><span>Останется выплатить</span><strong>{rub(result.progress.left)}</strong>
            <b data-up={delta>0}>{delta?signedDelta:"Без изменений"}</b></div>
          {([
            ["По договору",rub(deal.total),rub(result.terms.total)],
            ["Первый взнос",rub(deal.downPayment),rub(result.terms.downPayment)],
            ["Дата по графику",date(expected[0].dueDate),date(result.terms.startDate!)],
            ["Период",deal.period==="week"?"Неделя":"Месяц",result.terms.period==="week"?"Неделя":"Месяц"],
            ["Цена техники",rub(deal.scooterPrice),rub(result.terms.scooterPrice)],
            ["Срок",deal.termMonths+" мес.",result.terms.termMonths+" мес."],
            ["Взносов",String(expected.length),String(result.terms.paymentsCount)],
            ["Наценка",rub(deal.markup),rub(result.terms.markup)],
            ["Просрочено",rub(result.old.overdueAmount),rub(result.progress.overdueAmount)],
            ["Остаток",rub(result.old.left),rub(result.progress.left)],
          ]).filter(([label,from,to])=>from!==to&&label!=="Остаток").map(([label,from,to])=><div key={label}><span>{label}</span><span>{from}</span><ArrowRight size={14}/><b>{to}</b></div>)}
        </div>
        {entry&&<><h3 className="bc-act">{labels[entry.kind]}<small>{date(entry.date)}</small></h3><EntryDetail entry={{...entry,photos:mode==="damage"?photos:[]}}/></>}
        {mode==="undo"&&historyItem?.entry&&<p>Отменяем запись №{undo} · {labels[historyItem.entry.kind]}. {historyItem.entry.cost>0&&"Вложения уменьшатся на "+rub(historyItem.entry.cost)+"."}</p>}
        {dates?.map(p=><p key={p.id}>Платёж №{p.id} · {date(p.from)} → {date(p.to)}</p>)}
        {mode==="undo"&&historyItem?.dates.map(p=><p key={p.id}>Платёж №{p.id} · {received(p.to)} → {received(p.from)}</p>)}
        <p className="bc-why"><small>{mode==="damage"?"Обстоятельства":"Причина"}</small>{basis?"Акт №"+basis+" · ":""}{reason}</p>
        <div className="bc-stable"><CircleCheck size={17}/> Поступления без изменений · {rub(paid)}</div>
        <ScheduleChanges before={deal.schedule} after={result.schedule}/>
        {(!entry||!!charge||!!entry.credit)&&<details className="bi-full" open={editing||mode==="dates"}>
          <summary>Весь график · {result.schedule.length}<ChevronRight size={17}/></summary>
          <div className="bc-review bc-label"><span>По графику</span><span>Внесено</span><span>Остаток</span></div>
          {result.schedule.map(r=><div className="bc-review" key={r.id}>
            <span>{date(r.dueDate)}<small className="block">{rub(r.amount)}</small></span>
            <span>{r.paidAmount?rub(r.paidAmount):"—"}{r.paidAt&&<small className="block">{received(r.paidAt)}</small>}</span>
            <b>{r.amount>r.paidAmount?rub(r.amount-r.paidAmount):<span className="text-green-700">0 ₽ ✓</span>}</b>
          </div>)}
        </details>}
      </>}
    </div></div>
    {mode!=="home"&&<footer>
      {(invalid||error)&&<p role="alert">{invalid||error}</p>}
      <div>{result?<button type="button" disabled={busy} onClick={back}>Назад</button>:
        <div><small>Останется выплатить</small><strong>{invalid?"—":rub(deal.progress.left+delta)}</strong></div>}
        <button type="button" className="bc-next" onClick={submit} disabled={busy||!ready}>
          {busy?"Расчёт…":result?(mode==="undo"?"Откатить":"Сохранить") : "Проверить"}{result?<Check size={17}/>:<ArrowRight size={17}/>}
        </button>
      </div>
    </footer>}
  </dialog>,document.body);
}
