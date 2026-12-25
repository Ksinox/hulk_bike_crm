import { describe, it, expect } from "vitest";
import { accounts, accountScope, allocate, schedule, type RecordCase } from "./account";

import {
  dayCount,
  elapsedDays,
  paymentFocus,
  caseSchedule,
  paymentChart,
  paymentPreview,
  parseRubles,
  remainingLate,
  shortcuts,
} from "./paymentTimeline";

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
describe("Общий график открытых дел", () => {
  it("разделяет договоры, не ставит поступление между двумя просрочками", () => {
    const buyout = make(3, { buyoutDealId: 8, remaining: 7920, paymentDueDate: "2026-12-17" });
    const act = make(4, {
      damageReportId: 48, remaining: 5500, paid: 1500,
      plan: ["2026-12-18", "2026-12-22", "2026-12-29", "2027-01-05"].map((scheduledDate, i) => ({
        id: i+1, n: i+1, scheduledDate, scheduledAmount: i < 2 ? 1500 : 2000,
        scheduleAllocations: i === 0 ? [{ planId: 1, dueDate: scheduledDate, amount: 1500 }] : null,
        paidAt: i === 0 ? "2026-12-18T12:00:00Z" : null, paidAmount: i === 0 ? 1500 : null,
      })) as RecordCase["plan"],
    });
    const now = "2026-12-25";
    const a = accounts([act, buyout], now)[0]!;
    expect(a.overdue).toBe(9420);
    expect(caseSchedule(a, buyout, now)).toMatchObject({
      remaining: 1, overdue: 1, paid: 0, points: [{ left: 7920, date: "2026-12-17" }],
    });
    expect(caseSchedule(a, act, now)).toMatchObject({
      paid: 1, remaining: 3, overdue: 1, points: [
        { status: "paid", paid: 1500 }, { status: "overdue", left: 1500 },
        { status: "future", left: 2000 }, { status: "future", left: 2000 },
      ],
    });
    expect(a.receipts[0]?.amount).toBe(1500);
    expect(a.total).toBe(13420);
  });
  it("сохраняет отдельные строки при одинаковой дате и отличает сумму без срока", () => {
    const a = accounts([rent, damage, make(3, {remaining: 2200})], "2026-12-18")[0]!;
    const schedules = a.active.map((d) => caseSchedule(a, d, "2026-12-18"));
    expect(schedules.flatMap((s) => s.points).filter(p => p.status === "today")).toHaveLength(2);
    expect(schedules.find(s => s.undated)?.undated?.left).toBe(2200);
    expect(schedules.flatMap(s => s.points).reduce((sum, p) => sum + p.left, 0) + 2200).toBe(a.total);
  });
});

describe("Лицевой счёт должника", () => {
  it("считает задержку по каждой дате и не включает будущие дни", () => {
    expect(
      ["17", "22", "24", "25", "26"].map((n) => dayCount(elapsedDays("2026-12-" + n, "2026-12-25"))),
    ).toEqual(["8 дней", "3 дня", "1 день", "0 дней", "0 дней"]);
  });
  it("выбор дела ограничивает график и распределение, возврат к общему счёту сохраняет суммы", () => {
    const all = accounts([rent, damage], today)[0]!;
    const one = accountScope(all, 2, today);
    expect(one).toMatchObject({ total: 3500, overdue: 0, head: { id: 2 } });
    expect(allocate(one, 5000)).toEqual({ 2: 3500 });
    expect(accountScope(all, 1, today).overdue).toBe(4000);
    expect(accountScope(all, undefined, today)).toBe(all);
    expect(all.total).toBe(15500);
  });
  it("закрытое дело доступно из истории, его сумма не входит в текущий платёж", () => {
    const all = accounts([rent, make(4, { stage: "closed_written_off" })], today)[0]!;
    expect(accountScope(all, undefined, today).all.map((r) => r.id)).toEqual([1]);
    expect(accountScope(all, 4, today).total).toBe(0);
  });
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
    expect(a).toMatchObject({
      due: "2026-12-17",
      action: "Проверить обещание",
      handled: true,
      overdue: 4000,
      total: 12000,
    });
    expect(paymentFocus(a!, today)).toMatchObject({ kind: "overdue", amount: 4000 });
    expect(a?.hint.replace(/\s/g, "")).toContain("5000₽");
  });
  it("выносит время следующего звонка, сохраняя исход предыдущего в истории", () => {
    const [a] = accounts(
      [
        {
          ...rent,
          contacts: [
            {
              outcome: "no_answer",
              followUpAt: "2026-12-16T08:30:00Z",
              createdAt: "2026-12-15T08:30:00Z",
            },
          ] as RecordCase["contacts"],
        },
      ],
      today,
    );
    expect(a).toMatchObject({ action: "Перезвонить", hint: "Перезвонить · 16 дек, 11:30" });
    expect(a?.calls[0]?.outcome).toBe("no_answer");
  });
});

