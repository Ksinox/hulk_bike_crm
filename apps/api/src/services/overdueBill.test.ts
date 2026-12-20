import { describe,it,expect } from "vitest";
import {overdueBill} from "./overdueBill.js";
const day = (d:number)=>new Date(Date.UTC(2026,11,d,9));
const date=(d:number)=>day(d).toISOString().slice(0,10);
const rent=(end:number,rate=500)=>({endPlannedAt:day(end),rate,rateUnit:"day",status:"active",equipmentJson:[]});
const event=(id:number,kind:string,amount:number,d:number,fineBasis={},appliedToEndPlanned=false)=>({
  id,kind:"overdue_fine_"+kind,amount,createdAt:day(d),fineBasis,appliedToEndPlanned,
});
const carry=event(2,"carry",750,17,{end:date(12),days:3,perDay:250},true);
describe("Расчёт просрочки",()=>{
  it("девять дней, затем оплачено семь с платным шлемом",()=>{
    const r={...rent(10),equipmentJson:[{price:50},{price:600,free:true}]};
    expect(overdueBill(r,[],date(19)).total).toBe(7425);
    const events=[event(1,"carry",1925,19,{end:date(10),days:7,perDay:275})];
    expect(overdueBill({...r,endPlannedAt:day(17)},events,date(19))).toMatchObject({
      days:2,daysCharge:1100,current:550,carried:1925,total:3575
    });
  });
  it("прощение до или после переноса даёт один остаток",()=>{
    for(const id of [1,3]){
      const events=[event(4,"payment",500,17),carry,event(id,"forgive",250,17)];
      expect(overdueBill(rent(18),events,date(19))).toMatchObject({total:750,carried:0});
    }
  });
  it("старый частичный перенос уже мог быть уменьшен",()=>{
    expect(overdueBill(rent(25),[event(1,"forgive",2675,25),event(2,"carry",1325,25,
      {end:date(9),days:7,perDay:250})],date(26)).total).toBe(750);
    expect(overdueBill(rent(25),[event(1,"payment",250,17),{...carry,amount:500}],date(19)).fine).toBe(500);
  });
  it("сумма оплаты не вычитается второй раз, пока есть просрочка",()=>{
    expect(overdueBill(rent(15),[event(1,"payment",500,17),carry],date(17))).toMatchObject({carried:250,current:500});
  });
  it("откат переноса восстанавливает старую дату и расчёт",()=>{
    const pay=event(1,"payment",250,17);
    expect(overdueBill(rent(12),[pay],date(17)).fine).toBe(overdueBill(rent(15),[pay,carry],date(17)).fine);
  });
  it("старые платежи не покрывают новую просрочку",()=>{
    expect(overdueBill(rent(18),[event(1,"payment",1000,10),carry],date(19)).fine).toBe(1000);
  });
  it("прощение дней не прощает прошлые штрафы, полное списание закрывает перенос",()=>{
    expect(overdueBill(rent(18),[carry,event(3,"forgive",750,18,{},true)],date(18)).fine).toBe(750);
    expect(overdueBill(rent(18),[carry,event(3,"forgive",750,18,{clear:true},true)],date(19)).fine).toBe(250);
  });
  it("не начисляет повторно по закрытой аренде",()=>{
    expect(overdueBill({...rent(12),status:"completed"},[carry],date(19)).total).toBe(0);
  });
  it("расчёт по дате поступления и границе суток в Москве",()=>{
    const r={...rent(12,3000),rateUnit:"week",endPlannedAt:new Date("2026-12-12T21:05:00Z")};
    expect(overdueBill(r,[],date(13)).total).toBe(0);
    expect(overdueBill(r,[],date(14))).toMatchObject({daily:429,perDay:215,total:644});
  });
});

it("часть суток уменьшает долг и доплата закрывает день один раз",()=>{
  const first = {...event(1,"payment",600,19,{dayDelta:600}),kind:"overdue_days_payment"};
  expect(overdueBill(rent(18,700),[first],date(19))).toMatchObject({daysCharge:100,current:350,total:450});
  const rest = {...first,id:2,amount:100,fineBasis:{dayDelta:-600}};
  const fine = event(3,"carry",350,19,{end:date(18),days:1,perDay:350});
  expect(overdueBill(rent(19,700),[first,rest,fine],date(20))).toMatchObject({daysCharge:700,carried:350,total:1400});
});

it.each([[600,"day",1200,600],[4200,"week",1200,600],[450,"day",900,450]] as const)(
  "19 и 20 декабря после тарифа %i за %s", (rate,rateUnit,daysCharge,fine)=>{
    const r={...rent(18,rate),rateUnit};
    expect(overdueBill(r,[],date(20))).toMatchObject({days:2,daysCharge,fine,total:daysCharge+fine});
    expect(overdueBill(r,[event(1,"forgive",fine,20)],date(20))).toMatchObject({daysCharge,fine:0});
  });

it("платёж датой 15-го продлевает срок до 18-го без штрафа за 16–18-е",()=>{
  expect(overdueBill(rent(15,600),[],date(15)).total).toBe(0);
  const extended=rent(18,600);
  for(const d of [16,17,18])expect(overdueBill(extended,[],date(d)).total).toBe(0);
  expect(overdueBill(extended,[],date(19))).toMatchObject({days:1,fine:300,total:900});
  expect(overdueBill(extended,[],date(20))).toMatchObject({days:2,carried:0,fine:600,total:1800});
});

it.each([3, 5, 7])("оплата на день позже срока, затем продление на %i дн. с отложенным вводом", days => {
  const paidOn = 16;
  const before = overdueBill(rent(15, 600), [], date(paidOn));
  expect(before).toMatchObject({daysCharge: 600, fine: 300});
  const after = rent(paidOn + days, 600);
  const onDate = (recorded: number, asOf: number) => overdueBill(after, [
    event(1, "carry", before.fine, recorded, {end: before.end, days: 1, perDay: 300}, true),
    event(2, "payment", before.fine, recorded, {asOf: date(paidOn)}),
  ], date(asOf));
  for (let d = 20; d <= 25; d++) {
    const lateEntry = onDate(20, d);
    expect(lateEntry).toEqual(onDate(paidOn, d));
    const unpaid = Math.max(0, d - paidOn - days);
    expect(lateEntry).toMatchObject({daysCharge: unpaid * 600, current: unpaid * 300, carried: 0});
  }
});

import { backdateAudit } from "./overdueBill.js";
it("отделяет снижение штрафа задним числом от принятого штрафа",()=>{
  const at=(end:number)=>overdueBill({status:"active",rate:600,rateUnit:"day",equipmentJson:[],
    endPlannedAt:new Date("2026-12-"+end+"T10:06:00Z")},[],"2026-12-19");
  const check=(paid:number)=>backdateAudit("2026-12-19","2026-12-15",at(15),at(18),1800,paid);
  expect(check(0)).toMatchObject({before:{rent:2400,fine:1200},after:{rent:600,fine:300},
    recalculatedFine:900,rentPaid:1800,finePaid:0});
  expect(check(300)?.recalculatedFine).toBe(600);
  expect(backdateAudit("2026-12-19","2026-12-19",at(15),at(18),1800,900)).toBeUndefined();
});
