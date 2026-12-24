import {it,expect} from "vitest";
import {adjustmentPlan,adjustmentState} from "./debtAdjustment.js";
const day="2026-12-24";
const rental={rate:600,rateUnit:"day",status:"active",equipmentJson:[],endPlannedAt:new Date("2026-12-22T13:00:00Z")};
const entry={kind:"manual_charge",amount:1800,createdAt:new Date(day),id:1,comment:"Остаток при возврате 2026-12-24 · аренда 1200 ₽, штраф 600 ₽",appliedToEndPlanned:true};
for(const status of ["active","completed"]){
 it("отдельные и совместные правки без движения денег · "+status,()=>{
   let r={...rental,status};
   const entries:Parameters<typeof adjustmentState>[1]=status==="completed"?[entry]:[];
   expect(adjustmentState(r,entries,day)).toMatchObject({rent:1200,fine:600});
   for (const [rent,fine] of [[1200,300],[900,300],[600,300],[600,850],[1400,850],[0,850],[0,0]] as const) {
     const plan=adjustmentPlan(r,adjustmentState(r,entries,day),rent,fine);
     for(const e of plan.entries){
       expect(e.kind).not.toContain("payment");
       entries.push({...entry,appliedToEndPlanned:false,...e,id:entries.length+1,comment:"Корректировка"});
     }
     r={...r,endPlannedAt:plan.end};
     expect(adjustmentState(r,entries,day)).toMatchObject({rent,fine});
   }
   if(status==="active")expect(adjustmentState(r,entries,"2026-12-25")).toMatchObject({rent:600,fine:300});
 });
}
it("не начисляет штраф повторно после частичной оплаты при возврате",()=>{
 const items=[entry,{...entry,id:2,kind:"manual_forgive",amount:1400}];
 expect(adjustmentState({...rental,status:"completed"},items,day)).toMatchObject({rent:0,fine:400});
});
