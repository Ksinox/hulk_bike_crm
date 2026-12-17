import { describe, it, expect } from "vitest";
import { visibleAction } from "./journalPrivacy";
import type { ApiActivityItem } from "@/lib/api/activity";
import { journalLine, receiptDetails, allocation } from "./journalLine";

const payment: ApiActivityItem = {
  id: 1844,
  entity: "debtor",
  entityId: 31,
  action: "payment_received",
  userName: "Менеджер",
  userRole: "admin",
  userId: 1,
  meta: null,
  createdAt: "2026-12-14T16:54:48Z",
  summary:
    "D-023: внеплановый платёж · 500 ₽ (смешанно: наличными 180 ₽ + переводом 320 ₽)",
};
describe("Платежи журнала", () => {
  it("скрытые показатели продажи не попадают в ленту даже при смене режима в той же вкладке", () => {
    const row = {
      ...payment,
      entity: "sale_deal",
      summary: "Сделка",
      saleDetails: { summary: "Закуп", meta: { profit: 1000 } },
    };
    expect(visibleAction(row, false).summary).toBe("Сделка");
    expect(visibleAction(row, true).summary).toBe("Закуп");
    expect(visibleAction(row, false).summary).toBe("Сделка");
    expect(
      visibleAction({ ...row, saleDetails: undefined }, true).summary,
    ).toBe("Сделка");
  });
  it("восстанавливает из старой записи только сверенную разбивку", () => {
    expect(receiptDetails(payment)).toEqual({
      amount: 500,
      cash: 180,
      transfer: 320,
    });
    expect(
      receiptDetails({
        ...payment,
        summary: payment.summary.replace("320", "310"),
      }),
    ).toEqual({ amount: 500 });
    expect(
      receiptDetails({
        ...payment,
        meta: { amount: 600, cash: 600, transfer: 0 },
      }).amount,
    ).toBe(600);
  });
  it("сумма по делу не подменяется общей суммой чека", () => {
    const row = journalLine({
      ...payment,
      links: {
        caseNumber: "D-023",
        receipt: [
          {
            id: 1844,
            caseNumber: "D-023",
            amount: 500,
            cash: 180,
            transfer: 320,
          },
          {
            id: 1850,
            caseNumber: "D-024",
            amount: 300,
            cash: 0,
            transfer: 300,
          },
        ],
      },
    });
    expect(row.subtitle).toContain("800 ₽");
    expect(row.amount?.text).toBe("+500 ₽");
  });
  it("не помечает зачёт или замену способа оплаты новым поступлением", () => {
    for (const action of ["debt_payment", "damage_payment", "parking_paid"]) {
      const item = {
        ...payment,
        action,
        entity: "rental",
        meta: { debtorId: 31, amount: 180 },
      };
      expect(allocation(item)).toBe(true);
      expect(journalLine(item).amount?.text).toBe("180 ₽");
    }
    for (const action of ["payment_method_changed", "payment_rolled_back"]) {
      expect(
        journalLine({
          ...payment,
          entity: "rental",
          action,
          meta: { amount: 500 },
        }).amount,
      ).toBeUndefined();
    }
  });
});
