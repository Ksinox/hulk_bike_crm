import {overdueBill,localDay,type FineBasis} from "./overdueBill.js";
type Rental=Parameters<typeof overdueBill>[0];
type Entry=Parameters<typeof overdueBill>[1][number]&{comment:string|null};
export type Adjustment={kind:"manual_charge"|"manual_forgive"|"overdue_fine_carry"|"overdue_fine_forgive"|"overdue_days_forgive";amount:number;fineBasis?:FineBasis;appliedToEndPlanned?:boolean};

// При возврате оба остатка фиксируются одной строкой. Платежи по ней
// сначала закрывают основной долг. Старые записи содержат разбивку в тексте.
export function adjustmentState(r:Rental,entries:Entry[],today=localDay(new Date())){
  const bill=overdueBill(r,entries,today);
  let fixed=0, fixedFine=0;
  for(const e of [...entries].sort((a,b)=>a.id-b.id)){
    if(e.kind==="manual_charge"){
      fixed+=e.amount;
      const previous=e.comment?.match(/^Остаток при возврате .* · аренда (\d+) ₽, штраф (\d+) ₽$/);
      fixedFine+=e.fineBasis?.fixedFine??(previous&&Number(previous[1])+Number(previous[2])===e.amount?Number(previous[2]):0);
    }
    if(e.kind==="manual_forgive"){
      fixed=Math.max(0,fixed-e.amount);
      fixedFine=Math.min(fixed,Math.max(0,fixedFine-(e.fineBasis?.fixedFine??0)));
    }
  }
  return {rent:fixed-fixedFine+bill.daysCharge,fine:fixedFine+bill.fine, fixedFine, fixedRent:fixed-fixedFine,
    daily:bill.daily,credit:bill.dayCredit,days:bill.days,end:bill.end,asOf:today,lastId:entries.reduce((n,e)=>Math.max(n,e.id),0)};
}

export function adjustmentPlan(r:Rental, before:ReturnType<typeof adjustmentState>, rent:number,fine:number){
  const entries:Adjustment[]=[];
  const reduce=before.rent-rent;
  const fixedReduction=Math.min(Math.max(0,reduce),before.fixedRent);
  if(reduce<0)entries.push({kind:"manual_charge",amount:-reduce});
  if(fixedReduction)entries.push({kind:"manual_forgive",amount:fixedReduction});
  const amount=reduce-fixedReduction;
  const days=amount>0 && before.daily>0 ? Math.min(before.days,Math.floor((amount+before.credit)/before.daily)):0;
  if(amount>0)entries.push({kind:"overdue_days_forgive", amount,appliedToEndPlanned:days>0,
    fineBasis:{dayDelta:amount-days*before.daily}});
  // Сдвиг срока не списывает штраф автоматически. Переносим только начисленное.
  const perDay=Math.round(before.daily/2);
  if(days && perDay)entries.push({kind:"overdue_fine_carry",amount:days*perDay,appliedToEndPlanned:true,
    fineBasis:{end:before.end,days,perDay}});
  const delta=fine-before.fine;
  if(delta>0)entries.push(r.status==="active"?{kind:"overdue_fine_carry",amount:delta}:
    {kind:"manual_charge",amount:delta,fineBasis:{fixedFine:delta}});
  if(delta<0){
    const fixed=Math.min(-delta,before.fixedFine);
    if(fixed)entries.push({kind:"manual_forgive",amount:fixed,fineBasis:{fixedFine:fixed}});
    if(-delta>fixed)entries.push({kind:"overdue_fine_forgive",amount:-delta-fixed,fineBasis:{asOf:before.asOf}});
  }
  return {entries,days,end:new Date(r.endPlannedAt.getTime()+days*86400000)};
}
