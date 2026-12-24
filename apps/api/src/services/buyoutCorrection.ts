import {z} from "zod";
import {applyPayment, computeProgress} from "./buyoutMath.js";
import {moscowDay} from "./buyoutSettlement.js";
import type {buyoutDeals,buyoutPayments,buyoutSchedule} from "../db/schema.js";

const day=z.string().date().regex(/^[1-9]\d{3}-/);
const sum=z.number().int().nonnegative().max(2147483647);
const line=z.object({id:z.number().int().positive(),dueDate:day,amount:sum.positive()}).strict();
const entry=z.object({
  kind:z.enum(["investment","damage","fine","credit"]),
  date:day, cost:sum, charge:sum, dueDate:day.optional(),
  credit:z.object({basis:sum.positive(),amount:sum.positive(),dueDate:day}).strict().optional(),
  items:z.array(z.object({title:z.string().trim().min(2).max(120),amount:sum}).strict()).max(30),
}).strict();
export type Entry=z.infer<typeof entry>&{photos?:string[]};
export const correctionInput=z.object({
  rows:z.array(line.extend({id:z.number().int().refine(n=>n!==0)})).min(1).max(120),
  expected:z.array(line.extend({paidAmount:sum})).min(1).max(120),
  reason:z.string().trim().min(5).max(500),
  photos:z.array(z.string().max(800000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/)).max(4).optional(),
  confirm:z.string().length(64).optional(),
  dates:z.array(z.object({id:z.number().int().positive(),from:day,to:day}).strict()).optional(),
  terms:z.object({period:z.enum(["week","month"]),termMonths:sum.min(1).max(120),
    downPayment:sum,scooterPrice:sum}).strict().optional(),
  entry:entry.optional(),
  basis:z.number().int().positive().optional(),
  undo:z.number().int().positive().optional(),
}).strict();

type Contract=Pick<typeof buyoutDeals.$inferSelect,"total"|"financed"|"scooterPrice"|"markup"|"downPayment"|"customTariff"> &
  Partial<Pick<typeof buyoutDeals.$inferSelect,"period"|"termMonths"|"extraCharges">>;
type Receipt=Pick<typeof buyoutPayments.$inferSelect,"id"|"kind"|"amount"|"paidAt">;
type Plan=Pick<typeof buyoutSchedule.$inferSelect,"id"|"dueDate"|"amount"|"paidAmount">;
export class CorrectionConflict extends Error {}
export function fail(message:string):never {throw new CorrectionConflict(message)}

