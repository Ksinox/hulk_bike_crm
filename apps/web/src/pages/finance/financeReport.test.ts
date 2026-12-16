import { describe, expect, it } from "vitest";
import type { FinanceCategory, FinanceEntry } from "@/lib/api/finance";
import { payrollFor, operations, budgetUse, total, breakdown, categoryRows, previousRange, bonusFor, duplicateCategory } from "./financeReport";

const category:FinanceCategory = {
  id: 8, name:"Реклама", kind:"expense", fixed:false, systemKey:null, monthlyBudget:10000,
  sortOrder:1, archivedAt:null
};
function entry(id:number, source:FinanceEntry["source"], amount:number, kind:FinanceEntry["kind"]="income", at="2026-12-15"):FinanceEntry {
  return {id, source, kind, amount, at, name:"Операция "+id, categoryId:kind==="income"?null:8,
    periodKey:at, recurringId:null,note:null,createdAt:at};
}

describe("Финансы — журнал и сводка",()=>{
  it("отделяет подтверждённые премии от оклада, сохраняет старые начисления и не удваивает ФОТ",()=>{
    const periodKey="2026-12-15";
    const pay=payrollFor([
      {periodKey,salary:80000,salesBonus:7040,confirmed:true},
      {periodKey,salary:70000,salesBonus:500,confirmed:false},
      {periodKey:"2027-01-15",salary:80000,salesBonus:0,confirmed:false},
    ]);
    const rows=operations([],[],pay);
    expect(total(rows)).toBe(237540);
    expect(categoryRows("expense",[],rows).map(r=>[r.name,r.amount])).toEqual([["Зарплаты",230500],["Премии с продаж",7040]]);
    expect(rows.filter(r=>r.at===periodKey)).toHaveLength(2);
  });
  it("сверяет суммы из макета, не добавляя зарплату в каждую категорию",()=>{
    const rows = operations([
      entry(1,"manual",7600),entry(2,"sale",60000),entry(3,"sale",62000),
      entry(4,"manual",16600,"expense"),entry(5,"recurring",59000,"expense"),
    ], [category],{"2026-12-15":{salary:150000,bonus:0}});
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
    ],[],{"2026-12-15":{salary:0,bonus:0}});
    expect(rows).toHaveLength(3);
    expect(total(rows)).toBe(120836);
    expect(rows.map(r=>r.entry?.sale?.id ?? r.entry?.debtorId ?? r.entry?.buyoutDealId)).toEqual([123,119,15]);
  });
  it("сравнивает с лимитом каждый месяц отдельно, в том числе при нулевом лимите",()=>{
    const rows = operations([entry(1,"manual",12000,"expense"),entry(2,"manual",3000,"expense","2027-01-15")],
      [category],{"2026-12-15":{salary:50000,bonus:0},"2027-01-15":{salary:60000,bonus:0}});
    const [budget] = budgetUse(rows,[category]);
    expect(budget!.periods.map(p=>p.left)).toEqual([7000,-2000]);
    expect(total(budget!.expenses)).toBe(15000);
    expect(budgetUse(rows,[{...category,monthlyBudget:0}])[0]!.left).toBe(-12000);
    expect(budgetUse([], [category])[0]!.left).toBe(10000);
    expect(budgetUse(rows,[{...category,monthlyBudget:null}])).toHaveLength(0);
    expect(total(rows)).toBe(125000);
  });
});

describe("Вложенные разделы",()=>{
  it("сопоставляет полные расчётные месяцы даже после февраля",()=>{
    expect(previousRange("2026-03-15","2026-04-14",1)).toEqual({from:"2026-02-15",to:"2026-03-14"});
    expect(previousRange("2026-12-15","2027-01-14",1)).toEqual({from:"2026-11-15",to:"2026-12-14"});
    expect(previousRange("2026-10-15","2027-01-14",3)).toEqual({from:"2026-07-15",to:"2026-10-14"});
    expect(previousRange("2026-12-14","2026-12-16")).toEqual({from:"2026-12-11",to:"2026-12-13"});
  });
  it("в списке сходятся зарплаты, архивные категории и повторения",()=>{
    const rows=operations([entry(1,"manual",80,"expense"),{...entry(2,"recurring",20,"expense"),categoryId:99},entry(3,"sale",500)], [category],{"2026-12-15":{salary:300,bonus:0}});
    const result=categoryRows("expense",[category],rows);
    expect(result.map(r=>[r.name,r.amount])).toEqual([["Зарплаты",300],["Реклама",80],["Без категории",20]]);
    expect(result.flatMap(r=>r.list)).toHaveLength(3);
    expect(categoryRows("income",[category],rows)[0]!.amount).toBe(500);
  });
  it("не теряет месяцы без операций в общем бюджете",()=>{
    const rows=operations([entry(1,"manual",13000,"expense")],[category],{});
    expect(budgetUse(rows,[category],["2027-01-15","2026-12-15"])[0]!.periods.map(p=>p.left)).toEqual([10000,-3000]);
  });
  it("округляет до целого рубля и проверяет названия внутри направления",()=>{
    expect(bonusFor(10050,5)).toBe(503);
    expect(bonusFor(0,10)).toBe(0);
    expect(duplicateCategory([category],"expense","  РеКЛАМА ")).toBe(true);
    expect(duplicateCategory([category],"expense","Реклама",8)).toBe(false);
    expect(duplicateCategory([category],"income","Реклама")).toBe(false);
  });
});
