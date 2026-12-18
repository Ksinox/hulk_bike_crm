import { describe, expect, it } from "vitest";
import { allocateFunds, extensionCost, type Charge } from "./rentalDeposit.js";

const rent: Charge = { type: "rent", amount: 3500, note: "за неделю" };
describe("Депозит при оплате аренды", () => {
  it("полностью оплачивает аренду без движения в кассе", () => {
    expect(allocateFunds({ deposit: 3500, cash: 0, transfer: 0 }, [rent])).toEqual([{ ...rent, method: "deposit" }]);
  });
  it("распределяет депозит между целым днём просрочки, штрафом и продлением", () => {
    const rows = allocateFunds({ deposit: 900, cash: 850, transfer: 2500 },
      [{ ...rent, amount: 500 }, { ...rent, type: "fine", amount: 250 }, rent]);
    expect(rows.map(p => [p.method, p.amount])).toEqual([
      ["deposit",500], ["deposit",250], ["deposit",150], ["cash",850], ["transfer",2500],
    ]);
  });
  it.each([3499,3501])("отклоняет несовпадающий расчёт %i", deposit => {
    expect(() => allocateFunds({ deposit, cash: 0, transfer: 0 }, [rent])).toThrow();
  });
  it("экипировка оплачивается за каждый день при обоих тарифах", () => {
    expect(extensionCost(3500, true, 14, 50)).toBe(7700);
    expect(extensionCost(500, false, 14, 50)).toBe(7700);
  });
});
