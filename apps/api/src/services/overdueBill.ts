import { overdueDailyRate } from "./overdueCharge.js";

const day = 86_400_000;
// Московские календарные даты не зависят от TZ процесса.
const date = new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Moscow",year:"numeric",month:"2-digit",day:"2-digit"});
export const localDay = (d: Date) => date.format(d);
const plus = (d:string,n:number)=>new Date(Date.parse(d)+n*day).toISOString().slice(0,10);

export type FineBasis = { end?: string; days?: number; perDay?: number; asOf?: string; clear?: boolean; dayDelta?: number; fixedFine?: number };
type Entry = { id:number; kind:string; amount:number; createdAt:Date; appliedToEndPlanned:boolean; fineBasis?:FineBasis|null };
type Rental = { status:string; rate:number; rateUnit:string; equipmentJson:unknown; endPlannedAt:Date };
type Portion = { id:number; recorded:string; from?:string; to?:string; days?:number; perDay?:number; charge:number; balance:number };

export function overdueBill(r:Rental, entries:Entry[], asOf = localDay(new Date())) {
  const end = localDay(r.endPlannedAt);
  const daily = overdueDailyRate(r.rate,r.rateUnit,r.equipmentJson);
  const perDay = Math.round(daily/2);
  const active = r.status === "active";
  const days = active ? Math.max(0,(Date.parse(asOf)-Date.parse(end))/day) : 0;
  const portions:Portion[] = [];
  const credits:{date:string; amount:number}[] = [];
  // Штраф, погашенный до оплаты самих дней, относится к тому же периоду.
  // Остаток нельзя зачесть второй раз или против следующей просрочки.
  function offset(start:string, gross:number) {
    for(const c of credits) {
      if(c.date <= start || !c.amount) continue;
      const used = Math.min(gross,c.amount);
      c.amount -= used;
      gross -= used;
      if(!gross) break;
    }
    return gross;
  }
  for(const e of entries.filter(e=>e.kind.startsWith("overdue_fine_"))
    .sort((a,b)=>a.createdAt.getTime()-b.createdAt.getTime() || a.id-b.id)) {
    const b = e.fineBasis;
    if (e.kind === "overdue_fine_carry") {
      const known = b?.end && b.days && b.perDay;
      const charge = known ? b.days! * b.perDay! : e.amount;
      // В старой версии иногда записывался уже уменьшенный перенос.
      const balance = known ? Math.min(e.amount,offset(b.end!,charge)) : e.amount;
      portions.push({id:e.id, recorded:localDay(e.createdAt),charge,balance,
        ...(known ? {from:plus(b.end!,1),to:plus(b.end!,b.days!),days:b.days,perDay:b.perDay}:{})});
    } else if (b?.clear) {
      portions.length=0;
      credits.length=0;
    } else if(e.kind==="overdue_fine_payment" || (e.kind==="overdue_fine_forgive" && !e.appliedToEndPlanned)){
      let left = e.amount;
      for(const row of portions){
        const used = Math.min(left,row.balance);
        row.balance-=used;
        left-=used;
        if(!left) break;
      }
      if(left) credits.push({date:b?.asOf ?? localDay(e.createdAt),amount:left});
    }
  }
  // При завершении остаток фиксируется в ручном долге. Архив не открываем повторно.
  const history = active ? portions.filter(p=>p.balance>0) : [];
  const carried = history.reduce((s,p)=>s+p.balance,0);
  // День продлевает срок только после полной оплаты. Неиспользованная
  // часть остаётся оплатой проката, а не деньгами в кошельке.
  const dayCredit = Math.min(days*daily, Math.max(0,
    entries.reduce((sum,e)=>sum+(e.fineBasis?.dayDelta ?? 0),0)));
  const daysCharge = days*daily - dayCredit;
  const charge = days*perDay;
  const current = offset(end,charge);
  const fine = current+carried;
  return {end,days,daily,perDay,charge,current,carried,history,fine,dayCredit,daysCharge,total:daysCharge+fine};
}

// Сравниваем остатки на ОДНУ дату ввода. Внесённый штраф не является результатом
// пересчёта. Залог, паркинг и ручные начисления здесь не входят в просрочку.
export function backdateAudit(enteredOn:string, paidOn:string, before:ReturnType<typeof overdueBill>,
  after:ReturnType<typeof overdueBill>, rentPaid:number, finePaid:number) {
  if (paidOn>=enteredOn) return undefined;
  const snapshot=(v:ReturnType<typeof overdueBill>)=>({
    days:v.days, rent:v.daysCharge, fine:v.fine, daily:v.daily, perDay:v.perDay, end:v.end,
  });
  const fineChange=before.fine-after.fine-finePaid;
  return { enteredOn,paidOn,before:snapshot(before),after:snapshot(after),finePaid,rentPaid,
    recalculatedFine:Math.max(0,fineChange), addedFine:Math.max(0,-fineChange),reconstructed:false };
}
