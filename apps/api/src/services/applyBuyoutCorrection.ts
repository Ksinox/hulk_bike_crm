import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {and,asc,desc,eq,isNull,sql} from "drizzle-orm";
import type {FastifyRequest} from "fastify";
import type {z} from "zod";
import {db} from "../db/index.js";
import {buyoutDeals,buyoutPayments,buyoutSchedule,buyoutRevisions,debtors,debtorStageEvents} from "../db/schema.js";
import {logActivity} from "./activityLog.js";
import {correctedBuyout,fail,type correctionInput} from "./buyoutCorrection.js";
import {computeProgress} from "./buyoutMath.js";

type Tx=Parameters<Parameters<typeof db.transaction>[0]>[0];
type Deal=typeof buyoutDeals.$inferSelect;
type Case=typeof debtors.$inferSelect;
type Row=typeof buyoutSchedule.$inferSelect;
type Receipt=typeof buyoutPayments.$inferSelect;
function termsOf({total,downPayment,financed,scooterPrice,extraCharges,markup,period,termMonths,startDate,
  paymentsCount,paymentAmount,customSchedule}:Deal){
  return {total,downPayment,financed,scooterPrice,extraCharges,markup,period,termMonths,startDate,paymentsCount,paymentAmount,customSchedule};
}
const caseState=(d:Case)=>({id:d.id,stage:d.stage,clientStatus:d.clientStatus,closedAt:d.closedAt?.toISOString()??null,
  closedReason:d.closedReason,updatedAt:d.updatedAt.toISOString()});
