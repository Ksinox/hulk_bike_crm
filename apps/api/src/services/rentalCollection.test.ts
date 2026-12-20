import { describe, expect, it } from "vitest";
import { parkingPlan, splitParkingFunds } from "./rentalCollection.js";
import { allocateFunds } from "./rentalDeposit.js";

describe("Один платёж за паркинг, долг и продление", () => {
  const total = { deposit: 300, cash: 700, transfer: 2200 };
  const part = { amount: 800, expectedDue: 1000, deposit: 200, cash: 500 };

  it("оставляет каждый рубль ровно в одном источнике и назначении", () => {
    const { parking, rental, parkingOnly } = splitParkingFunds(total, part);
    expect(parkingOnly).toBe(false);
    expect(parking.map(row => [row.method, row.amount])).toEqual([
      ["deposit", 200], ["cash", 500], ["transfer", 100],
    ]);
    const paid = allocateFunds(rental, [
      { type: "rent", note: "Просрочка", amount: 400 },
      { type: "fine", note: "Штраф", amount: 200 },
      { type: "rent", note: "Продление", amount: 1800 },
    ]);
    for (const method of ["cash", "transfer", "deposit"] as const) {
      expect([...parking, ...paid].reduce((sum, item) =>
        sum + (item.method === method ? item.amount : 0), 0)).toBe(total[method]);
    }
    expect(paid.at(-1)).toMatchObject({method: "transfer", note: "Продление", amount: 1800});
  });

  it("отклоняет недостаточную сумму на продление после паркинга", () => {
    const { rental } = splitParkingFunds(total, part);
    expect(() => allocateFunds(rental, [{ type: "rent", note: "Продление", amount: 2401 }])).toThrow();
  });

  it.each([200, 300, 1000])("принимает только паркинг на %i ₽", amount => {
    const funds = splitParkingFunds({deposit: 0, cash: amount, transfer: 0}, {
      amount, expectedDue: 1000, cash: amount, deposit: 0,
    });
    expect(funds.parkingOnly).toBe(true);
    expect(funds.parking).toHaveLength(1);
    expect(funds.parking[0]).toMatchObject({method: "cash", type: "parking", amount});
    expect(allocateFunds(funds.rental, [])).toEqual([]);
  });

  it("без паркинга не использует деньги за другие назначения", () => {
    expect(splitParkingFunds(total)).toEqual({rental: total, parking: [], parkingOnly: false});
  });

  it.each([
    {amount: 1001}, {deposit: 301}, {cash: 701, deposit: 0}, {amount: 450},
    {amount: 2201, expectedDue: 3000, deposit: 0, cash: 0},
  ])("не допускает отрицательного остатка и превышения по источнику %o", patch => {
    expect(() => splitParkingFunds(total, {...part, ...patch})).toThrow();
  });

  const sessions = [
    {id: 11, amount: 300, paidAmount: 300},
    {id: 15, amount: 600, paidAmount: 200},
    {id: 16, amount: 600, paidAmount: 0},
  ];
  it("учитывает предыдущие частичные оплаты и пропускает закрытые сессии", () => {
    expect(parkingPlan(sessions, 650, 1000)).toEqual([
      {session: sessions[1], take: 400}, {session: sessions[2], take: 250},
    ]);
  });
  it("не проводит повторный запрос после изменения долга", () => {
    const updated = sessions.map(s => s.id === 15 ? {...s, paidAmount: 400} : s);
    expect(() => parkingPlan(updated, 200, 1000)).toThrow();
    expect(() => parkingPlan(updated, 801)).toThrow();
  });
});
