import type {ApiActivityItem} from "@/lib/api/activity";
import {ArrowRight, CalendarClock, Undo2} from "lucide-react";

type Balance={rent:number;fine:number;days:number;end?:string};
type Backdate={paidOn:string; enteredOn:string; paymentId?:number; before?:Balance;after?:Balance;
  rentPaid:number;finePaid:number;recalculatedFine?:number; reconstructed?:boolean};
type Trace={backdate?:Backdate;originalBackdate?:Backdate;beforeRollback?:Balance;afterRollback?:Balance;
  activityId?:number;paymentId?:number;amount?:number;source?:string;kind?:string;extraDays?:number;
  original?:{userName?:string;createdAt?:string};paidPeriod?:{endBefore:string;days:number};
  extensionStart?:string;newEndPlannedAt?:string};
const rub=(v:number)=>v.toLocaleString("ru-RU")+" ₽";
const date=(v:string)=>new Date(v).toLocaleDateString("ru-RU",{timeZone:"Europe/Moscow",day:"2-digit",month:"2-digit"});
export function rentalTrace(item:ApiActivityItem){
  if(item.entity!=="rental" || !item.meta) return;
  const m=item.meta as Trace;
  const undo=item.action==="payment_rolled_back";
  const b=undo?m.originalBackdate:m.backdate;
  if(!b && !(undo && m.activityId))return;
  const payment=m.paymentId??b?.paymentId;
  const amount=m.amount??(b && b.rentPaid+b.finePaid);
  const title=undo ? m.source==="quick_undo"?"Быстрая отмена":m.kind==="extend"?"Откат продления":"Откат платежа"
    :item.action==="rental_extended"?"Продление задним числом":"Оплата задним числом";
  return {m,b,undo,payment,amount,title};
}

export function RentalAudit({item}:{item:ApiActivityItem}){
  const trace=rentalTrace(item);
  if(!trace)return null;
  const {m,b,undo,payment}=trace;
  const from=undo?m.beforeRollback:b?.before;
  const to=undo?m.afterRollback:b?.after;
  const period=m.paidPeriod;
  const start=m.extensionStart??(period?.endBefore&&period.days?new Date(Date.parse(period.endBefore)+86400000).toISOString():undefined);
  const finish=m.newEndPlannedAt??(period?.endBefore&&period.days?new Date(Date.parse(period.endBefore)+period.days*86400000).toISOString():undefined);
  const change=from&&to?to.fine-from.fine:undefined;
  const TitleIcon=undo?Undo2:CalendarClock;
  return <div className="my-3 space-y-3 text-[14px] leading-snug tabular-nums" data-rental-audit="">
    <div className="flex items-start gap-2.5 rounded-2xl bg-surface-soft p-3">
      <TitleIcon size={18} className="mt-0.5 shrink-0 text-blue-600"/>
      <div className="min-w-0">
        <b>{undo?(m.source==="quick_undo"?"Отменено из уведомления":"Откат из хронологии"):b&&"Дата поступления "+date(b.paidOn)}</b>
        <div className="mt-1 text-[13px] text-muted">{[payment&&"Платёж №"+payment,undo&&m.activityId&&"запись №"+m.activityId,
          undo&&m.original?.userName,undo&&m.original?.createdAt&&new Date(m.original.createdAt).toLocaleTimeString("ru-RU",{timeZone:"Europe/Moscow",hour:"2-digit",minute:"2-digit"}),
          !undo&&b&&"внесён "+date(b.enteredOn)].filter(Boolean).join(" · ")}</div>
      </div>
    </div>
    {b&&!undo&&<div className="space-y-1.5 px-1">
      <div className="flex justify-between gap-2"><span>Аренда{start&&finish?" · "+date(start)+" – "+date(finish):""}</span><b>{rub(b.rentPaid)}</b></div>
      <div className="flex justify-between gap-2"><span>На штраф</span><b>{rub(b.finePaid)}</b></div>
    </div>}
    {from&&to&&<div className="rounded-2xl border border-border p-3">
      <div className="mb-2 flex items-center justify-between gap-2 text-[13px] text-muted"><span>Просрочка</span><span>{from.days} дн. → {to.days} дн.</span></div>
      <div className="flex items-center justify-between gap-1 font-display text-[20px] font-bold">
        <span className="text-muted">{rub(from.rent+from.fine)}</span><ArrowRight size={18} className="text-muted"/>
        <span className={undo?"text-red-ink":"text-green-ink"}>{rub(to.rent+to.fine)}</span>
      </div>
      <div className="mt-2 border-t border-border pt-2 text-[13px] text-ink-2">Аренда {rub(to.rent)} · штраф {rub(to.fine)}</div>
      {(undo?change:b?.recalculatedFine)?<div className="mt-1 font-semibold">{undo?"Штраф "+(change!>0?"вырос на ":"снизился на ")+rub(Math.abs(change!)):"Пересчёт штрафа −"+rub(b!.recalculatedFine!)}</div>:null}
    </div>}
    {b?.reconstructed&&<div className="text-[12px] text-muted">Расчёт восстановлен по истории аренды</div>}
  </div>
}
