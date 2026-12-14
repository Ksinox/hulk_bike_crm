import { describe, expect, it } from "vitest";
import { dayCount, distance, lastParkingDay, latestEnd, parkingConflict, plus, rangeLabel, resumeQuote } from "./parkingDates";
import { parkingAmount } from "@/lib/api/parking";

const session = { startDate: "2026-12-10", ratePerDay: 250, freeFirstDay: true, paidAmount: 1500, waiver: null };

describe("Периоды паркинга в карточке аренды", () => {
  it("при сдаче последний день входит в паузу, будущий период можно только отменить", () => {
    const paid = { ...session, prepaid: true, endDate: "2026-12-16" };
    expect(lastParkingDay(paid, "2026-12-09")).toBeNull();
    expect(lastParkingDay(paid, "2026-12-19")).toBe(paid.endDate);
    const last = lastParkingDay(paid, "2026-12-13")!;
    expect(resumeQuote(paid, plus(last, 1))).toEqual({ days: 4, amount: 750 });
    expect(lastParkingDay({ ...paid, prepaid: false, endDate: "2026-12-10" }, "2026-12-22")).toBe("2026-12-16");
  });
  it("различает активную паузу, ошибочную дату и отменённый период", () => {
    const ended = { days: 3, status: "ended" as const, startDate: "2026-12-11", endDate: "2026-12-13" };
    expect(parkingConflict([{ ...ended, status: "active" }], "2026-12-10")).toContain("запланированный");
    expect(parkingConflict([ended], "2026-12-12")).toContain("13.12.2026");
    expect(parkingConflict([ended], "2026-12-13")).toBeNull();
    expect(parkingConflict([{ ...ended, days: 0 }], "2026-12-11")).toBeNull();
    expect(parkingConflict([{ ...ended, status: "active" }], "2026-12-15")).toContain("Завершите");
  });
  it("выбирает до семи дней с переходом между годами", () => {
    expect(latestEnd("2026-12-30", [], "2027-01-12")).toBe("2027-01-05");
    expect(rangeLabel("2026-12-30", "2027-01-05")).toBe("30.12.2026 – 05.01.2027");
  });
  it("останавливает выбор перед ближайшим занятым днём", () => {
    expect(latestEnd("2026-12-10", ["09", "14", "12"].map(d => ({ startIso: "2026-12-" + d })), "2026-12-16")).toBe("2026-12-11");
  });
  it("обрезает выбор по плановой дате, включая последний день", () => {
    expect(latestEnd("2026-12-30", [], "2027-01-01")).toBe("2027-01-01");
    expect(latestEnd("2026-12-18", [], "2026-12-18")).toBe("2026-12-18");
  });
  it("считает оба края отрезка и первый бесплатный день", () => {
    const days = distance("2026-12-11", "2026-12-14") + 1;
    expect(dayCount(days)).toBe("4 дня");
    expect(parkingAmount(days)).toBe(750);
    expect(parkingAmount(days, false)).toBe(1000);
  });
  it("включает выезд в аренду и возвращает четыре дня", () => {
    const quote = resumeQuote(session, "2026-12-13");
    expect(quote).toEqual({ days: 3, amount: 500 });
    expect(session.paidAmount - quote.amount).toBe(1000);
    expect(plus("2027-01-16", quote.days - 7)).toBe("2027-01-12");
  });
  it("не начисляет за выезд в первый день и за бесплатный паркинг", () => {
    expect(resumeQuote({ ...session, freeFirstDay: false }, session.startDate)).toEqual({ days: 0, amount: 0 });
    expect(resumeQuote({ ...session, ratePerDay: 0 }, "2026-12-14").amount).toBe(0);
  });
  it("не восстанавливает прощённую часть при пересчёте", () => {
    expect(resumeQuote({ ...session, waiver: "balance", paidAmount: 200 }, "2026-12-14").amount).toBe(200);
    expect(resumeQuote({ ...session, waiver: "full", paidAmount: 0 }, "2026-12-14").amount).toBe(0);
  });
});
