import { backdateAudit, localDay, overdueBill, type FineBasis } from "./overdueBill.js";
import { extensionCost } from "./rentalDeposit.js";

type LedgerRow = {
  id:number; kind:string; amount:number; createdAt:string;
  appliedToEndPlanned:boolean; fineBasis:FineBasis|null;
};

export type HistoricalPayment = {
  paymentId:number; enteredOn:string; paidOn:string;
  rentPaid:number; finePaid:number;
  snapshot: {
    kind?:string; payKind?:string; debtEntryId?:number; carryEntryId?:number;
    endPlannedAt?:string; rate?:number; rateUnit?:string; equipmentJson?:unknown;
  } | null;
  ledger:LedgerRow[];
};

type Event = {
  newRate?:number; newRateUnit?:string; newEndPlannedAt?:string;
  extraDays?:number; endPlannedShift?:number;
  diff?:{endPlannedAt?:{to?:string}};
};

const unit = (u:unknown) => u==="day" || u==="week";
const positive = (n:unknown):n is number => typeof n==="number" && Number.isSafeInteger(n) && n>0;
const day = 86_400_000;

// Снимок позволяет увидеть долг до и после действия именно в день ввода.
// Не берём действующий тариф и не учитываем последующие погашения или прощения.
export function historicalBackdate(p:HistoricalPayment, meta:Event) {
  const {paymentId, enteredOn, paidOn, rentPaid, finePaid, snapshot:s} = p;
  if (paidOn>=enteredOn) return undefined;
  const fact = {paymentId, enteredOn, paidOn, rentPaid, finePaid, reconstructed:true};
  if (!s?.endPlannedAt) return fact;
  const endPlannedAt = new Date(s.endPlannedAt);
  if (!Number.isFinite(endPlannedAt.getTime())) return fact;
  const entries = p.ledger.map(e=>({...e,createdAt:new Date(e.createdAt)}));
  if (entries.some(e=>!Number.isFinite(e.createdAt.getTime()))) return fact;
  const base = {status:"active", endPlannedAt};
  let before:ReturnType<typeof overdueBill>, after:ReturnType<typeof overdueBill>;
  if (s.kind==="extend") {
    const {newRate, newRateUnit, newEndPlannedAt, extraDays} = meta;
    if (!positive(s.rate) || !unit(s.rateUnit) || !Array.isArray(s.equipmentJson) ||
        !positive(newRate) || !unit(newRateUnit) || !positive(extraDays) ||
        !newEndPlannedAt || meta.diff?.endPlannedAt?.to!==newEndPlannedAt ||
        Date.parse(newEndPlannedAt)!==endPlannedAt.getTime()+extraDays*day ||
        paidOn>localDay(endPlannedAt)) return fact;
    // Набор на продление мог измениться. Доплату за экипировку можно
    // восстановить только из точной суммы продления и нового тарифа.
    const extra = (rentPaid-extensionCost(newRate,newRateUnit==="week",extraDays,0))/extraDays;
    if (!Number.isSafeInteger(extra) || extra<0) return fact;
    before = overdueBill({...base,rate:s.rate,rateUnit:s.rateUnit,equipmentJson:s.equipmentJson},entries,enteredOn);
    after = overdueBill({...base,rate:newRate,rateUnit:newRateUnit,endPlannedAt:new Date(newEndPlannedAt),
      equipmentJson:[{price:extra}]},entries,enteredOn);
  } else if (s.payKind==="overdue_days" && positive(s.debtEntryId) && positive(s.carryEntryId)) {
    const shift = meta.endPlannedShift;
    if (!positive(shift) || finePaid) return fact;
    const rate = rentPaid/shift;
    const carry = entries.find(e=>e.id===s.carryEntryId && e.kind==="overdue_fine_carry");
    const payment = entries.find(e=>e.id===s.debtEntryId && e.kind==="overdue_days_payment");
    // У старых оплат нет снимка тарифа. Подтверждаем его независимо
    // по полным суткам и ставке из переноса штрафа этой же операции.
    if (!positive(rate) || !payment?.appliedToEndPlanned || payment.amount!==rentPaid ||
        !carry || carry.id<=payment.id || carry.fineBasis?.end!==localDay(endPlannedAt) ||
        carry.fineBasis.days!==shift || carry.fineBasis.perDay!==Math.round(rate/2) ||
        entries.some(e=>e.id>payment.id && e.id!==carry.id)) return fact;
    const previous = {...base,rate,rateUnit:"day",equipmentJson:[]};
    before = overdueBill(previous,entries.filter(e=>e.id<payment.id),enteredOn);
    after = overdueBill({...previous,endPlannedAt:new Date(endPlannedAt.getTime()+shift*day)},entries,enteredOn);
  } else return fact;
  return {...backdateAudit(enteredOn,paidOn,before,after,rentPaid,finePaid),...fact};
}
