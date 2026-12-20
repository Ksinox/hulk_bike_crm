import { describe, expect, it } from "vitest";
import { earlyReturnQuote } from "./earlyReturn.js";

const r = { days: 21, sum: 10500, endPlannedAt: new Date("2026-12-17T22:00:00Z") };
const pay = (amount: number) => ({ amount, paid: true });

describe("досрочная сдача", () => {
  it("считает 5 суток по Москве, несмотря на паузу в прокате", () => {
    expect(earlyReturnQuote(r, "2026-12-13", [pay(3500), pay(3500), pay(3500)]))
      .toEqual({ planned: "2026-12-18", days: 5, paid: 10500, credit: 2500 });
  });
  it("не возвращает неоплаченное и не превышает сумму проката", () => {
    expect(earlyReturnQuote(r, "2026-12-13", [pay(7000), { amount: 3500, paid: false }]).credit).toBe(0);
    expect(earlyReturnQuote(r, "2026-12-13", [pay(8500)]).credit).toBe(500);
    expect(earlyReturnQuote(r, "2026-11-23", [pay(12000)]).credit).toBe(10500);
  });
  it("учитывает смену ставки продления и округляет один раз за период", () => {
    const payments = [pay(7000), { ...pay(3600), rollbackSnapshot: { kind: "extend", days: 14, sum: 7000 } }];
    expect(earlyReturnQuote({ ...r, sum: 10600 }, "2026-12-13", payments).credit).toBe(2571);
    expect(earlyReturnQuote({ ...r, sum: 10600 }, "2026-12-10", payments).credit).toBe(4100);
  });
  it("сверяет первоначальный платёж и возвраты после изменения периода", () => {
    const shorter = { ...r, days: 16, sum: 8000, endPlannedAt: new Date("2026-12-13T10:00:00Z") };
    const refunds = [
      { ...pay(1000), type: "refund", note: "Коррекция периода · выдано клиенту" },
      { ...pay(1500), type: "refund", note: "Коррекция периода · на депозит" },
      { ...pay(2000), type: "refund", note: "Залог возвращён клиенту при сдаче" },
      { ...pay(1000), type: "refund", note: "Коррекция периода", paid: false },
    ];
    expect(earlyReturnQuote(shorter, "2026-12-13", [pay(10500), ...refunds]))
      .toMatchObject({ paid: 8000, credit: 0 });
    expect(earlyReturnQuote(shorter, "2026-12-11", [pay(10500), ...refunds]))
      .toMatchObject({ paid: 8000, credit: 1000 });
    expect(earlyReturnQuote(shorter, "2026-12-11", [pay(9900), ...refunds]))
      .toMatchObject({ paid: 7400, credit: 400 });
  });
  it("в срок и позже остатка нет", () => {
    for (const date of ["2026-12-18", "2026-12-19"])
      expect(earlyReturnQuote(r, date, [pay(10500)]).credit).toBe(0);
  });
});
