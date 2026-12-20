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

describe("Полная оплата нового срока", () => {
  it.each([
    { days: 4, overdue: 0, fine: 750, transfer: 2000 },
    { days: 5, overdue: 2500, fine: 5, transfer: 2505 },
  ])("не продлевает на $days дн., если часть денег уже распределена", ({ days, overdue, fine, transfer }) => {
    const extension = extensionCost(500, false, days, 0);
    const charges: Charge[] = [
      { type: "rent", amount: overdue, note: "Дни просрочки" },
      { type: "fine", amount: fine, note: "Штраф" },
      { type: "rent", amount: extension, note: "Новый срок" },
    ];
    expect(() => allocateFunds({ cash: 0, deposit: 0, transfer }, charges)).toThrow();
    const cash = overdue + fine + extension - transfer;
    const paid = allocateFunds({ cash, deposit: 0, transfer }, charges);
    expect(paid.filter(p => p.note === "Новый срок").reduce((sum, p) => sum + p.amount, 0)).toBe(extension);
  });
});
