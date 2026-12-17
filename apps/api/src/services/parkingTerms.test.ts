import { describe, expect, it } from "vitest";
import { day, distance, plus, finish, running, price, withinReturnDate } from "./parkingTerms.js";

const p = { startDate: "2026-12-10", days: 7, prepaid: true, ratePerDay: 250,
  freeFirstDay: true, paidAmount: 0, waiver: null };

describe("паркинг", () => {
  it("проверяет начало по старому сроку, но не обрезает период, сдвигающий возврат", () => {
    const planned = day(new Date("2026-12-17T22:00:00Z"));
    expect(withinReturnDate(planned, planned, planned, "2026-12-14")).toBe(true);
    expect(withinReturnDate("2026-12-16", "2026-12-19", planned, "2026-12-14")).toBe(true);
    expect(withinReturnDate("2026-12-19", "2026-12-20", planned, "2026-12-14")).toBe(false);
    expect(withinReturnDate("2026-12-19", undefined, planned, "2026-12-14")).toBe(false);
    expect(withinReturnDate(planned, undefined, planned, "2026-12-19")).toBe(false);
    expect(withinReturnDate(planned, undefined, planned, planned)).toBe(true);
  });
  it("задним числом оформляет паузу с дня возврата, сам возврат сдвигается на пять дней", () => {
    const planned = "2026-12-15", today = "2026-12-17", end = "2026-12-19";
    expect(withinReturnDate(planned, end, planned, today)).toBe(true);
    expect(withinReturnDate("2026-12-16", end, planned, today)).toBe(false);
    const days = distance(planned, end) + 1;
    expect(plus(planned, days)).toBe("2026-12-20");
    expect(price({ ...p, startDate: planned }, days).due).toBe(1000);
  });
  it("дата выезда — первый день аренды, исключаем из паузы", () => {
    expect(finish(p, "2026-12-13")).toMatchObject({ days: 3, endDate: "2026-12-12", delta: -4, amount: 500 });
    expect(finish(p, "2026-12-10")).toMatchObject({ days: 0, amount: 0, delta: -7 });
    expect(finish(p, "2026-12-09")).toBeNull();
    expect(finish(p, "2026-12-18")).toBeNull();
  });
  it("оплаченный период сокращается только один раз", () => {
    const short = finish({ ...p, paidAmount: 1500 }, "2026-12-13")!;
    expect(short).toMatchObject({ paidAmount: 500, refund: 1000, due: 0 });
    expect(finish({ ...p, ...short }, "2026-12-13")).toMatchObject({ refund: 0, delta: 0 });
  });
  it("нулевой тариф не растёт, платный с первого дня сохраняется", () => {
    for (let d=0; d<=7; d++) expect(price({ ...p, ratePerDay: 0 }, d).amount).toBe(0);
    expect(price({ ...p, freeFirstDay: false }, 4).amount).toBe(1000);
  });
  it("при прощении остатка сохраняем оплату, при полном возвращаем на депозит", () => {
    const part = { ...p, paidAmount: 600, waiver: "balance" as const };
    expect(price(part, 7)).toMatchObject({ amount: 600, due: 0, refund: 0 });
    expect(price(part, 2)).toMatchObject({ amount: 250, refund: 350 });
    expect(price({ ...part, waiver: "full" }, 7)).toMatchObject({ amount: 0, paidAmount: 0, refund: 600 });
    expect(price({ ...part, paidAmount: 0, waiver: "full" }, 7).refund).toBe(0);
  });
  it("будущая, открытая и завершённая сессия на границе года", () => {
    expect(running("2026-12-30", "2026-12-29").days).toBe(0);
    expect(running("2026-12-30", "2027-01-05")).toEqual({ days: 7, endDate: "2027-01-05", ended: false });
    expect(running("2026-12-30", "2027-01-06").ended).toBe(true);
    expect(day(new Date("2026-12-31T21:00:00Z"))).toBe("2027-01-01");
  });
});
