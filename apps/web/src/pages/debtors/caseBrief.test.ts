import { describe, expect, it } from "vitest";
import { caseBrief, nextStep } from "./caseBrief";
import type { DebtorDetail } from "@/lib/debtors/types";
import type { ApiDamageReport } from "@/lib/api/damage-reports";

const today = "2026-12-25";
function record(fields: Partial<DebtorDetail> = {}) {
  return {
    type: "damage",
    stage: "created",
    remaining: 7000,
    totalAmount: 7000,
    paid: 0,
    overdueAmount: 0,
    payments: [],
    calls: [],
    ...fields,
  } as DebtorDetail;
}
const step = (delta: Partial<DebtorDetail>) => nextStep(record(delta), today);
describe("Обзор дела", () => {
  it("не выдаёт технический заголовок за обстоятельства", () => {
    const d = record({ comment: "Ущерб по акту о повреждениях · аренда 101", relatedRentalId: 101 });
    expect(caseBrief(d)).toEqual({ reason: "Ущерб по аренде №0101", details: "", breakdown: "" });
  });
  it("показывает описание один раз и сохраняет количество", () => {
    const d = record({ comment: "Повреждён пластик" });
    const report = { note: d.comment, items: [{ name: "Зеркало", quantity: 2 }] } as ApiDamageReport;
    expect(caseBrief(d, report)).toMatchObject({ details: d.comment, breakdown: "Зеркало × 2" });
  });
  it.each([
    "closed_paid",
    "closed_court",
    "closed_written_off",
    "closed_settled",
    "closed_recovered",
  ] as const)("не предлагает взыскание после %s", (stage) => {
    expect(step({ stage, paymentDueDate: "2020-12-12", overdueAmount: 4000 }).target).toBe("history");
  });
  it("ведёт к проверке срока по акту", () => {
    expect(step({ paymentDueDate: "2026-12-24" }).target).toBe("payments");
  });
  it("при отказе ведёт к основанию", () => {
    expect(step({ calls: [{ outcome: "refused" }] as DebtorDetail["calls"] }).target).toBe("basis");
  });
  it("показывает сумму обещания отдельно от просрочки", () => {
    const call = {
      outcome: "promised",
      promisedAmount: 500,
      promisedDate: today,
      createdAt: "2026-12-24T11:00:00Z",
    };
    const result = step({ calls: [call] as DebtorDetail["calls"], overdueAmount: 300 });
    expect(result.target).toBe("contacts");
    expect(result.detail).toContain("500");
    expect(result.detail).toContain("300");
  });
  it("различает работу юриста, полиции и страховой", () => {
    expect(step({ stage: "lawyer" }).target).toBe("update");
    expect(step({ type: "theft", stage: "police" }).target).toBe("criminal_case");
    expect(step({ type: "dtp_victim", stage: "insurance_docs" }).target).toBe("insurance_eval");
  });
});
