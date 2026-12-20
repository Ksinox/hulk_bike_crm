import { expect, it } from "vitest";
import { extensionShortfall, limitPriorCharges } from "./extensionFunding";

it("не создаёт пять новых дней в долг вместо оплаты просрочки", () => {
  expect(extensionShortfall(2500, 3500, 5, 2505)).toBe(3495);
  expect(extensionShortfall(0, 3500, 2505, 2505)).toBe(0);
});
it("не создаёт продление при оплате только паркинга", () => {
  expect(extensionShortfall(1200, 0, 0, 0)).toBe(1200);
  expect(extensionShortfall(0, 0, 0, 0)).toBe(0);
});
it("оставляет старое начисление по договорённости и сохраняет средства на новый срок", () => {
  expect(extensionShortfall(1800, 0, 0, 1800)).toBe(0);
  expect(limitPriorCharges([{cap:1200}], 0)).toEqual([{cap:0}]);
  expect(limitPriorCharges([{cap:600},{cap:300},{cap:1200}], 700)).toEqual([{cap:600},{cap:100},{cap:0}]);
  expect(extensionShortfall(1800,600,700,2500)).toBe(0);
  expect(extensionShortfall(1800,600,700,2499)).toBe(1);
});

it.each([
  { period: 3500, charge: 22000, target: "damage" },
  { period: 2000, charge: 750, target: "overdue_fine" },
])("сохраняет всю стоимость продления при существующем начислении $target", ({period, charge, target}) => {
  const prior = [{target, cap: charge}];
  expect(limitPriorCharges(prior, 0)).toEqual([{target, cap: 0}]);
  expect(extensionShortfall(period, 0, 0, period)).toBe(0);
  expect(extensionShortfall(period, 0, charge, period)).toBe(charge);
  expect(extensionShortfall(period, 0, charge, period + charge)).toBe(0);
});
