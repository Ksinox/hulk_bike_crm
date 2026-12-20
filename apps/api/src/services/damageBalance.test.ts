import { describe, expect, it, vi } from "vitest";
import { checkDamageBalance, remainingSecurity } from "./damageBalance.js";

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
