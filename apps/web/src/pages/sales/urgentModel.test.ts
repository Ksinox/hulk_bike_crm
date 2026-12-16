import {describe, expect, it} from "vitest";
import type {SaleDeal, SaleManager} from "@/lib/api/sales";
import {nextCommissionPct} from "./salesUtils";
import {urgentGroups, matchesDeal, costOf} from "./urgentModel";

const gear = {id:26, urgent:true, modelName:"Yamaha Gear", urgentCost:42000, price:68000,
  investments:[{name:"Ремень",amount:3200},{name:"Шины",amount:4800}],status:"draft"} as SaleDeal;

describe("Срочный выкуп",()=>{
  it("договор остаётся в наличии до подписания, цена продажи не является приходом",()=>{
    const result = urgentGroups([gear,{...gear,status:"contract",id:27,investments:[]}]);
    expect(result).toMatchObject({revenue:0,profit:0,purchase:84000,repairs:8000});
    expect(result.stock).toHaveLength(2);
  });
  it("разделяет вложения в остаток и себестоимость проданных, без отмен и обычных продаж",()=>{
    const result = urgentGroups([gear,{...gear,id:27,status:"signed"},{...gear,id:28,status:"cancelled"},
      {...gear,id:29,urgent:false,status:"signed"}]);
    expect(result).toMatchObject({purchase:42000,repairs:8000,revenue:68000,soldCost:50000,profit:18000});
    expect(result.sold).toHaveLength(1);
    expect(result.cancelled).toHaveLength(1);
  });
  it("правка расходов заменяет сумму, убыток не обнуляется",()=>{
    const changed = {...gear,status:"signed" as const,investments:[{name:"Ремонт",amount:30000}]};
    expect(costOf(changed)).toBe(72000);
    expect(urgentGroups([changed]).profit).toBe(-4000);
  });
  it("подбирает ставку по закрытым сделкам продавца в московском месяце",()=>{
    const manager = {id:9,commissionPct:5,motivation:{base:"revenue",mode:"month",tiers:[{from:1,pct:5},{from:2,pct:10}]}} as SaleManager;
    const sale = {...gear, status:"signed" as const, managerId:9,soldAt:"2026-12-31T21:00:00Z"};
    const now = new Date("2027-01-02T09:00:00Z");
    expect(nextCommissionPct(manager,[{...sale,status:"contract"},{...sale,managerId:10},
      {...sale,soldAt:"2026-12-31T20:59:59Z"}],now)).toBe(5);
    expect(nextCommissionPct(manager,[sale],now)).toBe(10);
    expect(nextCommissionPct(manager,[{...sale,urgent:false}],now)).toBe(10);
  });
  it("находит сделку по модели, номеру и продавцу",()=>{
    for(const text of ["gear","№0026","#26","Иван"]) expect(matchesDeal({...gear,managerName:"Иван"},text)).toBe(true);
    expect(matchesDeal(gear,"Honda")).toBe(false);
  });
});
