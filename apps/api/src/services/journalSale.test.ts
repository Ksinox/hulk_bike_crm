import { describe, it, expect } from "vitest";
import { saleInJournal } from "./journalSale.js";

const signed = {
  entity: "sale_deal",
  entityId: 33,
  action: "signed",
  summary:
    "ПРОДАНО: сделка #33 · Gear · в приходе 85 000 ₽ · закуп 55 000 ₽ · прибыль 30 000 ₽ · менеджеру 4 250 ₽ · расчёт смешанный: 35 000 ₽ наличными и 50 000 ₽ переводом",
  meta: { price: 85000, profit: 30000 },
};
describe("Видимость данных продажи в журнале", () => {
  it("восстанавливает разбивку старой продажи, не выдаёт комиссии и закуп", () => {
    const out = saleInJournal(signed, false);
    expect(out).toEqual({
      summary: "сделка #33 · Gear",
      meta: { price: 85000, method: "mixed", cash: 35000, transfer: 50000 },
    });
    expect(saleInJournal(signed, true).saleDetails?.summary).toBe(
      signed.summary,
    );
  });
  it("не выводит в обычный журнал закуп из снимков и изменений", () => {
    const d = {
      price: { from: 80000, to: 85000 },
      purchasePrice: { from: 60000, to: 55000 },
    };
    const out = saleInJournal(
      { ...signed, action: "updated", meta: { diff: d, snapshot: signed } },
      false,
    );
    expect(out.meta).toEqual({ diff: { price: d.price } });
    expect(JSON.stringify(out)).not.toContain("55000");
  });
  it("не показывает не сходящиеся суммы", () => {
    expect(
      saleInJournal({ ...signed, meta: { price: 90000 } }, false).meta,
    ).toEqual({ price: 90000 });
  });
  it("не публикует ставку сотрудника", () => {
    const x = {
      ...signed,
      entity: "sale_manager",
      action: "created",
      summary: "Менеджер · 7%",
      meta: { commissionPct: 7 },
    };
    expect(saleInJournal(x, false).summary).not.toContain("%");
    expect(saleInJournal(x, false)).not.toHaveProperty("saleDetails");
  });
});

it("отделяет депозит от кассы, не раскрывая закуп", () => {
  const x = saleInJournal({...signed,meta:{cash:20000,transfer:27850,depositSpent:4150,price:52000,profit:13600}},false);
  expect(x.meta).toEqual({cash:20000,transfer:27850,depositSpent:4150,price:52000,method:"mixed"});
  expect(x.summary).toContain("с депозита");
  expect(x.summary).not.toContain("закуп");
  expect(saleInJournal({...signed,meta:{cash:0,transfer:0,depositSpent:500,price:500}},false).meta.method).toBe("deposit");
});
