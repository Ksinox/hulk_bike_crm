import { describe, expect, it } from "vitest";
import { buyoutReceipts, soldStats } from "./dealPeriods";
import { periodRange } from "./metrics";
import { revenuePayment } from "@/lib/useRevenue";
import type { ApiPayment } from "@/lib/api/payments";
import { planState } from "./status";

const now = new Date("2026-12-31T21:40:00Z");
describe("Сверка отчёта", () => {
  it.each(["today","month","year"] as const)("граница %s на Новый год по Москве", period => {
    expect(periodRange(period,now).from.toISOString()).toBe("2026-12-31T21:00:00.000Z");
  });
  it("7 календарных дней со включённым сегодня", () => {
    expect(periodRange("week",now).from.toISOString()).toBe("2026-12-25T21:00:00.000Z");
    expect(periodRange("billing",now).from.toISOString()).toBe("2026-12-14T21:00:00.000Z");
  });
  it("два частичных платежа, один из них с депозитом, повторный чек и границы", () => {
    const p = {id: 1, paidAt: now.toISOString(), amount: 1000, depositSpent: 650};
    expect(buyoutReceipts([p,p,{...p,id:2,amount:2000,depositSpent:0},
      {...p,id:3,paidAt:"2026-12-31T20:59Z"},{...p,id:4,paidAt:"2026-12-31T22:00Z"}],
      periodRange("month",now).from.getTime(),+now)).toEqual({total:3000,money:2350,deposit:650,count:2});
    expect(buyoutReceipts([{...p,depositSpent:undefined}],0,+now).money).toBeNull();
  });
  it("факт продажи берётся по дате продажи, убыток не обнуляется", () => {
    const deal = {urgent:true, createdAt:"2026-12-01", status:"signed" as const,
      signedAt:now.toISOString(),soldAt:null,price:20000,purchasePrice:24500};
    expect(soldStats([deal,{...deal,status:"contract"},{...deal,soldAt:"2026-12-12"}],
      +periodRange("today",now).from,+now)).toEqual({total:20000,count:1,profit:-4500});
    expect(soldStats([{...deal,purchasePrice:null}],0,+now).profit).toBeNull();
  });
  it("денежная выручка не включает повторное списание, залог и возврат",()=>{
    const p = { paid:true, paidAt:now.toISOString(),method:"cash",type:"rent" } as ApiPayment;
    const ok=(v:Partial<ApiPayment>)=>revenuePayment({...p,...v},0,+now+1);
    expect(ok({})).toBe(true);
    expect(ok({method:"deposit"})).toBe(false);
    expect(ok({type:"deposit"})).toBe(false);
    expect(ok({type:"refund"})).toBe(false);
    expect(ok({excludedFromRevenue:true})).toBe(false);
    expect(ok({method:"deposit", type:"deposit_forfeit"})).toBe(true);
  });
  it("только реальное достижение цели даёт галочку, убыток не даёт отрицательную полосу",()=>{
    expect(planState(99999,100000)).toMatchObject({done:false,pct:99});
    expect(planState(100000,100000).done).toBe(true);
    expect(planState(-10,100).pct).toBe(0);
    expect(planState(4999,10000).status).toBe("red");
  });
});