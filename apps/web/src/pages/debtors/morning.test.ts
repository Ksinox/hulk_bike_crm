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

const entry = (
  debtorId: number,
  n: number,
  scheduledDate: string,
  scheduledAmount: number,
  paidAt: string | null = null,
): RecordCase["plan"][number] => ({
  id: debtorId * 10 + n,
  debtorId,
  n,
  scheduledDate,
  scheduledAmount,
  paidAt,
  paidAmount: paidAt ? scheduledAmount : null,
  paidMethod: paidAt ? "cash" : null,
  note: null,
  createdAt: yesterday + "T06:00:00Z",
});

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
  it("утром различает невыполненное и частично выполненное обещание без повторного начисления", () => {
    const person = (id: number, paid: number) =>
      make(id, {
        contacts: promised(today, 3000, today + "T12:00:00Z"),
        paid: 450 + paid,
        remaining: 8000 - paid,
        paymentDueDate: null,
        plan: [
          ...(paid < 3000 ? [entry(id, 1, today, 3000 - paid)] : []),
          entry(id, 2, "2026-12-22", 5000),
          entry(id, 3, today, 450, today + "T09:00:00Z"),
          ...(paid ? [entry(id, 4, today, paid, today + "T17:00:00Z")] : []),
        ],
      });
    const data = [person(1, 1000), person(2, 0), person(3, 3000)];
    const queue = morning(accounts(data, tomorrow), Date.parse(tomorrow + "T06:00:00Z"));
    expect(queue.promises).toHaveLength(0);
    expect(queue.calls).toHaveLength(2);
    expect(queue.overdue.map((r) => r.sum).sort()).toEqual([2000, 3000]);
    const partial = queue.calls.find((r) => r.a.head.id === 1)!;
    expect(partial.a).toMatchObject({
      total: 7000,
      overdue: 2000,
      promise: { original: 3000, paid: 1000, amount: 2000, missed: true },
    });
    expect(partial.detail.replace(/\s/g, "")).toEqual("Внёс1000₽·осталось2000₽");
    const unpaid = queue.calls.find((r) => r.a.head.id === 2)!;
    expect(unpaid.a).toMatchObject({
      total: 8000,
      overdue: 3000,
      promise: { original: 3000, paid: 0, amount: 3000, missed: true },
    });
    expect(unpaid.detail).toContain("Оплаты нет");
    expect(
      rows(...data)
        .promises.map((r) => r.sum)
        .sort(),
    ).toEqual([2000, 3000]);
  });
  it("оставляет просрочку при повторном обещании и возвращает в обзвон только после нового срока", () => {
    const d = make(9, {
      contacts: [
        ...promised(today, 3000, today + "T06:00:00Z"),
        ...promised("2026-12-19", 2000, tomorrow + "T06:00:00Z"),
      ],
      paid: 1000,
      remaining: 7000,
      paymentDueDate: null,
      plan: [
        entry(9, 1, today, 2000),
        entry(9, 2, "2026-12-22", 5000),
        entry(9, 3, today, 1000, today + "T17:00:00Z"),
      ],
    });
    const check = (date: string) => morning(accounts([d], date), Date.parse(date + "T09:05:00+03:00"));
    const first = check(tomorrow);
    expect(first.calls).toHaveLength(0);
    expect(first.done).toHaveLength(1);
    expect(first.overdue[0]).toMatchObject({
      section: "waiting",
      sum: 2000,
      lateDays: 1,
      a: {
        total: 7000,
        promises: { missed: 1 },
        promise: { paid: 0, amount: 2000 },
      },
    });
    expect(check("2026-12-18").plan).toHaveLength(0);
    expect(check("2026-12-19").promises[0]).toMatchObject({
      sum: 2000,
      lateDays: 4,
    });
    expect(check("2026-12-20").calls[0]).toMatchObject({
      sum: 2000,
      lateDays: 5,
      a: { promises: { missed: 2 } },
    });
    d.plan.push(entry(9, 4, today, 2000, "2026-12-19T20:59:59Z"));
    d.plan.shift();
    d.remaining = 5000;
    const [a] = accounts([d], "2026-12-20");
    expect(a!.promises.missed).toBe(1);
    expect([...a!.promises.results.values()]).toEqual([
      { status: "kept", paid: 2000 },
      { status: "missed", paid: 1000 },
    ]);
    expect(check("2026-12-20").calls).toHaveLength(0);
  });
  it("зачитывает платежи по делам клиента до полуночи в Москве, пропуск в срок не стирается", () => {
    const d = make(1, {
      contacts: promised(yesterday, 3000, yesterday + "T06:00:00Z"),
    });
    const second = make(2, {
      clientId: 1,
      plan: [
        { paidAt: yesterday + "T20:59:59Z", paidAmount: 1000 },
        { paidAt: yesterday + "T21:00:00Z", paidAmount: 2000 },
        { paidAt: yesterday + "T05:10:00Z", paidAmount: 1000 },
      ] as RecordCase["plan"],
    });
    const [a] = accounts([d, second], today);
    expect(a!.promise).toBeNull();
    expect([...a!.promises.results.values()]).toEqual([{ status: "missed", paid: 1000 }]);
  });
  it("исключает перенесённые заранее сроки, обычные звонки и старые записи без суммы", () => {
    const d = make(1, {
      contacts: [
        ...promised(yesterday, 3000),
        ...promised(today, 2000, yesterday + "T20:59:00Z"),
        ...ring(today + "T07:00:00Z"),
        ...promised("2026-12-10", 0, "2026-12-09T08:00:00Z"),
      ],
    });
    const [a] = accounts([d], today);
    expect([...a!.promises.results.values()].map((s) => s.status)).toEqual(["pending", "changed", "unknown"]);
    expect(a!.promises.missed).toBe(0);
  });
  it("не подменяет остатком обещания другую просрочку", () => {
    const q = rows(make(1, { contacts: promised(yesterday, 3000) }));
    expect(q.calls[0]).toMatchObject({ sum: 3000, caption: "Осталось" });
    expect(q.overdue[0]).toMatchObject({ sum: 4200, caption: "Просрочено" });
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
