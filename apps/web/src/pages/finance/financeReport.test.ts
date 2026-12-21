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
      entry(1,"manual",7600),{...entry(2,"manual",60000),categoryId:3},{...entry(3,"manual",62000),categoryId:3},
      entry(4,"manual",16600,"expense"),entry(5,"recurring",59000,"expense"),
    ], [category,{...category,id:3,name:"Продажа техники",kind:"income",systemKey:"sale"}],{"2026-12-15":{salary:150000,bonus:0}});
    const income = rows.filter(r=>r.kind==="income"), expense = rows.filter(r=>r.kind==="expense");
    expect(total(income)).toBe(129600);
    expect(total(expense)).toBe(225600);
    expect(total(income)-total(expense)).toBe(-96000);
    expect(breakdown(income,"group")[0]).toEqual({name:"Продажа техники",amount:122000});
    expect(breakdown(expense,"group").map(e=>e.amount)).toEqual([150000,59000,16600]);
  });
  it("учитывает только ручной приход, даже если в кэше остались старые движения",()=>{
    const stale = ["sale","debtor","buyout","recurring"].map((source,i)=>
      ({...entry(-1-i,"manual",60000),source}) as FinanceEntry);
    const rows = operations([...stale,entry(1,"manual",60000)], [], {});
    expect(rows.map(r=>r.entry?.id)).toEqual([1]);
    expect(total(rows)).toBe(60000);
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
    const rows=operations([entry(1,"manual",80,"expense"),{...entry(2,"recurring",20,"expense"),categoryId:99},entry(3,"manual",500)], [category],{"2026-12-15":{salary:300,bonus:0}});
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

it("сводит каждую категорию прихода с журналом за выбранный период",()=>{
  const cats = Array.from({length:7},(_,i)=>({...category,id:i+1,name:"Статья "+i,kind:"income" as const}));
  const receipts = cats.map((c,i)=>({...entry(i+1,"manual",100*(i+1)),categoryId:c.id}));
  const all=operations([...receipts,{...entry(9,"manual",1250),categoryId:2},entry(10,"manual",80),
    entry(11,"recurring",1000,"expense")],cats,{"2026-12-15":{salary:4000,bonus:500}});
  const income=all.filter(r=>r.kind==="income");
  const parts=breakdown(income,"category");
  expect(parts).toHaveLength(8);
  expect(parts[0]).toEqual({name:"Статья 1",amount:1450});
  expect(parts.at(-1)).toEqual({name:"Без категории",amount:80});
  expect(parts.reduce((s,p)=>s+p.amount,0)).toEqual(4130);
  for(const item of parts) expect(total(income.filter(r=>r.category===item.name))).toBe(item.amount);
  expect(breakdown([],"category")).toEqual([]);
});
