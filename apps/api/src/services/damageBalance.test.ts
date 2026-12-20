import { describe, expect, it, vi } from "vitest";
import { settlementRows } from "../documents/settlementRows.js";
import { checkDamageBalance, remainingSecurity, settlementBody, validateSettlement } from "./damageBalance.js";

vi.mock("./activityLog.js", () => ({}));

describe("Оплата акта ущерба", () => {
  it("не даёт уменьшить акт ниже уже полученных денег", () => {
    expect(() => checkDamageBalance(2500, 0, 4000)).toThrow(/согласуйте возврат/);
    expect(() => checkDamageBalance(4000, 0, 4000)).not.toThrow();
  });

  it("учитывает удержанный залог вместе с деньгами", () => {
    expect(() => checkDamageBalance(2000, 1301, 700)).toThrow(/меньше на 1 ₽/);
    expect(() => checkDamageBalance(2000, 1300, 700)).not.toThrow();
    expect(() => checkDamageBalance(2000, 1300, 700, 1)).toThrow(/Остаток по акту 0 ₽/);
  });

  it("допускает оплату частями и проверяет остаток до рубля", () => {
    expect(() => checkDamageBalance(12500, 1000, 4000, 300)).not.toThrow();
    expect(() => checkDamageBalance(12500, 1000, 4000, 7500)).not.toThrow();
    expect(() => checkDamageBalance(12500, 1000, 4000, 7501)).toThrow(/Остаток по акту/);
  });

  it("восстанавливает залог без отрицательного остатка и повторного возврата", () => {
    const left = remainingSecurity(2000, 2000, 1250);
    expect(left).toBe(750);
    expect(() => remainingSecurity(left, 2000, 751)).toThrow(/Остаток залога/);
    expect(remainingSecurity(left, 2000, -1250)).toBe(2000);
    expect(() => remainingSecurity(left, 2000, 100, true)).toThrow(/уже возвращён/);
    expect(() => remainingSecurity(left, 2000, -100, true)).toThrow(/уже возвращён/);
    expect(() => remainingSecurity(left, 2000, -1251)).toThrow(/превышает/);
  });
});

describe("Снижение ущерба по договорённости", () => {
  const request = {
    amount: 6000, expectedTotal: 12500, expectedPaid: 4000, expectedDeposit: 1000, reason: "Согласовал директор",
  };
  const report = { total: 12500, depositCovered: 1000 };

  it("договорённость не заменяет платёж и не затрагивает залог", () => {
    expect(validateSettlement(request, report, 4000)).toBe(1000);
    expect(validateSettlement({ ...request, amount: 5000 }, report, 4000)).toBe(0);
    expect(() => validateSettlement({ ...request, amount: 2500 }, report, 4000)).toThrow(/согласуйте возврат/);
  });

  it("отклоняет старый расчёт, повышение цены и пустое основание", () => {
    expect(() => validateSettlement(request, report, 4001)).toThrow(/изменилась/);
    expect(() => validateSettlement(request, { ...report, depositCovered: 900 }, 4000)).toThrow(/изменилась/);
    expect(() => validateSettlement(request, { ...report, total: 9500 }, 4000)).toThrow(/изменилась/);
    expect(() => validateSettlement({ ...request, amount: 12500 }, report, 4000)).toThrow(/меньше/);
    expect(settlementBody.safeParse({ ...request, reason: "   " }).success).toBe(false);
    expect(settlementBody.safeParse({ ...request, approvedBy: "Директор" }).success).toBe(false);
  });

  it("показывает исходную стоимость и скидку, внутреннее основание оставляет в журнале", () => {
    expect(settlementRows(null)).toBe("");
    const html = settlementRows({
      originalTotal: 12500, previousTotal: 10000, amount: 6000, discount: 6500,
      reason: request.reason, paid: 4000, depositCovered: 1000, remaining: 1000,
      actorId: 1, actorName: "Сотрудник", agreedAt: "2026-07-07T21:15:00Z",
      approvedBy: "Директор", approverId: 2, requestId: 3,
    });
    expect(html).toContain("08.07.2026");
    expect(html).toContain("12 500 ₽");
    expect(html).toContain("−6 500 ₽");
    expect(html).not.toContain(request.reason);
  });
});