describe("Взносы и квитанции", () => {
  const customer = make(10, {
    remaining: 6500,
    paid: 9500,
    plan: [
      { id: 3, n: 3, scheduledDate: "2026-12-11", scheduledAmount: 2500 },
      { id: 4, n: 4, scheduledDate: "2026-12-18", scheduledAmount: 4000 },
      {
        id: 5,
        paidAt: "2026-11-27T18:00:00Z",
        paidAmount: 4000,
        scheduleAllocations: [{ planId: 1, dueDate: "2026-11-27", amount: 4000 }],
      },
      {
        id: 6,
        paidAt: "2026-12-06T22:00:00Z",
        paidAmount: 5500,
        scheduleAllocations: [
          { planId: 2, dueDate: "2026-12-04", amount: 4000 },
          { planId: 3, dueDate: "2026-12-11", amount: 1500, remainingAfter: 2500 },
        ],
      },
    ].map((p) => ({
      debtorId: 10,
      n: p.id,
      scheduledDate: p.scheduledDate ?? p.scheduleAllocations![0]!.dueDate,
      scheduledAmount: p.scheduledAmount ?? p.paidAmount!,
      paidAt: null,
      paidAmount: null,
      paidMethod: null,
      note: null,
      createdAt: "2026-11-25T13:00:00Z",
      ...p,
    })),
  });
  const a = accounts([customer], today)[0]!;
  it("не считает частичную оплату отдельным или полностью закрытым взносом", () => {
    expect(caseSchedule(a, customer, today)).toMatchObject({ remaining: 2, paid: 2, overdue: 1 });
    const legacy = { ...customer, plan: customer.plan.map(p => ({ ...p, scheduleAllocations: null })) };
    expect(caseSchedule(accounts([legacy], today)[0]!, legacy, today)).toMatchObject({
      remaining: 2, paid: 0, overdue: 1, receipts: [{ paid: 4000 }, { paid: 5500 }],
    });
  });
  it("отделяет оплаченный срок от нового взноса с той же датой", () => {
    const d = { ...customer, plan: customer.plan.map(p =>
      p.id === 4 ? { ...p, scheduledDate: "2026-11-27" } : p) };
    const plan = caseSchedule(accounts([d], today)[0]!, d, today);
    expect(plan.points).toHaveLength(4);
    expect(plan.paid).toBe(2);
    expect(plan.overdue).toBe(2);
  });
  it("выносит в фокус всю просрочку и отдельно сумму ближайшей даты", () => {
    expect(paymentFocus(a, today)).toEqual({ kind: "overdue", amount: 2500, date: "2026-12-11" });
    const combined = accounts([rent, damage], "2026-12-19")[0]!;
    expect(paymentFocus(combined, "2026-12-19").amount).toBe(11500);
    expect(paymentFocus(accounts([damage], today)[0]!, today)).toMatchObject({
      kind: "future",
      amount: 3500,
    });
    expect(paymentFocus(accounts([damage], "2026-12-18")[0]!, "2026-12-18").kind).toBe("today");
    expect(paymentFocus(accounts([make(1)], today)[0]!, today).kind).toBe("undated");
    expect(
      paymentFocus(accounts([make(2, { stage: "closed_paid", remaining: 0 })], today)[0]!, today),
    ).toMatchObject({ kind: "closed", amount: 0 });
  });
  it("различает срок и факт по Москве, не удваивает сумму при оплате за две даты", () => {
    const points = paymentChart(a, today);
    expect(points.map((x) => x.status)).toEqual(["paid", "late", "overdue", "future"]);
    expect(points[1]!.lateDays).toBe(3);
    expect(points[2]).toMatchObject({ left: 2500, paid: 1500, total: 4000, lateDays: 4, amended: false });
    expect(points.reduce((sum, p) => sum + p.paid, 0)).toEqual(
      a.receipts.reduce((sum, p) => sum + p.amount, 0),
    );
    expect(shortcuts(a).map((p) => p.amount)).toEqual([2500, 6500]);
  });
  it("раскладывает платёж в порядке сроков и позволяет менять основание", () => {
    const combined = accounts([customer, damage], today)[0]!;
    expect(paymentPreview(combined, allocate(combined, 4500)).map((p) => [p.d.id, p.amount, p.left])).toEqual(
      [
        [10, 2500, 0],
        [2, 2000, 1500],
      ],
    );
    expect(paymentPreview(combined, { 2: 0, 10: 4500 }).map((p) => p.left)).toEqual([0, 2000]);
    expect(remainingLate(customer.plan, 6500, 1000, 3, "term", null, today)).toBe(1500);
    expect(remainingLate(customer.plan, 6500, 3500, 4, "term", null, today)).toBe(2500);
    expect(remainingLate(customer.plan, 6500, 3000, 3, "term", null, today)).toBe(0);
  });
  it("в графике акта нет прошлых закрытых дел, а история их сохраняет", () => {
    const old = { ...customer, stage: "closed_paid" as const, remaining: 0 };
    const act = { ...damage, remaining: 7000 };
    const account = accounts([old, act], today)[0]!;
    expect(account.receipts).toHaveLength(2);
    expect(paymentChart(account, today)).toMatchObject([{ left: 7000, paid: 0 }]);
    const both = accounts([customer, act], today)[0]!;
    expect(paymentChart(both, today, act.id)).toMatchObject([{ left: 7000, paid: 0 }]);
    expect(paymentChart(both, today, customer.id)).toEqual(paymentChart(a, today));
  });
  it("не объявляет старые оплаты своевременными и не теряет взносы на одну дату", () => {
    const legacy = { ...customer, plan: customer.plan.map((p) => ({ ...p, scheduleAllocations: null })) };
    const points = paymentChart(accounts([legacy, damage], today)[0]!, today);
    expect(points.map((p) => p.status)).toEqual(["received", "received", "overdue", "future"]);
    expect(points.at(-1)?.left).toBe(7500);
  });
  it("не превращает дроби, отрицательные суммы и ошибочную вставку в целые рубли", () => {
    expect(["-120", "1,5", "1.05", "1e3", "2000000000"].map(parseRubles)).toEqual([0, 0, 0, 0, 0]);
    expect(parseRubles("1 500,00 ₽")).toBe(1500);
  });
});
