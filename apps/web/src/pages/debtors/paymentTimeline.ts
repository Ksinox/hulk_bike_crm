import type { DebtorPayment } from "@/lib/debtors/types";
import { day, schedule, type Account, type RecordCase } from "./account";

type Receipt = Account["receipts"][number];
type Credit = {
  receipt: Receipt;
  d: RecordCase;
  amount: number;
  planId: number | null;
  remainingAfter?: number;
};
type Slot = {
  key: string;
  date: string;
  due: boolean;
  paid: number;
  left: number;
  credits: Credit[];
  open: Account["plan"];
};
export function paymentChart(a: Account, today = day(), caseId?: number) {
  // История хранит все поступления. Для графика важна только часть чека
  // по выбранному делу, даже если несколько дел оплачены одной операцией.
  const ids = new Set((a.active.length ? a.active : a.all).map((d) => d.id));
  const include = (id: number) => ids.has(id) && (caseId == null || id === caseId);
  // У нескольких оснований может быть общий срок. Факт на эту дату складываем
  // из распределений, а не из полной суммы каждой квитанции.
  const groups = new Map<string, Slot>();
  // После пересогласования даты могут повторяться. Внутри дела связываем
  // взнос с его оплатой по id даже при двух взносах на один день.
  const keyOf = (date: string, id: number | null) =>
    id != null && (caseId != null || ids.size === 1) ? "plan-" + id : date || "open";
  function slot(date: string, due: boolean, key: string) {
    if (!groups.has(key)) groups.set(key, { key, date, due, paid: 0, left: 0, open: [], credits: [] });
    return groups.get(key)!;
  }
  for (const p of a.plan) {
    if (!include(p.d.id)) continue;
    const s = slot(p.date, !!p.date, keyOf(p.date, p.planId));
    s.open.push(p);
    s.left += p.amount;
  }
  for (const receipt of a.receipts) {
    for (const line of receipt.lines) {
      if (!include(line.d.id)) continue;
      const parts = line.scheduleAllocations?.length
        ? line.scheduleAllocations
        : [{ planId: null, dueDate: null, amount: line.paidAmount ?? 0 }];
      for (const part of parts) {
        if (!part.amount) continue;
        // Из даты приёма нельзя заключить, когда обещали заплатить.
        const s = part.dueDate
          ? slot(part.dueDate, true, keyOf(part.dueDate, part.planId))
          : slot(day(receipt.at), false, "paid" + receipt.id);
        s.credits.push({ receipt, d: line.d, ...part });
        s.paid += part.amount;
      }
    }
  }
  return [...groups.values()]
    .sort((s, t) => (s.date || "9999").localeCompare(t.date || "9999") || Number(s.due) - Number(t.due))
    .map((s) => {
      const latest = s.credits.reduce((last, p) => (p.receipt.at > last ? p.receipt.at : last), "");
      const lateDays = s.due ? elapsedDays(s.date, s.left ? today : day(latest)) : 0;
      const amended = s.credits.some(
        (c) =>
          c.planId &&
          c.remainingAfter &&
          !s.open.some((p) => p.planId === c.planId) &&
          !s.credits.some((other) => other.planId === c.planId && other.remainingAfter === 0),
      );
      const status = s.left
        ? !s.due
          ? "undated"
          : lateDays
            ? "overdue"
            : s.date === today
              ? "today"
              : s.paid
                ? "partial"
                : "future"
        : !s.due || amended
          ? "received"
          : lateDays
            ? "late"
            : "paid";
      return { ...s, latest, lateDays, status, total: s.left + s.paid, amended } as const;
    });
}
export type ChartPoint = ReturnType<typeof paymentChart>[number];

export function caseSchedule(a: Account, d: RecordCase, today = day()) {
  const slots = paymentChart(a, today, d.id);
  // Сумма без срока и платёж без распределения не являются взносами.
  // Остаток изменённого графика уже перенесён в новые сроки.
  const points = slots.filter((p) => p.due && !p.amended);
  const receipts = slots.filter((p) => p.amended || (!p.due && !p.left));
  const undated = slots.find((p) => !p.due && p.left);
  return { points, receipts, undated, ...countPayments(points) };
}

export function countPayments(points: ChartPoint[]) {
  const remaining = points.filter((p) => p.left > 0).length;
  const overdue = points.filter((p) => p.status === "overdue").length;
  return { remaining, overdue, paid: points.length - remaining };
}

export function paymentPreview(a: Account, shares: Record<number, number>) {
  // Ручное распределение по основаниям, затем те же правила, что на сервере:
  // согласованные взносы по порядку, затем остаток вне графика.
  return a.active
    .flatMap((d) => {
      let available = shares[d.id] ?? 0;
      return schedule(d).flatMap((p) => {
        if (available <= 0) return [];
        const amount = Math.min(available, p.amount);
        available -= amount;
        return [{ ...p, amount, left: p.amount - amount }];
      });
    })
    .sort((p, q) => (p.date || "9999").localeCompare(q.date || "9999"));
}

export function shortcuts(a: Account) {
  const first = a.plan[0];
  const next = first?.date
    ? a.plan.filter((p) => p.date === first.date).reduce((sum, p) => sum + p.amount, 0)
    : 0;
  return [
    { label: "Ближайший взнос", amount: next },
    { label: "Просрочка", amount: a.overdue },
    { label: "Весь долг", amount: a.total },
  ].filter((p, i, list) => p.amount && list.findLastIndex((x) => x.amount === p.amount) === i);
}

export function parseRubles(text: string) {
  const clean = text.replace(/\s/g, "").replace(/₽$/, "");
  if (!/^\d{1,10}([.,]00?)?$/.test(clean)) return 0;
  const amount = Number(clean.replace(",", "."));
  return amount <= 1000000000 ? amount : 0;
}

export function remainingLate(
  payments: DebtorPayment[],
  remaining: number,
  amount: number,
  paymentN: number | undefined,
  mode: "term" | "total",
  dueDate?: string | null,
  today = day(),
) {
  const unpaid = payments
    .filter((p) => !p.paidAt)
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate) || a.n - b.n);
  const target = unpaid.find((p) => p.n === paymentN);
  const order = unpaid.filter((p) => p !== target);
  if (mode === "total") order.reverse();
  if (target) order.unshift(target);
  let overdue = 0;
  let left = amount;
  let outside = remaining;
  for (const p of order) {
    const paid = Math.min(p.scheduledAmount, left);
    left -= paid;
    outside -= p.scheduledAmount;
    if (p.scheduledDate < today) overdue += p.scheduledAmount - paid;
  }
  if (dueDate && dueDate < today) overdue += Math.max(0, outside - left);
  return Math.max(0, Math.min(remaining - amount, overdue));
}

// Сумма ближайшего действия. Обещание при звонке не заменяет срок графика.
export const elapsedDays = (start: string, end: string) =>
  Math.max(0, (Date.parse(end) - Date.parse(start)) / 86400000);
const plural = new Intl.PluralRules("ru");
export function dayCount(n: number) {
  const form = plural.select(n);
  return n + " " + (form === "one" ? "день" : form === "few" ? "дня" : "дней");
}
export function paymentFocus(a: Account, today = day()) {
  const date = a.plan[0]?.date ?? "";
  if (!a.total) return { kind: "closed", amount: 0, date: "" } as const;
  if (a.overdue) return { kind: "overdue", amount: a.overdue, date } as const;
  const amount = a.plan.filter((p) => p.date === date).reduce((s, p) => s + p.amount, 0);
  return { kind: !date ? "undated" : date === today ? "today" : "future", amount, date } as const;
}
