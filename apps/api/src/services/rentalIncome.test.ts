import { expect, it } from "vitest";
import { isCorrection, isSecurityCredit, rentalIncomeAmount } from "./rentalIncome.js";

const payment = { amount: 125, type: "refund", paid: true, method: "cash" };

it.each([
  "Возврат за неиспользованные дни аренды",
  "Коррекция периода · выдано клиенту",
  "Возврат разницы при замене скутера",
  "Возврат за уменьшение экипировки (5 дн × 25 ₽) — выдан клиенту",
])("уменьшает выручку на сумму денежного возврата %s", note => {
  expect(rentalIncomeAmount({ ...payment, note })).toBe(-125);
  expect(rentalIncomeAmount({ ...payment, note, method: "transfer" })).toBe(-125);
  expect(rentalIncomeAmount({ ...payment, note, method: "deposit" })).toBe(0);
  expect(rentalIncomeAmount({ ...payment, note, excludedFromRevenue: true })).toBe(0);
  expect(rentalIncomeAmount({ ...payment, note, paid: false })).toBe(0);
});
it.each([
  "Залог возвращён клиенту при сдаче",
  "Коррекция периода · на депозит",
  "Возврат за уменьшение экипировки (5 дн × 25 ₽) → депозит клиента",
  null,
])("исключает залог и внутреннее перемещение денег %s", note => {
  expect(rentalIncomeAmount({ ...payment, note })).toBe(0);
});
it("учитывает удержание залога один раз даже при наличии связанной записи погашения ущерба", () => {
  const deposit = { ...payment, method: "deposit", type: "deposit_forfeit" };
  const damage = { ...deposit, type: "damage", note: "Оплата по акту" };
  expect(isSecurityCredit(deposit)).toBe(true);
  expect(isSecurityCredit(damage)).toBe(true);
  expect(rentalIncomeAmount(deposit) + rentalIncomeAmount(damage)).toBe(125);
  expect(isCorrection({ ...deposit, type: "swap_fee",
    note: "Списано: ошибочный долг по замене (исправлено пересчётом v1.0.1)" })).toBe(true);
});
