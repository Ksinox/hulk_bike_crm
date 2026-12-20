import { expect, it } from "vitest";
import { removedInvestments } from "./urgentInvestment.js";

const part = (amount: number, name = "Логистика") => ({ name, amount });
const saved = [part(500), part(800)];
it("допускает перестановку, добавление и увеличение", () => {
  expect(removedInvestments(saved, [part(900, "логистика "), part(510), part(40)])).toEqual([]);
});
it("не позволяет заменить или уменьшить строку за счёт увеличения другой", () => {
  expect(removedInvestments(saved, [part(1300), part(400)])).toEqual([part(500)]);
  expect(removedInvestments(saved, [part(500), part(800, "Фара")])).toEqual([part(800)]);
});
it("различает два одинаковых вложения", () => {
  expect(removedInvestments([part(500), part(500)], [part(1000)])).toEqual([part(500)]);
  expect(removedInvestments(saved, [])).toHaveLength(2);
});
