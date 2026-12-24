import { describe, expect, it } from "vitest";
import { dealPeriods, recentCounts, rentalEvents } from "./dealPeriods";

const now = new Date("2026-12-18T12:00:00Z");
const base = { urgent: true, status: "draft" as const, signedAt: null, soldAt: null,
  createdAt: "2026-12-13T21:00:00Z", price: 60000, purchasePrice: 37000 };

describe("Периоды аналитики", () => {
  it("различает календарную неделю, месяц и день фактической продажи", () => {
    expect(dealPeriods([
      base, { ...base, status: "contract", createdAt: "2026-12-13T20:59:59Z" },
      { ...base, status: "signed", soldAt: now.toISOString(), createdAt: "2026-11-29" },
      { ...base, status: "signed", soldAt: now.toISOString(), profit: -2000 },
      { ...base, status: "cancelled" }, { ...base, urgent: false }, { ...base, createdAt: "2026-12-19" },
    ], [], now)).toEqual({ week: 2, month: 3, profit: 21000, sold: 2, signed: 0 });
  });
  it("не считает скрытую закупку нулевой", () => {
    expect(dealPeriods([{...base, status:"signed", purchasePrice:null}], [], now).profit).toBeNull();
  });
  it("новая аренда с выкупом — подписанный договор, включая уже закрытый", () => {
    const b = { signedAt: "2026-11-30T21:00:00Z", createdAt: "2026-11-20" };
    expect(dealPeriods([], [{...b,status:"active"}, {...b,status:"closed"},
      {...b,status:"contract"}, {...b,status:"cancelled"}, {...b,status:"active",signedAt:"2026-11-01"}], now).signed).toBe(2);
  });
  it("1, 7 и 30 дней включают сегодня, на границе даты по Москве", () => {
    expect(recentCounts(["2026-12-17T21:00Z","2026-12-17T20:59Z","2026-12-12","2026-11-19","2026-11-18","2026-12-19"].map(Date.parse),now)).toEqual([1,3,4]);
  });
});

it("считает выдачу один раз за всю историю и не считает продление возвратом", () => {
  const old = { id: 1, clientId: 20, parentRentalId: null, archivedBy: null,
    startAt: "2026-03-05", status: "completed" as const, endActualAt: "2026-03-12" };
  const again = { ...old, id:2, startAt:"2026-12-18", endActualAt:null, status:"active" as const };
  const events = rentalEvents([again, { ...again, id:3, clientId:21 },
    { ...again, id:4, clientId:22, archivedBy:"Тест" }, {...again,id:5,parentRentalId:1}],
    [old,old]);
  expect(recentCounts(events.first, now)).toEqual([1,1,1]);
  expect(events.first).toHaveLength(2);
  expect(events.started).toHaveLength(3);
  expect(recentCounts(events.started,now)).toEqual([2,2,2]);
  expect(events.returned).toEqual([]);
});
