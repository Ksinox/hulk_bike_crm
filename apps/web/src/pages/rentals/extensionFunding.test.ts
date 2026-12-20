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
