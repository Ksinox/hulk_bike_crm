import {describe, it, expect} from "vitest";
import type {ApiActivityItem} from "@/lib/api/activity";
import {dealIdOf, dealPayment, matchDeals} from "./dealJournalModel";
const item: ApiActivityItem = {
 id: 1, entity:"buyout", entityId:22, action:"payment", meta:null, summary:"",
 userId:1, userName:"Тест", userRole:"admin", createdAt:"2026-12-19T10:00:00Z",
};
describe("Журналы сделок",()=>{
  it("отделяет одинаковые номера в разных разделах",()=>{
    expect(dealIdOf(item,"sales")).toBeUndefined();
    expect(dealIdOf(item,"buyout")).toBe(22);
    expect(dealIdOf({...item,entity:"scooter", links:{dealId:35}},"sales")).toBe(35);
  });
  it("разбирает смешанную продажу с депозитом",()=>{
    const result=dealPayment({...item,entity:"sale_deal",action:"signed",
      meta:{price:52000,cash:20000,transfer:27850,depositSpent:4150}});
    expect(result?.parts.map(p=>p.value)).toEqual([20000,27850,4150]);
    expect(result?.amount).toBe(52000);
  });
  it("учитывает три источника частичной оплаты выкупа",()=>{
    const result=dealPayment({...item,meta:{amount:5000,cashPart:1200,transferPart:1800,depositSpent:2000}});
    expect(result?.parts.map(p=>p.value)).toEqual([1200,1800,2000]);
  });
  it("находит прежний взнос, не смешивая его со стоимостью договора",()=>{
    const payment=dealPayment({...item,action:"signed",summary:"Выкуп · взнос 8 000 ₽ · 3 платежа",
      meta:{total:98000,depositSpent:1000},links:{initialPayment:{amount:8000,cash:4500,transfer:2500,depositSpent:1000}}});
    expect(payment?.amount).toBe(8000);
    expect(payment?.parts.map(p=>p.value)).toEqual([4500,2500,1000]);
  });
  it("не придумывает способ оплаты при расхождении старых данных",()=>{
    expect(dealPayment({...item,action:"signed",meta:{downPayment:8000},
      links:{initialPayment:{amount:7000,cash:7000,transfer:0,depositSpent:0}}})).toMatchObject({unknown:true,parts:[]});
    expect(dealPayment({...item,meta:{amount:100,cashPart:90,transferPart:20}})?.unknown).toBe(true);
  });
  it("не считает согласование, создание, отказ или закрытие без оплаты поступлением",()=>{
    for(const action of ["created","approval_approved","cancelled","sale_rolled_back"])
      expect(dealPayment({...item,action,meta:{price:1000,amount:900}})).toBeUndefined();
    expect(dealPayment({...item,action:"closed",meta:{amount:0}})).toBeUndefined();
  });
  it("показывает полное списание с депозита",()=>{
    expect(dealPayment({...item,meta:{amount:600,method:"deposit"}})?.parts).toEqual([
      {kind:"deposit",label:"С депозита",value:600}]);
  });
  it("ищет по VIN, номеру и клиенту, включая удалённую сделку по номеру",()=>{
    const deals=[{id:35,modelName:"Yamaha Jog",scooterName:null,vin:"QA-8378",clientId:42,clientName:"Семён"}];
    for(const q of ["qa-8378","jog","№0035","Семен","продажа 35"])
      expect(matchDeals("sales",q,deals,new Set()).map(d=>d.id)).toEqual([35]);
    expect(matchDeals("sales","9944",deals,new Set([42])).map(d=>d.id)).toEqual([35]);
    expect(matchDeals("sales","№0099",[],new Set())[0].id).toBe(99);
  });
});