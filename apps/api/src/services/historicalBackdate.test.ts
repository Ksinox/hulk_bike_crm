import {describe, expect, it} from "vitest";
import {historicalBackdate, type HistoricalPayment} from "./historicalBackdate.js";

const endPlannedAt = "2026-12-15T10:06:00.000Z";
const newEndPlannedAt = "2026-12-18T10:06:00.000Z";
const snapshot = {kind:"extend", endPlannedAt, rate:600, rateUnit:"day", equipmentJson:[]};
const action = {
  newRate:600, newRateUnit:"day", extraDays:3, newEndPlannedAt,
  diff:{endPlannedAt:{to:newEndPlannedAt}},
};
const payment:HistoricalPayment = {
  paymentId:1, enteredOn:"2026-12-19", paidOn:"2026-12-15", rentPaid:1800, finePaid:0,
  snapshot, ledger:[],
};
const entry = (id:number, kind:string, amount:number, appliedToEndPlanned=false) => ({
  id, kind, amount, appliedToEndPlanned, fineBasis:null, createdAt:"2026-12-19T10:06:00.000Z",
});

describe("Обогащение старого платежа в журнале",()=>{
  it("восстанавливает перенос срока по снимку, не выдаёт уменьшение штрафа за деньги",()=>{
    expect(historicalBackdate({...payment,ledger:[
      {...entry(1,"overdue_fine_carry",1000,true),fineBasis:{end:"2026-10-06",days:5,perDay:200}},
      entry(2,"overdue_fine_payment",1000),
    ]},action)).toEqual({
      paymentId:1,enteredOn:"2026-12-19",paidOn:"2026-12-15",reconstructed:true,
      before:{end:"2026-12-15",days:4,daily:600,perDay:300,rent:2400,fine:1200},
      after:{end:"2026-12-18",days:1,daily:600,perDay:300,rent:600,fine:300},
      recalculatedFine:900, addedFine:0, finePaid:0, rentPaid:1800,
    });
  });
  it("учитывает прежнее прощение и частичную оплату штрафа",()=>{
    const ledger = [
      entry(1,"overdue_fine_carry",700,true),
      entry(2,"overdue_fine_payment",150),
      entry(3,"overdue_fine_forgive",300),
    ];
    expect(historicalBackdate({...payment,ledger},action)).toMatchObject({
      before:{fine:1450},after:{fine:550},recalculatedFine:900,
    });
  });
  it("различает старую недельную ставку, платную экипировку и новый тариф",()=>{
    expect(historicalBackdate({...payment,snapshot:{
      ...snapshot,rate:3500,rateUnit:"week",equipmentJson:[{price:50},{price:200,free:true}],
    }},{...action,newRate:500})).toMatchObject({
      before:{daily:550,rent:2200,fine:1100},after:{daily:600,rent:600,fine:300},recalculatedFine:800,
    });
  });
  it("не считает перенос штрафа оплатой или списанием",()=>{
    const ledger = [
      entry(1,"overdue_days_payment",1800,true),
      {...entry(2,"overdue_fine_carry",900,true),fineBasis:{end:"2026-12-15",days:3,perDay:300}},
    ];
    expect(historicalBackdate({...payment,ledger,paidOn:"2026-12-18",
      snapshot:{payKind:"overdue_days",endPlannedAt,debtEntryId:1,carryEntryId:2},
    },{endPlannedShift:3})).toMatchObject({
      before:{rent:2400,fine:1200},after:{rent:600,fine:1200},recalculatedFine:0,finePaid:0,
    });
  });
  it("не сочиняет остаток без тарифа, подтверждённого срока или точной суммы",()=>{
    for (const partial of [
      {...payment,snapshot:null}, {...payment,rentPaid:1799}, {...payment,paidOn:"2026-12-17"},
      {...payment,snapshot:{...snapshot,equipmentJson:undefined}},
    ]) expect(historicalBackdate(partial,action)).not.toHaveProperty("before");
    expect(historicalBackdate(payment,{...action,extraDays:4})).not.toHaveProperty("after");
    expect(historicalBackdate({...payment,paidOn:"2026-12-19"},action)).toBeUndefined();
  });
  it("для отдельной оплаты штрафа без старого срока возвращает только факты",()=>{
    expect(historicalBackdate({...payment,rentPaid:0,finePaid:500,snapshot:{payKind:"overdue_fine"}},{}))
      .toEqual({paymentId:1,paidOn:"2026-12-15",enteredOn:"2026-12-19",rentPaid:0,finePaid:500,reconstructed:true});
  });
});
