import { day, money, pretty, time, type Account } from "./account";

export const sections = {
  call: "Позвонить сейчас",
  promised: "Обещали сегодня",
  later: "Перезвонить позже",
  due: "Проверить оплату",
  agree: "Согласовать срок",
  review: "Обсудить с юристом",
  missing: "Уточнить контакты",
  waiting: "Договорились на другую дату",
  done: "Разобрано сегодня",
};
type Section = keyof typeof sections;
export type View = "plan" | "calls" | "promises" | "overdue" | "done";
const order = Object.keys(sections);

function task(a: Account, today: string, now: number) {
  const { promise, callback, phone, overdue } = a;
  const at = callback ? Date.parse(callback) : 0;
  const term = a.plan[0]?.date;
  const late = overdue > 0;
  const lateDays = late && term ? Math.round((Date.parse(today) - Date.parse(term)) / 86400000) : 0;
  const amount = a.plan.filter((p) => p.date === today).reduce((s, p) => s + p.amount, 0);
  const closed = !a.total;
  const done = a.handled || (closed && a.all.some((d) => d.closedAt && day(d.closedAt) === today));
  const progress =
    promise && (promise.missed || promise.paid)
      ? (promise.paid ? "Внёс " + money(promise.paid) : "Оплаты нет") + " · осталось " + money(promise.amount)
      : "";
  const pastDue = late && term ? "Просрочка с " + pretty(term) : "";
  const callWhen = callback ? (day(callback) === today ? "" : pretty(callback) + " · ") + time(callback) : "";
  const callable = !!phone?.replace(/\D/g, "");
  const row = (section: Section, detail: string, sum: number, caption: string, priority = 0) => ({
    a,
    section,
    detail,
    sum,
    caption,
    priority,
    done,
    callable,
    late,
    lateDays,
    at,
    calls: callable && ["call", "later", "agree"].includes(section),
  });
  if (closed) return done ? row("done", "Долг закрыт", 0, "Закрыто") : null;
  if (a.due > today && !late && !done) return null;
  if (promise && promise.date === today)
    return row(
      "promised",
      progress || "Обещал сегодня " + money(promise.amount),
      promise.amount,
      promise.paid ? "Осталось" : "Обещал",
    );
  if (a.due > today)
    return row(
      done && !promise ? "done" : "waiting",
      promise
        ? "Обещал " + money(promise.original ?? promise.amount) + " к " + pretty(promise.date)
        : callback
          ? "Звонок " + callWhen
          : "Следующий взнос " + pretty(a.due),
      overdue || a.total,
      late ? "Просрочено" : "Долг",
    );
  if (callback) {
    const future = at > now;
    return row(
      !callable ? "missing" : future ? "later" : "call",
      "Звонок · " + callWhen,
      overdue || a.total,
      late ? "Просрочено" : "Долг",
    );
  }
  if (promise?.missed)
    return row(
      callable ? "call" : "missing",
      progress,
      promise.amount,
      overdue === promise.amount ? "Просрочено" : "Осталось",
      1,
    );
  if (a.action === "Обсудить с юристом")
    return row("review", pastDue || "Дело у юриста", overdue || a.total, late ? "Просрочено" : "Долг");
  if (late) return row(callable ? "call" : "missing", pastDue, overdue, "Просрочено", 2);
  if (amount) return row("due", "Взнос сегодня", amount, "К оплате");
  return row(callable ? "agree" : "missing", "Без срока оплаты", a.total, "Долг");
}
export type Task = NonNullable<ReturnType<typeof task>>;
export function morning(data: Account[], now = Date.now()) {
  const today = day(now);
  const tasks = data
    .map((a) => task(a, today, now))
    .filter((r): r is Task => !!r)
    .sort(
      (a, b) =>
        order.indexOf(a.section) - order.indexOf(b.section) ||
        a.priority - b.priority ||
        a.at - b.at ||
        a.a.due.localeCompare(b.a.due) ||
        b.sum - a.sum ||
        a.a.key.localeCompare(b.a.key),
    );
  return {
    plan: tasks.filter((r) => !r.done && r.section !== "waiting"),
    calls: tasks.filter((r) => r.calls),
    promises: tasks.filter((r) => r.section === "promised"),
    // Просрочка и договорённость независимы. В плане каждый клиент встречается один раз.
    overdue: tasks.filter((r) => r.late).map((r) => ({ ...r, sum: r.a.overdue, caption: "Просрочено" })),
    done: tasks.filter((r) => r.done),
  };
}
