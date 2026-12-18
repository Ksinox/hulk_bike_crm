import { describe, expect, it } from "vitest";
import { includeMovement, reservedIncomeName } from "./financeMovements.js";

describe("Ручной приход", () => {
  it.each(["sale","debtor","buyout","recurring"])("не включает %s в приход", source => {
    expect(includeMovement({kind:"income",source})).toBe(false);
  });
  it("оставляет раздельные ручные поступления и расходы по расписанию", () => {
    const rows = [{kind:"income",source:"manual"},{kind:"income",source:"manual"},
      {kind:"expense",source:"recurring"},{kind:"expense",source:"manual"}];
    expect(rows.filter(includeMovement)).toEqual(rows);
  });
  it("резервирует системную категорию, сохраняя возможность ручной продажи запчастей", () => {
    expect(reservedIncomeName("  ПРОДАЖА   техники ")).toBe(true);
    expect(reservedIncomeName("Продажа запчастей")).toBe(false);
    expect(reservedIncomeName(" Аренда  с выкупом ")).toBe(true);
  });
});
