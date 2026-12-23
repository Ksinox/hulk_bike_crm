import {createHash} from "node:crypto";
import {and,asc,eq,inArray,sql} from "drizzle-orm";
import type {FastifyRequest} from "fastify";
import type {z} from "zod";
import {db} from "../db/index.js";
import {buyoutDeals,buyoutPayments,buyoutSchedule,debtors} from "../db/schema.js";
import {logActivity} from "./activityLog.js";
import {correctedBuyout,CorrectionConflict,type correctionInput} from "./buyoutCorrection.js";
import {computeProgress} from "./buyoutMath.js";

type Tx=Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function applyBuyoutCorrection(tx:Tx,req:FastifyRequest|null,id:number,input:z.infer<typeof correctionInput>) {
  const [deal]=await tx.select().from(buyoutDeals).where(eq(buyoutDeals.id,id)).for("update");
  if(!deal || deal.status!=="active" || deal.earlySettlement)
    throw new CorrectionConflict("Исправление доступно только для действующего договора.");
  const [linked]=await tx.select({id:debtors.id}).from(debtors).where(
    and(eq(debtors.buyoutDealId,id),sql`${debtors.stage}::text NOT LIKE 'closed_%'`)).limit(1);
  if(linked) throw new CorrectionConflict("По выкупу открыто дело в «Должниках». Сначала сверьте его график.");
  const before=await tx.select().from(buyoutSchedule).where(eq(buyoutSchedule.dealId,id))
    .orderBy(asc(buyoutSchedule.seq)).for("update");
  const receipts=await tx.select().from(buyoutPayments).where(eq(buyoutPayments.dealId,id))
    .orderBy(asc(buyoutPayments.id)).for("update");
  const {terms,schedule,progress,allocations}=correctedBuyout(deal,before,receipts,input);
  const old=computeProgress(deal,before);
  const version=createHash("sha256").update(JSON.stringify([id,deal.updatedAt,deal.total,deal.downPayment,
    before,receipts,terms,progress,input.reason])).digest("hex");
  const result={version,terms,schedule,progress,old,downPayment:deal.downPayment};
  if(!input.confirm) return result;
  if(version!==input.confirm) throw new CorrectionConflict("Данные изменились. Проверьте новый расчёт.");
  const removed=before.filter(r=>!schedule.some(s=>s.id===r.id)).map(r=>r.id);
  if(removed.length) await tx.delete(buyoutSchedule).where(and(eq(buyoutSchedule.dealId,id),inArray(buyoutSchedule.id,removed)));
  for(const {id:rowId,...row} of schedule)
    await tx.update(buyoutSchedule).set(row).where(and(eq(buyoutSchedule.dealId,id),eq(buyoutSchedule.id,rowId)));
  await tx.update(buyoutDeals).set({...terms,updatedAt:new Date()}).where(eq(buyoutDeals.id,id));
  const money=(x:number)=>x.toLocaleString("ru-RU")+" ₽";
  const first=(s:string)=>s.split("-").reverse().join(".");
  await logActivity(req,{
    entity:"buyout",entityId:id,action:"schedule_corrected",
    summary:`Исправлен график выкупа №${String(id).padStart(4,"0")} · ${before.length} → ${schedule.length} взн. · с ${first(terms.startDate)} · ${money(deal.total)} → ${money(terms.total)} · остаток ${money(progress.left)} · ${input.reason}`,
    meta:{clientId:deal.clientId,reason:input.reason,allocations,removed,
      before:{total:deal.total,markup:deal.markup,scooterPrice:deal.scooterPrice,financed:deal.financed,
        startDate:deal.startDate,paymentAmount:deal.paymentAmount,paymentsCount:deal.paymentsCount,
        customSchedule:deal.customSchedule,progress:old,schedule:before},
      after:{...terms,progress,schedule}},
    diff:{
      total:{label:"Стоимость договора",kind:"money",from:deal.total,to:terms.total},
      count:{label:"Взносов",kind:"number",from:before.length,to:schedule.length},
      first:{label:"Первый платёж по графику",kind:"date",from:before[0]!.dueDate,to:terms.startDate},
      left:{label:"Остаток",kind:"money",from:old.left,to:progress.left},
    },
  },tx);
  return result;
}
