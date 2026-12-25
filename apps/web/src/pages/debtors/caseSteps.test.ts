import { describe, it, expect } from "vitest";
import { casePlan } from "./caseSteps";
import type { DebtorDetail, DebtorPayment } from "@/lib/debtors/types";
const today = "2026-12-25";
const fixture = {
  stage: "created",
  type: "damage",
  paid: 0,
  remaining: 7000,
  totalAmount: 7000,
  calls: [],
  payments: [],
  overdueAmount: 0,
} as unknown as DebtorDetail;
const plan = (fields: Partial<DebtorDetail> = {}) => casePlan({ ...fixture, ...fields }, today);
const due = { scheduledAmount: 7000, scheduledDate: today, n: 1, paidAt: null } as DebtorPayment;
describe("Рабочее место по делу", () => {
  it("ограничивает ожидаемые взносы остатком после снижения ущерба", () => {
    const payments = [1, 2, 3].map((n) => ({ ...due, n, scheduledAmount: 2500 }));
    const result = plan({ remaining: 4100, payments, paymentDueDate: today });
    expect(result.due.map((p) => p.scheduledAmount)).toEqual([2500, 1600]);
    expect(result.hasDeadline).toBe(false);
    expect(payments[1].scheduledAmount).toBe(2500);
  });
  it("оставляет один вход в график и отделяет платежи", () => {
    expect(plan().canSchedule).toBe(true);
    expect(plan().actions.map((x) => x.to)).not.toContain("payment_schedule");
    const sorted = plan({
      payments: [
        { ...due, n: 2, scheduledDate: "2026-12-26" },
        { ...due, paidAt: "2026-12-20T14:00:00Z" },
        due,
      ],
    });
    expect(sorted.receipts).toHaveLength(1);
    expect(sorted.next).toBe(due);
  });
  it("не требует повторно подтвердить прежний срок по акту при покрытии остатка графиком", () => {
    const d = { paymentDueDate: "2026-12-21" };
    expect(plan(d).hasDeadline).toBe(true);
    expect(plan({ ...d, payments: [due] }).hasDeadline).toBe(false);
    expect(plan({ ...d, payments: [{ ...due, scheduledAmount: 5000 }] }).hasDeadline).toBe(true);
  });
  it("не сообщает о нарушенном обещании после поступления", () => {
    const calls = [
      { outcome: "promised", promisedDate: "2026-12-22", createdAt: "2026-12-20T12:00:00Z" },
    ] as DebtorDetail["calls"];
    expect(plan({ calls }).attention).toBe(true);
    expect(plan({ calls, payments: [{ ...due, paidAt: "2026-12-21T12:00:00Z" }] }).attention).toBe(false);
  });
  it.each([
    "closed_written_off",
    "closed_settled",
    "closed_paid",
    "closed_court",
    "closed_recovered",
  ] as const)("не предлагает взыскивать после %s", (stage) => {
    const d = plan({ stage, paymentDueDate: "2026-12-01", overdueAmount: 7000 });
    expect(d.remaining).toBe(0);
    expect(d.actions).toEqual([]);
    expect(d.attention || d.canSchedule || d.hasDeadline).toBe(false);
  });
  it.each(["dtp_victim", "dtp_guilty", "theft"] as const)(
    "не заменяет обязательный этап графиком для %s",
    (type) => {
      expect(plan({ type }).canSchedule).toBe(false);
      expect(plan({ type }).actions.length).toBeGreaterThan(0);
    },
  );
  it("доступна передача юристу при срыве графика выкупа", () => {
    expect(
      plan({ type: "buyout_overdue", stage: "payment_schedule" }).actions.some((x) => x.to === "lawyer"),
    ).toBe(true);
  });
});
