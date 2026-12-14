import { describe, expect, it, vi } from "vitest";
import type { ApiActivityItem } from "@/lib/api/activity";
import type { ApiPayment } from "@/lib/api/payments";
import { computeRollbackTarget } from "./RollbackLastAction";

vi.mock("./rentalsStore", () => ({}));

describe("Отмена платежа за паркинг", () => {
  it.each([
    { createdWithSessionId: undefined, together: false, scenario: "оплата позже в тот же день или старый платёж" },
    { createdWithSessionId: 19, together: false, scenario: "оплата за другой период" },
    { createdWithSessionId: 20, together: true, scenario: "оплата вместе с постановкой" },
  ])("$scenario", ({ createdWithSessionId, together }) => {
    const createdAt = new Date().toISOString();
    const timeline = [
      { id: 2, action: "parking_paid", createdAt, meta: { createdWithSessionId } },
      { id: 1, action: "parking_set", createdAt, meta: { sessionId: 20, parking: { days: 3, amount: 500 } } },
    ] as ApiActivityItem[];
    const payment = { id: 5, rentalId: 3, note: "Оплата паркинга", amount: 500, createdAt } as ApiPayment;
    const target = computeRollbackTarget({ id: 3, status: "active" }, timeline, [payment]);
    expect(target).toMatchObject({ kind: "parking_paid", paymentId: 5, amount: 500 });
    expect(target?.kind === "parking_paid" && !!target.underlyingSet).toBe(together);
  });
});
