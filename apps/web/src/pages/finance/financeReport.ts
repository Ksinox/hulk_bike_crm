import type { FinanceCategory, FinanceEntry, FinanceKind } from "@/lib/api/finance";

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

export function operations(entries: FinanceEntry[], categories: FinanceCategory[], salaries: Record<string, number>) {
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
  // Зарплаты приходят отдельным запросом. Одна строка на расчётный период.
  for (const [at, amount] of Object.entries(salaries)) {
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

export function budgetUse(rows: Operation[], categories: FinanceCategory[]) {
  return categories.filter(c => c.kind === "expense" && c.monthlyBudget != null && !c.archivedAt)
    .map(c => {
      const expenses = rows.filter(r => r.kind === "expense" && r.entry?.categoryId === c.id);
      const months = new Map<string,number>();
      for (const row of expenses) {
        const key = row.entry!.periodKey;
        months.set(key, (months.get(key) ?? 0) + row.amount);
      }
      if (!months.size) months.set("",0);
      const periods = Array.from(months, ([at,spent]) => ({ at, spent, left: c.monthlyBudget! - spent }));
      return { id:c.id, name:c.name, limit:c.monthlyBudget!, expenses, periods, left:Math.min(...periods.map(p => p.left)) };
    }).sort((a,b) => a.left - b.left);
}
