import { describe, expect, it } from "vitest";
import { reservedIncomeName, saleIncome } from "./saleIncome.js";
import type { BillingAnchorRow } from "./billingPeriod.js";

const d = { id: 32, price: 60000, urgent: true, scooterName: "Yamaha", modelName: null,
  at: "2026-12-15", payCash: 12000, payTransfer: 48000 };
const anchors: BillingAnchorRow[] = [{
  id: 1, effectiveFrom: "2026-01-01", ruleStartDay: 15, kind: "regular", transitionEndDate: null,
}];

describe("Приход от продажи техники", () => {
  it("один договор с двумя способами оплаты даёт одну сумму без вычета закупа или премии", () => {
    expect(saleIncome(d, 3, anchors)).toMatchObject({
      categoryId: 3, kind: "income", source: "sale", amount: 60000,
      sale: { id: 32, urgent: true, cash: 12000, transfer: 48000 },
    });
  });
  it("у двух продаж на одинаковую сумму разные ключи, правка цены сохраняет ключ", () => {
    const row = saleIncome(d, 3, anchors);
    expect(row.id).toBeLessThan(0);
    expect(saleIncome({ ...d, id: 33 }, 3, anchors).id).not.toBe(row.id);
    expect(saleIncome({ ...d, price: 65000, payTransfer: 53000 }, 3, anchors))
      .toMatchObject({ id: row.id, amount: 65000 });
  });
  it("разносит соседние дни по расчётным периодам", () => {
    expect(saleIncome(d, 3, anchors).periodKey).toBe("2026-12-15");
    expect(saleIncome({ ...d, at: "2026-12-14" }, 3, anchors).periodKey).toBe("2026-11-15");
  });
  it("у обычной продажи со старым неполным разбиением сохраняет сумму без выдуманной формы оплаты", () => {
    expect(saleIncome({ ...d, urgent: false, payCash: 0, payTransfer: 0 }, 3, anchors))
      .toMatchObject({ amount: 60000, sale: { urgent: false, cash: null, transfer: null } });
  });
  it("резервирует системную категорию, сохраняя возможность ручной продажи запчастей", () => {
    expect(reservedIncomeName("  ПРОДАЖА   техники ")).toBe(true);
    expect(reservedIncomeName("Продажа запчастей")).toBe(false);
    expect(reservedIncomeName(" Аренда  с выкупом ")).toBe(true);
  });
});
