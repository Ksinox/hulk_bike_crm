import { describe, expect, it } from "vitest";
import type { ApiActivityItem } from "@/lib/api/activity";
import { journalDay, journalSections, journalTime, recentDays } from "./journalModel";

const row = (id: number, action: string, entityId = 25, createdAt = "2026-12-16T21:05:00Z"): ApiActivityItem => ({
  id, action, entityId, createdAt, entity: "approval", userId: 1, userName: "Тест", userRole: "admin", summary: "Выкуп", meta: {},
});

describe("Мобильный журнал", () => {
  const request = row(10, "approval_created");
  const approved = row(11, "approval_approved");
  it("оставляет рядом оба шага одного согласования и удаляет повторы страниц", () => {
    const sections = journalSections([approved, approved, request, request]);
    expect(sections[0].entries).toEqual([{item:approved, request}]);
  });
  it("не объединяет разные запросы с одинаковым текстом", () => {
    expect(journalSections([row(11,"approval_rejected",26), request])[0].entries).toHaveLength(2);
  });
  it("не скрывает постороннее действие и не связывает события разных дней", () => {
    const other = { ...row(12,"closed"), entity:"buyout" };
    expect(journalSections([approved,other,request])[0].entries).toHaveLength(3);
    const yesterday = { ...request, createdAt:"2026-12-16T20:59:59Z" };
    expect(journalSections([approved,yesterday])).toHaveLength(2);
    expect(journalDay(yesterday.createdAt)).toBe("2026-12-16");
    expect(journalTime(approved.createdAt)).toBe("00:05");
  });
  it("включает сегодня в 7 и 30 дней, в том числе через границу года", () => {
    const now = new Date("2026-12-31T21:00:00Z");
    expect(recentDays(7,now)).toEqual({from:"2026-12-26",to:"2027-01-01"});
    expect(recentDays(30,now)).toEqual({from:"2026-12-03",to:"2027-01-01"});
  });
});
