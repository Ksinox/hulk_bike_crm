import {z} from "zod";
import {applyPayment, computeProgress} from "./buyoutMath.js";
import type {buyoutDeals,buyoutPayments,buyoutSchedule} from "../db/schema.js";

const line = z.object({
  id:z.number().int().positive(),
  dueDate:z.string().date().regex(/^[1-9]\d{3}-/),
  amount:z.number().int().positive().max(2147483647),
}).strict();

export const correctionInput = z.object({
  rows:z.array(line).min(1).max(120),
  expected:z.array(line.extend({paidAmount:z.number().int().nonnegative()})).min(1).max(120),
  reason:z.string().trim().min(5).max(500),
  confirm:z.string().length(64).optional(),
}).strict();

type Contract = Pick<typeof buyoutDeals.$inferSelect, "total"|"financed"|"scooterPrice"|"markup"|"downPayment"|"customTariff">;
type Receipt = Pick<typeof buyoutPayments.$inferSelect, "id"|"kind"|"amount"|"paidAt">;
type Plan = Pick<typeof buyoutSchedule.$inferSelect, "id"|"dueDate"|"amount"|"paidAmount">;
export class CorrectionConflict extends Error {}

// Коррекция меняет обязательства. Деньги и даты поступлений берём только из журнала платежей.
export function correctedBuyout(deal:Contract, before:Plan[], receipts:Receipt[], input:z.infer<typeof correctionInput>) {
  const {expected,rows} = input;
  const fail=(message:string):never=>{throw new CorrectionConflict(message)};
  if (expected.length !== before.length || expected.some((r,i)=>{
    const b=before[i]!;
    return r.id!==b.id || r.dueDate!==b.dueDate || r.amount!==b.amount || r.paidAmount!==b.paidAmount;
  })) fail("График или оплаты изменились. Откройте исправление заново.");
  const order=rows.map(r=>before.findIndex(b=>b.id===r.id));
  if (order.some((idx,i)=>idx<0 || (i>0 && idx<=order[i-1]!))) fail("Проверьте строки исходного графика.");
  if (rows.some((r,i)=>i>0 && r.dueDate<=rows[i-1]!.dueDate)) fail("Каждая следующая дата должна быть позже предыдущей.");
  if (rows.length===before.length && rows.every((r,i)=>r.amount===before[i]!.amount && r.dueDate===before[i]!.dueDate))
    fail("Измените дату, сумму или уберите лишний взнос.");
  const down=receipts.filter(p=>p.kind==="down_payment");
  const regular=receipts.filter(p=>p.kind!=="down_payment")
    .sort((a,b)=>a.paidAt.getTime()-b.paidAt.getTime() || a.id-b.id);
  const paid=regular.reduce((sum,p)=>sum+p.amount,0);
  if (down.reduce((sum,p)=>sum+p.amount,0)!==deal.downPayment ||
      receipts.some(p=>p.amount<=0) || before.some(r=>r.paidAmount<0 || r.paidAmount>r.amount) ||
      before.reduce((sum,r)=>sum+r.paidAmount,0)!==paid ||
      before.reduce((sum,r)=>sum+r.amount,0)!==deal.financed ||
      deal.financed+deal.downPayment!==deal.total || deal.scooterPrice+deal.markup!==deal.total)
    fail("Суммы договора, графика и поступлений расходятся. Сначала сверьте платежи.");
  const financed=rows.reduce((sum,r)=>sum+r.amount,0);
  const total=financed+deal.downPayment;
  if (financed<=paid) fail("Новый итог должен превышать уже внесённое. Для завершения используйте закрытие выкупа.");
  if (total>2147483647) fail("Сумма графика слишком велика.");
  if (!deal.customTariff && total<deal.scooterPrice) fail("Итог ниже стоимости техники. Проверьте сумму графика.");
  const schedule=rows.map((r,i)=>({...r,seq:i+1,paidAmount:0,paidAt:null as Date|null}));
  const allocations=[];
  for (const payment of regular) {
    const {updates,rest}=applyPayment(schedule,payment.amount);
    if(rest) fail("Поступления превышают сумму графика.");
    for(const u of updates) {
      const row=schedule.find(r=>r.id===u.id)!;
      allocations.push({paymentId:payment.id,rowId:row.id,amount:u.paidAmount-row.paidAmount});
      row.paidAmount=u.paidAmount;
      row.paidAt=u.closed ? payment.paidAt : null;
    }
  }
  const terms={
    total,financed,markup:deal.customTariff?0:total-deal.scooterPrice,
    scooterPrice:deal.customTariff?total:deal.scooterPrice,
    paymentAmount:rows[0]!.amount,paymentsCount:rows.length,startDate:rows[0]!.dueDate,
    customSchedule:rows.map(({dueDate,amount})=>({dueDate,amount})),
  };
  return {terms,schedule,allocations,progress:computeProgress({...terms,downPayment:deal.downPayment},schedule)};
}