export type Snapshot={
  terms:ReturnType<typeof termsOf>;
  schedule:(Omit<Row,"paidAt">&{paidAt:string|null})[];
  receipts:(Omit<Receipt,"paidAt">&{paidAt:string})[];
  cases:ReturnType<typeof caseState>[];
};
function snapshot(deal:Deal,rows:Row[],payments:Receipt[],cases:Case[]):Snapshot{
  return {terms:termsOf(deal),schedule:rows.map(r=>({...r,paidAt:r.paidAt?.toISOString()??null})),
    receipts:payments.map(p=>({...p,paidAt:p.paidAt.toISOString()})),cases:cases.map(caseState)};
}
const rub=(v:number)=>v.toLocaleString("ru-RU")+" ₽";
const date=(v:string)=>v.split("-").reverse().join(".");
export async function applyBuyoutCorrection(tx:Tx,req:FastifyRequest,id:number,input:z.infer<typeof correctionInput>,photos:string[]=[]) {
  const [deal]=await tx.select().from(buyoutDeals).where(eq(buyoutDeals.id,id)).for("update");
  if(!deal||deal.status!=="active"||deal.earlySettlement)fail("Изменить можно только действующий договор.");
  const cases=await tx.select().from(debtors).where(eq(debtors.buyoutDealId,id)).orderBy(debtors.id).for("update");
  const before=await tx.select().from(buyoutSchedule).where(eq(buyoutSchedule.dealId,id)).orderBy(asc(buyoutSchedule.seq)).for("update");
  const receipts=await tx.select().from(buyoutPayments).where(eq(buyoutPayments.dealId,id)).orderBy(asc(buyoutPayments.id)).for("update");
  const revisions=await tx.select().from(buyoutRevisions).where(and(eq(buyoutRevisions.dealId,id),
    isNull(buyoutRevisions.reversedAt))).orderBy(desc(buyoutRevisions.id));
  const state=snapshot(deal,before,receipts,cases);
  const old=computeProgress(deal,before);
  const userId=req.user.userId;
  const {reason,undo,entry,confirm,...rest}=input;
  const last=revisions[0];
  if(input.basis&&!revisions.some(r=>r.id===input.basis&&r.entry?.kind==="damage"))
    fail("Выберите действующий акт этого договора.");
  if(input.dates?.some(d=>receipts.some(p=>p.id===d.id&&!p.directReceipt))&&cases.length)
    fail("Проверьте поступление через «Должников». Нельзя перенести дату только в одном журнале.");
  let target=state;
  let allocations:ReturnType<typeof correctedBuyout>["allocations"]=[];
  if(undo){
    if(entry||input.terms||input.basis||input.dates?.length||!last||last.id!==undo||!isDeepStrictEqual(last.after,state))
      fail("После правки были другие операции. Автоматический откат изменил бы их. Сверьте историю.");
    target=last.before;
  }else{
    if(entry?.credit){
      const {basis,amount}=entry.credit;
      const charge=revisions.find(r=>r.id===basis)?.entry?.charge??0;
      const credited=revisions.reduce((s,r)=>s+(r.entry?.credit?.basis===basis?r.entry.credit.amount:0),0);
      if(amount>charge-credited)fail("Снижение превышает остаток начисления. Проверьте историю.");
    }
    const calc=correctedBuyout(deal,before,receipts,input);
    if(!entry||entry.charge||entry.credit){
      allocations=calc.allocations;
      const rows=calc.schedule.map(r=>({...r,dealId:id,note:before.find(x=>x.id===r.id)?.note??null}));
      const newReceipts=receipts.map(p=>({...p,paidAt:calc.receipts.find(v=>v.id===p.id)!.paidAt}));
      const next={...deal,...calc.terms,period:calc.terms.period??deal.period,termMonths:calc.terms.termMonths??deal.termMonths};
      target=snapshot(next,rows,newReceipts,cases);
    }
  }
  const terms=target.terms;
  const progress=computeProgress(terms,target.schedule);
  const version=createHash("sha256").update(JSON.stringify([id,deal.updatedAt,state,last?.id,reason,entry,undo,rest,progress])).digest("hex");
  const result={version,terms,schedule:target.schedule,progress,old,downPayment:terms.downPayment};
  if(!confirm)return result;
  if(version!==confirm)fail("Данные изменились. Проверьте новый расчёт.");
  if(!isDeepStrictEqual(state.schedule,target.schedule)){
    await tx.delete(buyoutSchedule).where(eq(buyoutSchedule.dealId,id));
    for(const r of target.schedule){
      const [saved]=await tx.insert(buyoutSchedule).values({...r,id:r.id<0?undefined:r.id,paidAt:r.paidAt?new Date(r.paidAt):null}).returning();
      if(!saved)fail("Не удалось записать график.");
      for(const a of allocations)if(a.rowId===r.id)a.rowId=saved.id;
      r.id=saved.id;
    }
  }
  for(const p of target.receipts){
    if(state.receipts.find(r=>r.id===p.id)?.paidAt===p.paidAt)continue;
    await tx.update(buyoutPayments).set({paidAt:new Date(p.paidAt)}).where(and(eq(buyoutPayments.dealId,id),eq(buyoutPayments.id,p.id)));
  }
  const now=new Date();
  await tx.update(buyoutDeals).set({...terms,updatedAt:now}).where(eq(buyoutDeals.id,id));
  const title=undo?"Отмена изменения №"+undo:entry?.credit?"Снижение начисления №"+entry.credit.basis+" на "+rub(entry.credit.amount):entry?.kind==="damage"?"Акт ущерба":entry?.kind==="investment"?"Вложение в технику":entry?.kind==="fine"?"Штраф":"Исправлены условия";
  const summary=title+" · выкуп №"+id+" · "+rub(deal.total)+" → "+rub(terms.total)+" · остаток "+rub(progress.left)+
    (entry?.charge?" · начислено "+rub(entry.charge):"")+(entry?.cost?" · вложено "+rub(entry.cost):"")+
    (input.basis?" · акт №"+input.basis:"")+(input.dates??[]).map(d=>" · платёж №"+d.id+" "+date(d.from)+" → "+date(d.to)).join("")+" · "+reason;
  for(const c of cases){
    const wasOpen=!c.stage.startsWith("closed_");
    const prior=target.cases.find(x=>x.id===c.id);
    const change=undo?prior&&prior.stage!==c.stage:wasOpen&&!progress.overdueAmount&&old.overdueAmount>0;
    if(change&&prior){
      const [updated]=await tx.update(debtors).set({
        stage:undo?prior.stage:"closed_written_off",clientStatus:undo?prior.clientStatus:"closed",
        closedAt:undo?(prior.closedAt?new Date(prior.closedAt):null):now,
        closedReason:undo?prior.closedReason:"Пересчёт выкупа · "+reason,stageEnteredAt:now,updatedAt:now,
      }).where(eq(debtors.id,c.id)).returning();
      if(!updated)fail("Дело изменилось.");
      await tx.insert(debtorStageEvents).values({debtorId:c.id,fromStage:c.stage,toStage:updated.stage,userId,reason:summary});
      Object.assign(prior,caseState(updated));
    }
    if(change||wasOpen&&old.overdueAmount!==progress.overdueAmount)
      await logActivity(req,{entity:"debtor",entityId:c.id,action:"debt_adjusted",summary,
        meta:{buyoutId:id,reason,before:old.overdueAmount,after:progress.overdueAmount}},tx);
  }
  const savedEntry=entry&&photos.length?{...entry,photos}:entry;
  let revisionId=undo;
  if(undo){
    await tx.update(buyoutRevisions).set({reversedAt:now,reversedBy:userId,reversalReason:reason}).where(eq(buyoutRevisions.id,undo));
  }else{
    const [rev]=await tx.insert(buyoutRevisions).values({dealId:id,userId,entry:savedEntry,reason,before:state,after:target}).returning({id:buyoutRevisions.id});
    revisionId=rev!.id;
  }
  await logActivity(req,{entity:"buyout",entityId:id,action:undo?"correction_reversed":entry?.kind==="damage"?"damage_report":entry?.kind??"schedule_corrected",
    summary:summary+(undo?"":" · №"+revisionId),
    meta:{clientId:deal.clientId,revisionId,reason,allocations,entry:savedEntry,basis:input.basis,dates:input.dates,
      before:{...state.terms,progress:old,schedule:state.schedule},after:{...terms,progress,schedule:target.schedule}},
    diff:{total:{label:"Стоимость договора",kind:"money",from:deal.total,to:terms.total},
      count:{label:"Взносов",kind:"number",from:before.length,to:target.schedule.length},
      left:{label:"Остаток",kind:"money",from:old.left,to:progress.left}}},tx);
  return {...result,revisionId};
}
