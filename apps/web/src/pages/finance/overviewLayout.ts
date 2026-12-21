export const views = { summary: "А · Обзор", classic: "Б · Три карточки" };
export const blocks = {
  income:"Структура приходов", expense:"Структура расходов", budgets:"Бюджеты", journal:"Последние операции",
};
export type View = keyof typeof views;
export type Layout = {view:View} & Record<keyof typeof blocks, boolean>;
export function defaultLayout(role?: string): Layout {
  return {view:role==="admin" ? "classic" : "summary", income:true, expense:true, budgets:true, journal:true};
}