export function correctedBuyout(deal:Contract,before:Plan[],receipts:Receipt[],input:z.infer<typeof correctionInput>) {
  const {expected,entry:e,dates=[],terms:t}=input;
  const rows=input.rows.map(r=>({...r}));
  if(expected.length!==before.length||expected.some((r,i)=>{
    const b=before[i]!;
    return r.id!==b.id||r.dueDate!==b.dueDate||r.amount!==b.amount||r.paidAmount!==b.paidAmount;
  }))fail("График или оплаты изменились. Откройте исправление заново.");
  const order=rows.map(r=>r.id<0?before.length-r.id:before.findIndex(b=>b.id===r.id));
  if(order.some((idx,i)=>idx<0||(i>0&&idx<=order[i-1]!)))fail("Проверьте строки исходного графика.");
  const changed=rows.length!==before.length||rows.some((r,i)=>r.id!==before[i]!.id||r.amount!==before[i]!.amount||r.dueDate!==before[i]!.dueDate);
  const sameTerms=!t||t.period===deal.period&&t.termMonths===deal.termMonths&&t.downPayment===deal.downPayment&&t.scooterPrice===deal.scooterPrice;
  if(e){
    if(changed||!sameTerms||dates.length||input.basis)fail("Оформите изменение условий отдельно.");
    if(e.date>moscowDay()||e.charge&&(!e.dueDate||e.dueDate<e.date)||!e.charge&&e.dueDate)
      fail("Проверьте дату операции и срок оплаты.");
    if(e.kind==="credit"){
      if(!e.credit||e.cost||e.charge||e.items.length)fail("Проверьте сумму снижения.");
      const row=rows.find(r=>r.dueDate===e.credit!.dueDate);
      if(!row||e.credit.amount>row.amount-before.find(r=>r.id===row.id)!.paidAmount)
        fail("Снижение больше неоплаченного остатка взноса.");
      row.amount-=e.credit.amount;
      if(!row.amount)rows.splice(rows.indexOf(row),1);
      if(!rows.length)fail("Для полного погашения выберите закрытие выкупа.");
    }else if(e.credit)fail("Уточните основание снижения.");
    if(e.kind==="investment"&&(!e.cost||e.charge||e.items.length)||
      e.kind==="fine"&&(!e.charge||e.cost||e.items.length)||
      e.kind==="damage"&&(!e.items.length||e.items.reduce((s,r)=>s+r.amount,0)!==e.charge))
      fail("Проверьте состав акта и сумму компенсации.");
    if(e.charge&&e.dueDate){
      const onDate=rows.find(r=>r.dueDate===e.dueDate);
      if(onDate)onDate.amount+=e.charge;
      else rows.push({id:-1,dueDate:e.dueDate,amount:e.charge});
      rows.sort((a,b)=>a.dueDate.localeCompare(b.dueDate));
    }
  }else if(!changed&&sameTerms&&!dates.length)fail("Измените условия или дату поступления.");
  if(rows.length>120||rows.some((r,i)=>i>0&&r.dueDate<=rows[i-1]!.dueDate))
    fail("Допустимо до 120 взносов. Каждая дата должна быть позже предыдущей.");
  const revised=receipts.map(p=>({...p}));
  if(new Set(dates.map(d=>d.id)).size!==dates.length)fail("Платёж указан дважды.");
  for(const d of dates){
    const p=revised.find(p=>p.id===d.id);
    if(!p||moscowDay(p.paidAt)!==d.from||d.to>moscowDay()||d.from===d.to)
      fail("Проверьте дату поступления. Возможно, платёж уже изменён.");
    p.paidAt=new Date(d.to+"T12:00:00+03:00");
  }
  const paid=receipts.reduce((s,p)=>s+p.amount,0);
  if(receipts.some(p=>p.amount<=0)||before.some(r=>r.paidAmount<0||r.paidAmount>r.amount)||
    before.reduce((s,r)=>s+r.paidAmount,deal.downPayment)!==paid||
    before.reduce((s,r)=>s+r.amount,0)!==deal.financed||
    deal.financed+deal.downPayment!==deal.total||deal.scooterPrice+deal.markup+(deal.extraCharges??0)!==deal.total)
    fail("Суммы договора, графика и поступлений расходятся. Сначала сверьте платежи.");
  const downPayment=t?.downPayment??deal.downPayment;
  if(downPayment>paid)fail("Первоначальный взнос превышает фактические поступления.");
  const financed=rows.reduce((s,r)=>s+r.amount,0);
  const total=financed+downPayment;
  if(total<=paid)fail("Итог должен превышать уже внесённое. Для завершения используйте закрытие выкупа.");
  if(total>2147483647)fail("Сумма графика слишком велика.");
  // Компенсация ущерба и штраф не являются наценкой, скидку при досрочном выкупе на них не даём.
  const extraCharges=(deal.extraCharges??0)+(e?.charge??0)-(e?.credit?.amount??0);
  if(extraCharges<0)fail("Снижение превышает сумму начислений.");
  const scooterPrice=deal.customTariff?total-extraCharges:(t?.scooterPrice??deal.scooterPrice);
  if(scooterPrice<0||total<scooterPrice+extraCharges)fail("Итог ниже стоимости техники. Проверьте сумму графика.");
  const schedule=rows.map((r,i)=>({...r,seq:i+1,paidAmount:0,paidAt:null as Date|null}));
  const allocations=[];
  let downLeft=downPayment;
  // Не меняем ни сумму, ни способ оплаты чека. Меняется только его распределение.
  for(const payment of revised.sort((a,b)=>Number(b.kind==="down_payment")-Number(a.kind==="down_payment")||
    a.paidAt.getTime()-b.paidAt.getTime()||a.id-b.id)){
    const initial=Math.min(payment.amount,downLeft);
    downLeft-=initial;
    if(initial)allocations.push({paymentId:payment.id,rowId:null,amount:initial});
    const {updates,rest}=applyPayment(schedule,payment.amount-initial);
    if(rest)fail("Поступления превышают сумму графика.");
    for(const u of updates){
      const row=schedule.find(r=>r.id===u.id)!;
      allocations.push({paymentId:payment.id,rowId:row.id,amount:u.paidAmount-row.paidAmount});
      row.paidAmount=u.paidAmount;
      row.paidAt=u.closed?payment.paidAt:null;
    }
  }
  const terms={total,financed,scooterPrice,extraCharges,markup:total-scooterPrice-extraCharges,downPayment,
    period:t?.period??deal.period,termMonths:t?.termMonths??deal.termMonths,
    paymentAmount:rows[0]!.amount,paymentsCount:rows.length,startDate:rows[0]!.dueDate,
    customSchedule:rows.map(({dueDate,amount})=>({dueDate,amount}))};
  return {terms,schedule,allocations,receipts:revised,progress:computeProgress(terms,schedule)};
}
