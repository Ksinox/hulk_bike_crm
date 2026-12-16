import { describe, it, expect } from "vitest";
import { paymentsForTotals, paymentBalances, allocateReceipt, scheduleKey } from "./debtorAllocations.js";
const row = (id: number, scheduledDate: string, scheduledAmount = 4000) => ({
  id,
  n: id,
  scheduledDate,
  scheduledAmount,
  paidAt: null,
  scheduleAllocations: null,
});
const plan = [row(1, "2026-12-04"), row(2, "2026-12-11"), row(3, "2026-12-18")];
const receipt = (id: number, amount: number, rows: Parameters<typeof allocateReceipt>[0]) => ({
  ...row(id, "2026-12-15", amount),
  paidAt: new Date(),
  scheduleAllocations: allocateReceipt(rows, amount, null),
});
describe("Распределение фактических платежей", () => {
  it("добавляет только часть долга вне рассрочки и ограничивает просрочку остатком", () => {
    const due = "2026-12-11";
    const p = { ...plan[0]!, paidAmount: null };
    expect(paymentsForTotals([], 2500, due)).toEqual([
      { scheduledDate: due, scheduledAmount: 2500, paidAt: null, paidAmount: null },
    ]);
    expect(paymentsForTotals([p], 6500, due).map((v) => v.scheduledAmount)).toEqual([4000, 2500]);
    expect(paymentsForTotals([p], 1500, due).map((v) => v.scheduledAmount)).toEqual([1500]);
    expect(paymentsForTotals([], 2500, null)).toEqual([]);
  });
  it("доплата закрывает первый срок и частично гасит второй без второй квитанции", () => {
    const first = receipt(4, 1500, plan);
    const after = paymentBalances([...plan, first]);
    expect(after[0]).toMatchObject({ scheduledAmount: 2500, scheduledDate: "2026-12-04" });
    const next = receipt(5, 4000, after);
    expect(next.scheduleAllocations).toEqual([
      { planId: 1, dueDate: "2026-12-04", amount: 2500, remainingAfter: 0 },
      { planId: 2, dueDate: "2026-12-11", amount: 1500, remainingAfter: 2500 },
    ]);
    expect(paymentBalances([...plan, first, next]).map((r) => r.scheduledAmount)).toEqual([
      2500, 4000, 1500, 4000,
    ]);
    expect(paymentBalances([...plan, first])).toEqual(after);
  });
  it("учитывает выбранный взнос и направление переплаты", () => {
    expect(allocateReceipt(plan, 6000, null, { paymentN: 2 })?.map((p) => p.planId)).toEqual([2, 1]);
    expect(
      allocateReceipt(plan, 6000, null, { paymentN: 2, allocate: "total" })?.map((p) => p.planId),
    ).toEqual([2, 3]);
    expect(allocateReceipt(plan, 1, null, { paymentN: 7 })).toBeNull();
  });
  it("не приписывает срок сумме вне графика", () => {
    expect(allocateReceipt(plan, 14500, null)?.at(-1)).toEqual({ planId: null, dueDate: null, amount: 2500 });
    expect(allocateReceipt([], 2500, "2026-12-15")).toEqual([
      { planId: null, dueDate: "2026-12-15", amount: 2500 },
    ]);
  });
  it("перестройка на те же даты и старые оплаты не уменьшают новый план", () => {
    const p = receipt(4, 1500, plan);
    const revised = [{ ...plan[0]!, id: 8 }];
    expect(paymentBalances([...revised, p, { ...p, scheduleAllocations: null }])[0]).toEqual(revised[0]);
    expect(scheduleKey(revised, null)).not.toBe(scheduleKey([plan[0]!], null));
    expect(scheduleKey(plan, null)).toBe(scheduleKey([...plan].reverse(), null));
  });
});
