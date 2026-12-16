import { useState } from "react";
import { CalendarRange, ChevronLeft, ChevronRight } from "lucide-react";
import { InlineRangeCalendar } from "@/components/ui/date-picker";
import { listRecentBillingPeriods } from "@/lib/billingPeriod";
import { fullDate } from "./FinanceForm";
import { keyOfPeriod } from "./Finance";

export type RangeMode = "period"|"quarter"|"half"|"year"|"custom";
export type PeriodChoice={mode:RangeMode;back:number;custom:{from:string;to:string}|null};
export const SPAN:Record<RangeMode,number>={period:1,quarter:3,half:6,year:12,custom:1};
const quick=[["period","Месяц"],["quarter","3 месяца"],["half","Полгода"],["year","Год"]] as const;

export function PeriodBar({value,onApply}:{value:PeriodChoice;onApply:(next:PeriodChoice)=>void}){
  const [draft,setDraft]=useState(value);
  const [picking,setPicking]=useState(false);
  const {mode,back,custom}=draft;
  const span=SPAN[mode];
  const list=listRecentBillingPeriods(back+span);
  const end=new Date(list[back]!.end.getTime()-1);
  const from=mode==="custom"?custom!.from:keyOfPeriod(list.at(-1)!);
  const to=mode==="custom"?custom!.to:end.toLocaleDateString("sv-SE");
  const shift=(n:number)=>setDraft({...draft,back:Math.max(0,back+n)});
  return <div className="fw-period">
    <div className="fw-period-range">
      <button aria-label="Предыдущий период" disabled={mode==="custom"} onClick={()=>shift(span)}><ChevronLeft size={20}/></button>
      <b>{fullDate(from)} – {fullDate(to)}</b>
      <button aria-label="Следующий период" disabled={mode==="custom"||!back} onClick={()=>shift(-span)}><ChevronRight size={20}/></button>
    </div>
    <div className="fd-segments fw-choice">
      {quick.map(([id,text])=><button key={id} aria-pressed={!picking&&id===mode} onClick={()=>{
        setDraft({mode:id,back:0,custom:null});setPicking(false);
      }}>{text}</button>)}
    </div>
    <button className="fw-link" aria-expanded={picking} onClick={()=>setPicking(!picking)}><CalendarRange size={17}/>{mode==="custom"?"Изменить даты":"Свой период"}</button>
    {picking&&<InlineRangeCalendar ariaLabel="Даты отчёта" from={custom?.from??null} to={custom?.to??null}
      onChange={next=>{setDraft({mode:"custom",back:0,custom:next});setPicking(false)}} className="max-w-full border-0 p-0"/>}
    {picking?<p className="fw-hint">Выберите первый и последний день</p>:
      <button className="fd-primary" onClick={()=>onApply(draft)}>Показать отчёт</button>}
  </div>;
}
