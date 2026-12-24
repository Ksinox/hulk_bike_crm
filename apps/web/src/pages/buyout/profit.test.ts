import {expect,it} from "vitest";
import {buyoutProfit} from "./portfolio";
const deal={id:1,status:"closed" as const,purchasePrice:10000};
const down={id:1,dealId:1,paidAt:"2026-10-01T10:00:00Z",amount:8000};
const second={...down,id:2,paidAt:"2026-10-31T21:00:00Z",amount:3500};
const third={...down,id:3,paidAt:"2026-12-01T00:00:00Z",amount:3500};
it("делит граничный платёж и относит превышение к месяцу поступления, без дублей",()=>{
 const r=buyoutProfit([deal],[third,second,down,second]);
 expect(r.total).toBe(5000);
 expect(r.months.map(m=>[m.month,m.amount])).toEqual([["2026-12",3500],["2026-11",1500]]);
});
it("до закрытия и до окупаемости прибыль не признаётся",()=>{
 for(const status of ["active","defaulted","cancelled","contract","draft"] as const)
   expect(buyoutProfit([{...deal,status}],[down,second]).total).toBe(0);
 expect(buyoutProfit([deal],[down,{...second,amount:2000}]).total).toBe(0);
});
it("не смешивает сделки и не считает неизвестную себестоимость нулём",()=>{
 const r=buyoutProfit([deal,{...deal,id:2,purchasePrice:null},{...deal,id:3}],
   [down,{...second,dealId:2},{...third,dealId:3}]);
 expect(r).toMatchObject({total:0,missing:1,known:2});
});
