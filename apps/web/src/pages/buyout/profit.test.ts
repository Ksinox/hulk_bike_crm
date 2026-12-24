import {expect,it} from "vitest";
import {buyoutCost,buyoutProfit,coverage} from "./portfolio";
const deal={id:1,status:"closed" as const,purchasePrice:10000};
const down={id:1,dealId:1,paidAt:"2026-10-01T10:00:00Z",amount:8000};
const second={...down,id:2,paidAt:"2026-10-31T21:00:00Z",amount:3500};
const third={...down,id:3,paidAt:"2026-12-01T00:00:00Z",amount:3500};
it("делит граничный платёж и относит превышение к месяцу поступления, без дублей",()=>{
 const r=buyoutProfit([deal],[third,second,down,second]);
 expect(r.total).toBe(5000);
 expect(r.months.map(m=>[m.month,m.amount])).toEqual([["2026-12",3500],["2026-11",1500]]);
});
it("до окупаемости и по несостоявшимся выкупам прибыли нет",()=>{
 for(const status of ["defaulted","cancelled","contract","draft"] as const)
   expect(buyoutProfit([{...deal,status}],[down,second]).total).toBe(0);
 expect(buyoutProfit([deal],[down,{...second,amount:2000}]).total).toBe(0);
});
it("не смешивает сделки и не считает неизвестную себестоимость нулём",()=>{
 const r=buyoutProfit([deal,{...deal,id:2,purchasePrice:null},{...deal,id:3}],
   [down,{...second,dealId:2},{...third,dealId:3}]);
 expect(r).toMatchObject({total:0,missing:1,known:2});
});

it("показывает первый рубль сразу, учитывает первоначальный взнос и расходы без двойного вычета",()=>{
 const active={...deal,status:"active" as const};
 expect(buyoutProfit([active],[down,{...second,amount:2001}]).total).toBe(1);
 expect(buyoutProfit([active],[{...down,amount:10001}]).total).toBe(1);
 const r=buyoutProfit([{...active,investments:[{id:1,cost:9000,date:"2026-12-01"}]}],
   [down,second,third,{...third,id:4,amount:4500,paidAt:"2027-01-03T08:00:00Z"}]);
 expect(r.total).toBe(500);
 expect(r.months.map(m=>m.amount)).toEqual([500,-1500,1500]);
});

it("после ремонта порог окупаемости в карточке и обзоре меняется вместе с прибылью",()=>{
 const active={...deal,status:"active" as const,purchasePrice:50000};
 const receipts=[{...down,amount:50001}];
 expect(coverage(buyoutCost(active),receipts)?.excess).toBe(1);
 const repaired={...active,investments:[{id:1,cost:500,date:"2026-11-02"}]};
 expect(coverage(buyoutCost(repaired),receipts)).toMatchObject({left:499,hit:null});
 expect(buyoutProfit([repaired],receipts).total).toBe(0);
 receipts.push({...third,amount:500});
 expect(coverage(buyoutCost(repaired),receipts)?.hit?.id).toBe(third.id);
 expect(buyoutProfit([repaired],receipts).total).toBe(1);
});
