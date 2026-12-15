import { describe, expect, it } from "vitest";
import { accounts, type RecordCase } from "./account";
import { morning } from "./morning";

const today = "2026-12-15",
  yesterday = "2026-12-14",
  tomorrow = "2026-12-16";
const now = Date.parse(today + "T09:30:00+03:00");
const make = (id: number, overrides: Partial<RecordCase> = {}) =>
  ({
    id,
    clientId: id,
    clientPhone: "+7 000 000 00 01",
    clientName: "Демо",
    createdAt: "2026-12-01T10:00:00Z",
    type: "rental_overdue",
    stage: "created",
    paid: 0,
    remaining: 4200,
    paymentDueDate: yesterday,
    plan: [],
    contacts: [],
    events: [],
    memo: [],
    ...overrides,
  }) as RecordCase;
const promised = (date: string, amount = 2500, createdAt = "2026-12-13T10:00:00Z") =>
  [{ outcome: "promised", promisedAmount: amount, promisedDate: date, createdAt }] as RecordCase["contacts"];
const ring = (at: string) =>
  [{ createdAt: yesterday + "T06:00:00Z", outcome: "no_answer", followUpAt: at }] as RecordCase["contacts"];
const rows = (...ds: RecordCase[]) => morning(accounts(ds, today), now);

describe("Очередь на сегодня", () => {
  it("объединяет клиента в плане и показывает суммы обещания и просрочки отдельно", () => {
    const q = rows(
      make(1, { contacts: promised(today) }),
      make(2, { clientId: 1, type: "damage", remaining: 800 }),
    );
    expect(q.plan).toHaveLength(1);
    expect(q.promises[0]).toMatchObject({ section: "promised", sum: 2500 });
    expect(q.overdue[0]).toMatchObject({ sum: 5000, lateDays: 1 });
    expect(q.calls).toHaveLength(0);
  });
  it("учитывает частичное и полное выполнение обещания", () => {
    const partial = make(3, {
      remaining: 3200,
      contacts: promised(today),
      plan: [{ paidAt: today + "T05:30:00Z", paidAmount: 1000 }] as RecordCase["plan"],
    });
    expect(rows(partial).promises[0]?.sum).toEqual(1500);
    const full = rows({ ...partial, contacts: promised(today, 1000) });
    expect(full.promises).toHaveLength(0);
    expect(full.overdue[0]?.sum).toEqual(3200);
  });
  it("соблюдает московское время, поднимает назначенные звонки, отделяет ещё не наступившие", () => {
    const q = rows(
      make(1),
      make(2, { contacts: ring(today + "T07:00:00Z") }),
      make(3, { contacts: ring(today + "T06:30:00Z") }),
      make(4, { contacts: ring(today + "T06:00:00Z") }),
    );
    expect(q.calls.map((r) => [r.a.head.id, r.section])).toEqual([
      [4, "call"],
      [3, "call"],
      [1, "call"],
      [2, "later"],
    ]);
    expect(q.calls[0]?.detail).toContain("09:00");
  });
  it("перенос на завтра скрывает клиента из обзвона, сохраняя просрочку", () => {
    const q = rows(
      make(1, { contacts: promised(tomorrow) }),
      make(2, { contacts: ring(tomorrow + "T06:20:00Z") }),
      make(3, { contacts: promised(tomorrow, 1000, today + "T06:00:00Z") }),
    );
    expect(q.plan).toHaveLength(0);
    expect(q.calls).toHaveLength(0);
    expect(q.done).toHaveLength(1);
    expect(q.overdue).toHaveLength(3);
  });
  it("отличает пропуск обещания от денежной просрочки и от графика на сегодня", () => {
    const q = rows(
      make(1, { paymentDueDate: tomorrow, contacts: promised(yesterday) }),
      make(2, { paymentDueDate: today }),
      make(3, { paymentDueDate: tomorrow }),
    );
    expect(q.plan.map((r) => r.section)).toEqual(["call", "due"]);
    expect(q.calls[0]?.sum).toBe(2500);
    expect(q.overdue).toHaveLength(0);
  });
  it("не зовёт звонить без телефона, юристу или по закрытому делу", () => {
    const q = rows(
      make(1, { clientPhone: null }),
      make(2, { stage: "lawyer" }),
      make(3, { stage: "closed_paid", closedAt: today + "T02:25:00Z", remaining: 0 }),
      make(4, { paymentDueDate: null }),
    );
    expect(q.calls.map((r) => r.section)).toEqual(["agree"]);
    expect(q.overdue).toHaveLength(2);
    expect(q.done[0]?.sum).toBe(0);
  });
});
