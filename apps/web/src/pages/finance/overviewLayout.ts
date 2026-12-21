import type { Operation } from "./financeReport";

export const views = {
  summary: "Обзор", classic: "Три карточки", compact: "В одну строку", rings: "Кольца",
  flow: "Потоки", trend: "Динамика", receipt: "Расчёт", scale: "Шкала",
};
export const blocks = {
  income:"Структура приходов", expense:"Структура расходов", budgets:"Бюджеты", journal:"Последние операции",
};
export type View = keyof typeof views;
export type Layout = {view:View} & Record<keyof typeof blocks, boolean>;
export const initialLayout: Layout = {view:"summary", income:true, expense:true, budgets:true, journal:true};

// Зарплата относится к расчётному периоду. Для неполного периода показываем
// её на первой видимой дате, как начальное начисление отчёта.
export function totalsByDate(rows: Operation[], from: string, to: string) {
  const ms = (date: string) => Date.parse(date + "T00:00:00Z");
  const start = ms(from);
  const span = Math.max(1, (ms(to) - start) / 86400000 + 1);
  const sums = new Map<number, {income:number; expense:number}>();
  for (const row of rows) {
    const index = Math.max(1, Math.min(span, 1 + (ms(row.at) - start) / 86400000));
    const day = sums.get(index) ?? {income:0, expense:0};
    day[row.kind] += row.amount;
    sums.set(index, day);
  }
  let income = 0, expense = 0;
  const list = [{x:0, income, expense}];
  for (const index of [...sums.keys()].sort((a,b)=>a-b)) {
    const day = sums.get(index)!;
    // Дни без операций сохраняют прежний итог, даже если до платежа прошла неделя.
    if ((index-1)/span > list[list.length-1].x) list.push({x:(index-1)/span, income, expense});
    income += day.income;
    expense += day.expense;
    list.push({x:index/span, income, expense});
  }
  if (!sums.has(span)) list.push({x:1,income,expense});
  return list;
}

// Не тянем линии в будущее, но учитываем все записи, попавшие в итог отчёта.
export function chartEnd(rows: Operation[], from: string, to: string, today: string) {
  const end = rows.reduce((date,row)=>row.at>date ? row.at : date, today);
  return end<from ? from : end>to ? to : end;
}
