import { describe, it, expect } from "vitest";
import { accounts, allocate, schedule, type RecordCase } from "./account";

const make = (id: number, extra: Partial<RecordCase> = {}) =>
  ({
    id,
    clientId: 27,
    clientName: "Контроль",
    stage: "created",
    type: "rental_overdue",
    remaining: 12000,
    paid: 4000,
    createdAt: "2026-12-01T10:00:00Z",
    plan: [],
    contacts: [],
    events: [],
    memo: [],
    ...extra,
  }) as RecordCase;
const today = "2026-12-15";
const rent = make(1, {
  plan: ["11", "18", "25"].map((n, i) => ({
    n: i + 1,
    scheduledDate: "2026-12-" + n,
    scheduledAmount: 4000,
  })) as RecordCase["plan"],
});
const damage = make(2, { type: "damage", damageReportId: 1, remaining: 3500, paymentDueDate: "2026-12-18" });
describe("Лицевой счёт должника", () => {
  it("собирает долг по id клиента и считает только просроченные взносы", () => {
    const [a] = accounts([rent, damage, make(3, { stage: "closed_written_off" })], today);
    expect(a).toMatchObject({ total: 15500, overdue: 4000, urgent: true });
    expect(allocate(a!, 8000)).toEqual({ 1: 4500, 2: 3500 });
  });
  it("не объединяет однофамильцев и внешних клиентов", () => {
    expect(
      accounts(
        [rent, make(2, { clientId: 28 }), make(3, { clientId: null }), make(4, { clientId: null })],
        today,
      ),
    ).toHaveLength(4);
  });
  it("оплаченные дела остаются в истории", () => {
    const [a] = accounts([make(1, { stage: "closed_paid", remaining: 0 }), damage], today);
    expect(a!.active).toHaveLength(1);
    expect(a!.total).toBe(3500);
    expect(a!.all).toHaveLength(2);
  });
  it("не показывает взносы сверх остатка", () => {
    expect(schedule({ ...rent, remaining: 2750 }).map((p) => p.amount)).toEqual([2750]);
  });
  it("собирает оплату и ближайшие суммы по разным основаниям", () => {
    const paid = (id: number, amount: number) => ({
      id,
      receiptId: "qa",
      paidAt: "2026-12-15T12:00:00Z",
      paidMethod: "cash",
      paidAmount: amount,
    });
    const [a] = accounts(
      [
        {
          ...rent,
          plan: [
            ...rent.plan.slice(1).map((p) => ({ ...p, scheduledAmount: 1000 })),
            paid(1, 1000),
          ] as RecordCase["plan"],
          remaining: 2000,
        },
        { ...damage, remaining: 2000, plan: [paid(2, 1500)] as RecordCase["plan"] },
      ],
      today,
    );
    expect(a!.receipts.map((r) => r.amount)).toEqual([2500]);
    expect(a!.hint.replace(/\s/g, "")).toContain("3000₽");
  });
  it("обещание влияет на срок звонка, но не закрывает просрочку", () => {
    const [a] = accounts(
      [
        {
          ...rent,
          contacts: [
            {
              outcome: "promised",
              promisedAmount: 5000,
              promisedDate: "2026-12-17",
              createdAt: "2026-12-15T12:00:00Z",
            },
          ] as RecordCase["contacts"],
        },
      ],
      today,
    );
    expect(a).toMatchObject({ due: "2026-12-17", handled: true, overdue: 4000, total: 12000 });
  });
});
