import { listRecentBillingPeriods } from "@/lib/billingPeriod";
import type { FinancePayrollRow, FinanceCategory, FinanceEntry, FinanceKind } from "@/lib/api/finance";

export type Operation = {
  key: string;
  entry?: FinanceEntry;
  name: string;
  at: string;
  kind: FinanceKind;
  amount: number;
  category: string;
  group: string;
  description: string;
};

const sources = {
  sale: "Продажи техники",
  debtor: "Погашение долгов",
  buyout: "Взносы по выкупу",
  recurring: "По расписанию",
  manual: "Внесено вручную",
};

export type Wages = Record<string,{salary:number;bonus:number}>;
export function payrollFor(rows: Pick<FinancePayrollRow,"periodKey"|"salary"|"salesBonus"|"confirmed">[]) {
  const result: Wages = {};
  for(const row of rows) {
    const period=result[row.periodKey]??={salary:0,bonus:0};
    period.salary+=row.salary;
    // Ручные и старые начисления остаются в исходной статье ФОТ.
    if(row.confirmed) period.bonus+=row.salesBonus;
    else period.salary+=row.salesBonus;
  }
  return result;
}

export function operations(entries: FinanceEntry[], categories: FinanceCategory[], salaries: Wages) {
  const cats = new Map(categories.map(c => [c.id, c]));
  const rows: Operation[] = entries.map(e => {
    const category = e.categoryId == null ? null : cats.get(e.categoryId);
    const group = e.kind === "expense"
      ? e.source === "recurring" || category?.fixed ? "Постоянные" : "Разовые расходы"
      : sources[e.source];
    const { cash, transfer } = e.sale ?? e;
    const method = cash && transfer ? "Наличные и перевод" : cash ? "Наличными" : transfer ? "Переводом" : null;
    return {
      key: e.source + "-" + e.id, entry: e, name: e.name, at: e.at, amount: e.amount,
      kind: e.kind, category: category?.name ?? "Без категории", group,
      description: method || (e.source === "manual" ? category?.name : null) || sources[e.source],
    };
  });
  // Зарплаты приходят отдельным запросом. Сумму с продаж выносим в отдельную статью.
  for (const [at, {salary:amount,bonus}] of Object.entries(salaries)) {
    if (bonus) rows.push({
      key: "bonus-" + at, at, amount:bonus, kind:"expense", name:"Премии с продаж",
      group:"Премии с продаж", category:"Премии с продаж", description:"Подтверждено директором",
    });
    if (amount) rows.push({
      key: "salary-" + at, at, amount, kind: "expense", name: "Зарплаты за период",
      group: "Зарплаты", category: "Зарплаты (ФОТ)", description: "Начислено за период",
    });
  }
  return rows.sort((a,b) => b.at.localeCompare(a.at) || (b.entry?.id ?? Infinity) - (a.entry?.id ?? Infinity));
}

export function breakdown(rows: Operation[], field: "group" | "category" | "at") {
  const groups = new Map<string, number>();
  for (const row of rows) groups.set(row[field], (groups.get(row[field]) ?? 0) + row.amount);
  const items = Array.from(groups, ([name, amount]) => ({ name, amount }));
  return field === "at" ? items : items.sort((a, b) => b.amount - a.amount);
}

export const total = (list: Operation[]) => list.reduce((sum,r) => sum + r.amount, 0);

export function budgetUse(rows: Operation[], categories: FinanceCategory[], keys: string[] = []) {
  return categories.filter(c => c.kind === "expense" && c.monthlyBudget != null && !c.archivedAt)
    .map(c => {
      const expenses = rows.filter(r => r.kind === "expense" && r.entry?.categoryId === c.id);
      const months = new Map<string,number>(keys.map(k => [k,0]));
      for (const row of expenses) {
        const key = row.entry!.periodKey;
        months.set(key, (months.get(key) ?? 0) + row.amount);
      }
      if (!months.size) months.set("",0);
      const periods = Array.from(months, ([at,spent]) => ({ at, spent, left: c.monthlyBudget! - spent })).sort((a,b)=>b.at.localeCompare(a.at));
      return { id:c.id, name:c.name, limit:c.monthlyBudget!, expenses, periods, left:Math.min(...periods.map(p => p.left)) };
    }).sort((a,b) => a.left - b.left);
}


// В расчётном месяце бывает 28–31 день. ФОТ учитывается на старте периода.
export function previousRange(from:string, to:string, span?:number) {
  const end = new Date(from+"T12:00:00Z");
  end.setUTCDate(end.getUTCDate()-1);
  const iso=(d:Date)=>d.toISOString().slice(0,10);
  if (!span) return {from:iso(new Date(+end-(Date.parse(to)-Date.parse(from)))),to:iso(end)};
  const start=listRecentBillingPeriods(span,new Date(iso(end)+"T12:00:00")).at(-1)!.start;
  return {from:start.toLocaleDateString("sv-SE"),to:iso(end)};
}

export function categoryRows(kind: FinanceKind, cats: FinanceCategory[], rows: Operation[]) {
  const items = cats.filter(c=>c.kind===kind && !c.archivedAt);
  const byCategory = new Map<number,Operation[]>(items.map(c=>[c.id,[]]));
  const wages:Operation[]=[], bonuses:Operation[]=[], other:Operation[]=[];
  for(const row of rows) {
    if(row.kind!==kind) continue;
    if(!row.entry) (row.key.startsWith("bonus-")?bonuses:wages).push(row);
    else (byCategory.get(row.entry.categoryId ?? -1) ?? other).push(row);
  }
  const group=(id:number,name:string,list:Operation[],cat?:FinanceCategory)=>
    ({id,name,cat,list,amount:total(list)});
  const result=items.map(c=>group(c.id,c.name,byCategory.get(c.id)!,c));
  if(wages.length) result.push(group(-1,"Зарплаты",wages));
  if(bonuses.length) result.push(group(-3,"Премии с продаж",bonuses));
  if(other.length) result.push(group(-2,"Без категории",other));
  return result.sort((a,b)=>b.amount-a.amount);
}

export const bonusFor=(base:number,pct:number)=>Math.round(base*pct/100);
export function duplicateCategory(cats:FinanceCategory[],kind:FinanceKind,name:string,id?:number){
  const key=(v:string)=>v.trim().toLowerCase().replace(/\s+/g," ");
  return cats.some(c=>c.kind===kind && c.id!==id && key(c.name)===key(name));
}
