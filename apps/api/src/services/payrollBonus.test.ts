import { describe, expect, it } from "vitest";
import { bonusLines, bonusReview, conflictIn, sumBonus } from "./payrollBonus.js";

const sale: Parameters<typeof bonusLines>[0][number] = {
  urgent:false, status:"signed", soldAt:new Date("2026-12-14T21:00:00Z"), id:16, managerId:4,
  price:60000, purchasePrice:45000, managerCommission:3000, managerCommissionPct:20,
  scooterName:"Honda Dio", modelName:null, motivationSnapshot:null,
};
const from="2026-12-15", to="2027-01-14";
const lines=bonusLines([sale],from,to,4);
const approved={managerId:4,managerName:"Продавец",by:1,at:"2026-12-16",deals:lines};
const row={id:1,personName:"Продавец",periodKey:from,saleManagerId:4,updatedAt:new Date(),salary:80000,salesBonus:3000,bonusApproval:approved};

describe("Премии по продажам",()=>{
  it("выбирает только подписанные продажи своего продавца между границами периода по Москве",()=>{
    const result=bonusLines([sale,{...sale,id:19,soldAt:new Date("2027-01-14T20:59:59Z")},
      {...sale,id:20,soldAt:new Date("2027-01-14T21:00:00Z")},{...sale,id:21,soldAt:new Date("2026-12-14T20:59:59Z")},
      {...sale,id:22,managerId:null},{...sale,id:23,managerId:3},{...sale,id:24,status:"draft"},
      {...sale,id:25,status:"cancelled"},{...sale,id:26,soldAt:null}],from,to,4);
    expect(result.map(r=>r.id)).toEqual([16,19]);
  });
  it("использует зафиксированную базу и ставку каждой сделки без повторного расчёта ступеней",()=>{
    const result=bonusLines([sale,{...sale,id:19,price:62000,managerCommission:3100,managerCommissionPct:5,
      motivationSnapshot:{base:"revenue",mode:"month",tiers:[{from:1,pct:5}]}}],from,to,4);
    expect(result.map(d=>d.basis)).toEqual([15000,62000]);
    expect(sumBonus(result)).toBe(6100);
  });
  it("показывает прибыль срочного выкупа и требует перепроверки прежнего начисления",()=>{
    const regular = {...sale, price:68000, purchasePrice:50000, managerCommissionPct:5, managerCommission:3400,
      motivationSnapshot:{base:"revenue" as const,mode:"month" as const,tiers:[{from:1,pct:5}]}};
    const prior = bonusLines([regular],from,to,4);
    const current = bonusLines([{...regular, urgent:true, managerCommission:900}],from,to,4);
    expect(prior[0]).toMatchObject({base:"revenue",basis:68000,amount:3400});
    expect(current[0]).toMatchObject({base:"profit",basis:18000,amount:900,pct:5});
    expect(bonusReview({...row,bonusApproval:{...approved,deals:prior}},current).changed).toBe(true);
  });
  it("проверяет изменения даже без изменения суммы и при полной отмене",()=>{
    const review=bonusReview(row,lines);
    expect(review.changed).toBe(false);
    for(const deals of [[],[{...lines[0]!,id:31}],[{...lines[0]!,price:65000}]]) {
      const updated=bonusReview(row,deals);
      expect(updated.changed).toBe(true);
      expect(updated.version).not.toBe(review.version);
    }
    expect(bonusReview({...row,salary:70000},lines).version).not.toBe(review.version);
  });
  it("выявляет повторное начисление даже после переноса продажи между продавцами",()=>{
    expect(conflictIn(lines,[approved])).toBe(16);
    expect(conflictIn(lines,[])).toBeUndefined();
  });
});
