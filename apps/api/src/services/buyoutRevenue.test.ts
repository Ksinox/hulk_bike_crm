import { describe, expect, it } from "vitest";
import { buyoutRevenue } from "./buyoutRevenue.js";

const at = new Date("2026-12-10T12:00:00Z");
const base = {
  id: 8, buyoutDealId: 6, amount: 3960, paidAt: at,
  depositSpent: 0, cash: 0, direct: false, method: "card",
};
const viaCase = { debtorId: 4, buyoutDealId: 6, amount: 3960, paidAt: at, debtorReceiptId: "case-A" };

describe("Поступления по выкупам", () => {
  it("включает старый первоначальный взнос и отдельные одинаковые переводы", () => {
    const { buyouts } = buyoutRevenue([
      { ...base, id: 1, method: "cash", amount: 35000 }, base, { ...base, id: 9, direct: true },
    ], []);
    expect(buyouts.map(p => [p.method, p.amount])).toEqual([
      ["cash", 35000], ["transfer", 3960], ["transfer", 3960],
    ]);
    expect(new Set(buyouts.map(p => p.buyoutReceiptId)).size).toBe(3);
    expect(buyouts.every(p => p.paidAt === at)).toBe(true);
  });

  it("учитывает части смешанной оплаты одной квитанцией, без повторного дохода от депозита", () => {
    const { buyouts } = buyoutRevenue([
      { ...base, method: "mixed", cash: 1000, depositSpent: 960 },
      { ...base, id: 9, method: "deposit", depositSpent: 3960 },
    ], [viaCase]);
    expect(buyouts.map(p => [p.method, p.amount])).toEqual([["cash", 1000], ["transfer", 2000]]);
    expect(new Set(buyouts.map(p => p.id)).size).toBe(2);
    expect(buyouts.map(p => p.buyoutReceiptId)).toEqual(["case-A", "case-A"]);
  });

  it("не дублирует взнос через должников, не теряет остальные дела общей квитанции", () => {
    const other = { ...viaCase, debtorId: 5, buyoutDealId: null };
    const { buyouts, standalone } = buyoutRevenue([base, { ...base, id: 9, direct: true }], [viaCase, other]);
    expect(buyouts.map(p => p.buyoutReceiptId)).toEqual(["case-A", "buyout-9"]);
    expect(standalone).toHaveLength(1);
    expect(standalone[0]).toMatchObject({ debtorId: 5, amount: 3960, debtorReceiptId: "case-A" });
  });

  it("не привязывает другую сделку к делу только по совпадению даты и суммы", () => {
    const { buyouts } = buyoutRevenue([{ ...base, buyoutDealId: 7 }], [viaCase]);
    expect(buyouts[0]?.buyoutReceiptId).toBe("buyout-8");
  });
});
