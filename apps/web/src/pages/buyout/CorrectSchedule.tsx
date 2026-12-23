import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarRange, ArrowRight, Check, X, Trash2, Undo2 } from "lucide-react";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast";
import type { BuyoutDeal, BuyoutProgress, BuyoutScheduleRow } from "@/lib/api/buyout";
import "./correction.css";

type Result = {
  version:string; progress:BuyoutProgress; old:BuyoutProgress;
  terms:{total:number; startDate:string; markup:number; paymentsCount:number};
  schedule:BuyoutScheduleRow[];
};
const rub=(v:number)=>v.toLocaleString("ru-RU")+" ₽";
const date=(v:string)=>v.split("-").reverse().join(".");
const received=(v:string)=>new Date(v).toLocaleDateString("ru-RU",{timeZone:"Europe/Moscow"});

export function CorrectSchedule({deal:live,close}:{deal:BuyoutDeal;close:()=>void}){
  // Снимок на открытие. Фоновое обновление карточки не меняет основание подтверждения.
  const [deal]=useState(live);
  const [items,setItems]=useState(()=>deal.schedule.map(r=>({id:r.id,dueDate:r.dueDate,value:String(r.amount),removed:false})));
  const [reason,setReason]=useState("");
  const [error,setError]=useState("");
  const [result,setResult]=useState<Result|null>(null);
  const [busy,setBusy]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const scroll=useRef<HTMLDivElement>(null);
  const query=useQueryClient();
  useEffect(()=>{
    const d=dialog.current!;
    d.showModal();
    return ()=>d.close();
  },[]);
  useEffect(()=>{scroll.current?.scrollTo(0,0)},[result]);
  const expected=deal.schedule.map(({id,dueDate,amount,paidAmount})=>({id,dueDate,amount,paidAmount}));
  const kept=items.filter(r=>!r.removed);
  const rows=kept.map(r=>({id:r.id,dueDate:r.dueDate,amount:Number(r.value)}));
  const total=rows.reduce((s,r)=>s+r.amount,deal.downPayment);
  const paid=deal.downPayment+deal.progress.paid;
  const changed=items.some((r,i)=>r.removed || r.dueDate!==expected[i].dueDate || Number(r.value)!==expected[i].amount);
  const invalid=!rows.length?"Оставьте хотя бы один взнос."
    : kept.some(r=>!/^\d+$/.test(r.value)||Number(r.value)<1)?"Введите целые суммы от 1 ₽."
    : rows.some((r,i)=>!/^\d{4}-/.test(r.dueDate)||r.dueDate<"1000-01-01"||(i>0&&r.dueDate<=rows[i-1].dueDate))?"Проверьте даты. Каждый следующий взнос должен быть позже предыдущего."
    : total>2147483647?"Сумма графика слишком велика."
    : total<=paid?"Итог должен быть больше внесённой суммы. Для завершения закройте выкуп."
    : !deal.customTariff && total<deal.scooterPrice?"Итог ниже стоимости техники. Проверьте сумму графика.":"";
  const update=(i:number,patch:Partial<typeof items[number]>)=>{
    setError("");setItems(items.map((r,j)=>i===j?{...r,...patch}:r));
  };
  async function submit(){
    if(busy||invalid||!changed||reason.trim().length<5)return;
    setError("");setBusy(true);
    try{
      const data=await api.post<Result>("/api/buyout/deals/"+deal.id+"/correction",{
        expected,rows,reason,confirm:result?.version,
      });
      if(!result){setResult(data);return;}
      await query.invalidateQueries();
      toast.success("График исправлен. Остаток "+rub(data.progress.left));
      close();
    }catch(e){
      setError(e instanceof Error?e.message:"Не удалось проверить график");
      setResult(null);
      void query.invalidateQueries({queryKey:["buyout"]});
    }finally{setBusy(false)}
  }
  return createPortal(<dialog ref={dialog} className="bo-correct" aria-labelledby="bc-title"
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <header>
      <div><small>Выкуп №{String(deal.id).padStart(4,"0")} · {deal.clientName}</small>
      <h2 id="bc-title">{result?"Проверьте изменения":"Исправить график"}</h2></div>
      <button type="button" aria-label="Закрыть" onClick={close} disabled={busy}><X size={19}/></button>
    </header>
    <div className="bc-scroll" ref={scroll}>
      {!result?<fieldset disabled={busy}>
        <div className="bc-note"><CalendarRange size={19}/><div>Первоначальный взнос {rub(deal.downPayment)} сохраняется. Можно изменить даты и суммы или убрать лишний взнос. Полученные деньги зачтутся с первой даты нового графика.</div></div>
        <label className="bc-reason">Причина для журнала · от 5 символов
          <input maxLength={500} placeholder="Например, лишняя неделя в начале" value={reason} onChange={e=>{setReason(e.target.value);setError("")}}/>
        </label>
        <div className="bc-line bc-label"><span>Дата взноса</span><span>Сумма, ₽</span></div>
        {items.map((r,i)=><div className="bc-line" key={r.id}>
          {r.removed?<><del>{date(expected[i].dueDate)}</del><del>{rub(expected[i].amount)}</del></>:<>
            <input type="date" min="1000-01-01" max="9999-12-31" aria-label={"Дата взноса "+(i+1)} value={r.dueDate} onChange={e=>update(i,{dueDate:e.target.value})}/>
            <input inputMode="numeric" maxLength={10} aria-label={"Сумма взноса "+(i+1)} value={r.value} onChange={e=>update(i,{value:e.target.value})}/>
          </>}
          <button type="button" disabled={!r.removed && kept.length===1} onClick={()=>update(i,{removed:!r.removed})}
            aria-label={(r.removed?"Вернуть взнос ":"Убрать взнос ")+(i+1)}>{r.removed?<Undo2 size={17}/>:<Trash2 size={17}/>}</button>
        </div>)}
      </fieldset>:<>
        <div className="bc-summary">
          {[
            ["Взносов",expected.length,result.terms.paymentsCount],
            ["Первый платёж",date(expected[0].dueDate),date(result.terms.startDate)],
            ["По договору",rub(deal.total),rub(result.terms.total)],
            ...(!deal.customTariff?[["Наценка",rub(deal.markup),rub(result.terms.markup)]]:[]),
            ["Просрочено",rub(result.old.overdueAmount),rub(result.progress.overdueAmount)],
            ["Остаток",rub(result.old.left),rub(result.progress.left)],
          ].map(([label,from,to])=><div key={label}><span>{label}</span><span>{from}</span><ArrowRight size={14}/><b>{to}</b></div>)}
        </div>
        <div className="bc-note"><Check size={18}/><div>Получено {rub(paid)}, включая первый взнос. Суммы и даты поступлений сохранятся. Изменения попадут в журнал и в новую печатную форму договора.</div></div>
        <p className="bc-why">{reason}</p>
        <div className="bc-review bc-label"><span>По графику</span><span>Внесено</span><span>Остаток</span></div>
        {result.schedule.map(r=><div className="bc-review" key={r.id}>
          <span>{date(r.dueDate)}<small className="block">{rub(r.amount)}</small></span>
          <span>{r.paidAmount?rub(r.paidAmount):"—"}{r.paidAt&&<small className="block">{received(r.paidAt)}</small>}</span>
          <b>{r.amount>r.paidAmount?rub(r.amount-r.paidAmount):<span className="text-green-700">0 ₽ ✓</span>}</b>
        </div>)}
      </>}
    </div>
    <footer>
      {(invalid||error)&&<p role="alert">{invalid||error}</p>}
      <div>{result?<button type="button" disabled={busy} onClick={()=>setResult(null)}>Изменить</button>:
        <div><small>Итого · {rows.length} взн.</small><strong>{invalid?"—":rub(total)}</strong></div>}
        <button type="button" className="bc-next" onClick={submit} disabled={busy||!!invalid||!changed||reason.trim().length<5}>
          {busy?"Подождите…":result?"Сохранить график":"Проверить"}{result?<Check size={17}/>:<ArrowRight size={17}/>}
        </button>
      </div>
    </footer>
  </dialog>,document.body);
}
