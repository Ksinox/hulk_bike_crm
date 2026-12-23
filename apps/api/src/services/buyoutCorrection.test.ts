import {describe,it,expect} from "vitest";
import {correctedBuyout,correctionInput} from "./buyoutCorrection.js";
import {periodDate} from "./buyoutPlan.js";
import {computeProgress,computeDiscipline} from "./buyoutMath.js";

const deal={total:155000,financed:120000,downPayment:35000,markup:45000,scooterPrice:110000,customTariff:false};
const expected=Array.from({length:24},(_,i)=>({id:i+1,dueDate:periodDate("2026-11-05","week",i),
  amount:i===23?28920:3960,paidAmount:i<6?3960:0}));
const rows=expected.slice(1).map(({paidAmount,...r})=>r);
const input={expected,rows,reason:"Лишняя первая неделя"};
const receipts=[35000,3960,3960,3960,3960,7920].map((amount,i)=>({id:i,amount,
  paidAt:new Date(periodDate("2026-11-05","week",i===5?6:i)+"T09:00:00Z"),kind:i?"regular":"down_payment"}));
const today=new Date("2026-12-24T10:00:00Z");
describe("Изменение графика действующего выкупа",()=>{
  it("убирает обязательство и сдвигает оплаты до 17 декабря без изменения денег",()=>{
    const r=correctedBuyout(deal,expected,receipts,input);
    expect(r.terms).toMatchObject({total:151040,markup:41040,financed:116040,paymentsCount:23,paymentAmount:3960,startDate:"2026-11-12"});
    expect(r.schedule.at(-1)).toMatchObject({amount:28920,seq:23,dueDate:"2027-04-15"});
    expect(r.schedule[5]).toMatchObject({paidAmount:3960,paidAt:receipts[5]!.paidAt,dueDate:"2026-12-17"});
    expect(computeProgress({...deal,...r.terms},r.schedule,today)).toMatchObject({left:92280,paid:23760,paidCount:6,overdueAmount:0,nextDue:{date:"2026-12-24",amount:3960}});
    expect(computeDiscipline(r.schedule)).toMatchObject({onTime:5,late:1});
    expect(r.allocations.filter(a=>a.paymentId===5)).toHaveLength(2);
  });
  it("учитывает ещё один реальный платёж и частичную оплату",()=>{
    const old=expected.map((r,i)=>i===6?{...r,paidAmount:3960}:r);
    const p=[...receipts,{...receipts[4]!,id:7,paidAt:new Date("2026-12-17T07:00Z")}];
    const r=correctedBuyout(deal,old,p,{...input,expected:old});
    expect(r.progress.left).toBe(88320);
    expect(r.schedule[6]!.paidAmount).toBe(3960);
    const edit=correctedBuyout(deal,old,p,{...input,expected:old,rows:rows.map((r,i)=>i?r:{...r,amount:4000})});
    expect(edit.schedule[6]).toMatchObject({paidAmount:3920,paidAt:null});
  });
  it("обрабатывает смену даты без изменения итогов",()=>{
    const all=expected.map(({paidAmount,...r},i)=>i?r:{...r,dueDate:"2026-11-06"});
    const out=correctedBuyout(deal,expected,receipts,{...input,rows:all});
    expect(out.terms.total).toBe(deal.total);
    expect(out.terms.startDate).toBe("2026-11-06");
  });
  it("не даёт менять оплаченные суммы, присылать чужие строки или устаревшие данные",()=>{
    for(const bad of [{rows:[]},{reason:" "},{rows:[{...rows[0],amount:-1}]},{rows:[{...rows[0],paidAmount:1}]},
      {rows:[{...rows[0],dueDate:"2026-02-29"}]}]) expect(correctionInput.safeParse({...input,...bad}).success).toBe(false);
    for(const bad of [{expected:expected.slice(1)},{rows:rows.slice(0,1)},{rows:[...rows].reverse()},
      {rows:[rows[0]!,...rows]},{rows:[{...rows[0]!,id:111},...rows.slice(1)]}])
      expect(()=>correctedBuyout(deal,expected,receipts,{...input,...bad})).toThrow();
    expect(()=>correctedBuyout(deal,expected,receipts.slice(1),input)).toThrow();
    expect(()=>correctedBuyout(deal,expected,receipts.slice(0,-1),input)).toThrow();
  });
});
