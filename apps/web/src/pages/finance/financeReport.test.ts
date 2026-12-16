import { describe, expect, it } from "vitest";
import type { FinanceCategory, FinanceEntry } from "@/lib/api/finance";
import { operations, budgetUse, total, breakdown } from "./financeReport";

const category:FinanceCategory = {
  id: 8, name:"Реклама", kind:"expense", fixed:false, systemKey:null, monthlyBudget:10000,
  sortOrder:1, archivedAt:null
};
function entry(id:number, source:FinanceEntry["source"], amount:number, kind:FinanceEntry["kind"]="income", at="2026-12-15"):FinanceEntry {
  return {id, source, kind, amount, at, name:"Операция "+id, categoryId:kind==="income"?null:8,
    periodKey:at, recurringId:null,note:null,createdAt:at};
}

describe("Финансы — журнал и сводка",()=>{
  it("сверяет суммы из макета, не добавляя зарплату в каждую категорию",()=>{
    const rows = operations([
      entry(1,"manual",7600),entry(2,"sale",60000),entry(3,"sale",62000),
      entry(4,"manual",16600,"expense"),entry(5,"recurring",59000,"expense"),
    ], [category],{"2026-12-15":150000});
    const income = rows.filter(r=>r.kind==="income"), expense = rows.filter(r=>r.kind==="expense");
    expect(total(income)).toBe(129600);
    expect(total(expense)).toBe(225600);
    expect(total(income)-total(expense)).toBe(-96000);
    expect(breakdown(income,"group")[0]).toEqual({name:"Продажи техники",amount:122000});
    expect(breakdown(expense,"group").map(e=>e.amount)).toEqual([150000,59000,16600]);
  });
  it("сохраняет ссылки на первичные документы и не дробит смешанный платёж",()=>{
    const rows = operations([
      {...entry(-1,"sale",60000),sale:{id:123,cash:40000,transfer:20000,urgent:false}},
      {...entry(-2,"debtor",3000),debtorId:119},
      {...entry(-3,"buyout",57836),buyoutDealId:15,cash:20000,transfer:37836},
    ],[],{"2026-12-15":0});
    expect(rows).toHaveLength(3);
    expect(total(rows)).toBe(120836);
    expect(rows.map(r=>r.entry?.sale?.id ?? r.entry?.debtorId ?? r.entry?.buyoutDealId)).toEqual([123,119,15]);
  });
  it("сравнивает с лимитом каждый месяц отдельно, в том числе при нулевом лимите",()=>{
    const rows = operations([entry(1,"manual",12000,"expense"),entry(2,"manual",3000,"expense","2027-01-15")],
      [category],{"2026-12-15":50000,"2027-01-15":60000});
    const [budget] = budgetUse(rows,[category]);
    expect(budget!.periods.map(p=>p.left)).toEqual([7000,-2000]);
    expect(total(budget!.expenses)).toBe(15000);
    expect(budgetUse(rows,[{...category,monthlyBudget:0}])[0]!.left).toBe(-12000);
    expect(budgetUse([], [category])[0]!.left).toBe(10000);
    expect(budgetUse(rows,[{...category,monthlyBudget:null}])).toHaveLength(0);
    expect(total(rows)).toBe(125000);
  });
});