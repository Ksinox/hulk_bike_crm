import {
  isClosed,
  TYPE_LABEL,
  type Debtor,
  type DebtorPayment,
  type DebtorCall,
  type DebtorNote,
  type DebtorStageEvent,
} from "@/lib/debtors/types";

export type RecordCase = Debtor & {
  paid: number;
  remaining: number;
  createdByUserId: number | null;
  assignedUserId: number | null;
  plan: (DebtorPayment & { receiptId?: string })[];
  contacts: (DebtorCall & { promisedAmount?: number; followUpAt?: string; userId: number | null })[];
  memo: (DebtorNote & { userId: number | null })[];
  events: DebtorStageEvent[];
  rental?: { start: string; planned: string; end: string | null; rate: number; unit: string };
  report?: { createdAt: string; total: number; deposit: number; note: string | null };
};
export type Staff = { id: number; name: string }[];
export const money = (n: number) => n.toLocaleString("ru-RU") + "\u00a0₽";
export const day = (at: string | number = Date.now()) =>
  new Date(new Date(at).getTime() + 10800000).toISOString().slice(0, 10);
export const shift = (d: string, n: number) =>
  new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10);
export const pretty = (s: string) =>
  new Date(s)
    .toLocaleDateString("ru-RU", { day: "numeric", month: "short", timeZone: "Europe/Moscow" })
    .replace(".", "");
export const time = (s: string) =>
  new Date(s).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" });
export const num = (id: number) => "№" + String(id).padStart(4, "0");
export const source = (d: RecordCase) =>
  d.damageReportId
    ? "Ущерб · акт " + num(d.damageReportId)
    : d.buyoutDealId
      ? "Выкуп " + num(d.buyoutDealId)
      : d.relatedRentalId
        ? "Аренда " + num(d.relatedRentalId)
        : TYPE_LABEL[d.type] + " · " + d.caseNumber;
export const caseTitle = (d: RecordCase) =>
  [source(d), d.damageReportId || d.buyoutDealId || d.relatedRentalId ? d.caseNumber : null]
    .filter(Boolean)
    .join(" · ");
export const reason = (d: RecordCase) => d.report?.note || d.comment || TYPE_LABEL[d.type];
export function schedule(d: RecordCase) {
  let left = isClosed(d.stage) ? 0 : d.remaining;
  const rows = d.plan
    .filter((p) => !p.paidAt)
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate) || a.n - b.n);
  const result = rows
    .map((p) => {
      const amount = Math.min(left, p.scheduledAmount);
      left -= amount;
      return { d, amount, planId: p.id as number | null, date: p.scheduledDate, label: `Взнос по графику` };
    })
    .filter((p) => p.amount > 0);
  if (left)
    result.push({
      d,
      amount: left,
      planId: null,
      date: d.paymentDueDate || "",
      label: d.paymentDueDate ? "Срок оплаты" : "Без графика",
    });
  return result;
}
export type PromiseResult = {
  status: "missed" | "kept" | "pending" | "changed" | "unknown";
  paid: number;
};
// Звонки и платежи идут от новых к старым по всему клиенту.
// Зафиксированный результат на конец обещанного дня не меняют более поздние платежи.
export function promiseHistory(calls: RecordCase["contacts"], payments: RecordCase["plan"], today: string) {
  const promises = calls.filter((c) => c.outcome === "promised");
  const results = new Map<RecordCase["contacts"][number], PromiseResult>();
  let nextCall = Infinity;
  for (const call of promises) {
    const start = Date.parse(call.createdAt);
    const date = call.promisedDate;
    const target = call.promisedAmount;
    if (!date || !target) {
      results.set(call, { status: "unknown", paid: 0 });
    } else {
      const end = Date.parse(shift(date, 1) + "T00:00:00+03:00");
      const until = Math.min(end, nextCall);
      let paid = 0;
      for (const payment of payments) {
        if (!payment.paidAt) continue;
        const at = Date.parse(payment.paidAt);
        if (at < start) break;
        if (at < until) paid += payment.paidAmount ?? 0;
      }
      const status =
        paid >= target ? "kept" : nextCall < end ? "changed" : date < today ? "missed" : "pending";
      results.set(call, { status, paid: Math.min(paid, target) });
    }
    nextCall = start;
  }
  const missed = [...results.values()].filter((r) => r.status === "missed").length;
  return { results, missed };
}
export function missedLabel(count: number) {
  const few = count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14);
  return "Нарушил срок " + count + (few ? " раза" : " раз");
}

export function accounts(items: RecordCase[], today = day()) {
  const groups = new Map<string, RecordCase[]>();
  for (const d of items) {
    const key = d.clientId ? "c" + d.clientId : "d" + d.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(d);
  }
  return [...groups]
    .map(([key, all]) => {
      const active = all.filter((d) => !isClosed(d.stage) && d.remaining > 0);
      const head = active[0] ?? all[0]!;
      const total = active.reduce((s, d) => s + d.remaining, 0);
      const plan = active
        .flatMap(schedule)
        .sort(
          (a, b) =>
            (a.date || "9999").localeCompare(b.date || "9999") ||
            Number(!!b.d.damageReportId) - Number(!!a.d.damageReportId),
        );
      const arrears = plan.filter((p) => p.date && p.date < today);
      const overdue = arrears.reduce((s, p) => s + p.amount, 0);
      const calls = all
        .flatMap((d) => d.contacts.map((c) => ({ ...c, d })))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
      const last = calls.find(
        (c) =>
          active.includes(c.d) ||
          c.createdAt >= active.reduce((min, d) => (min < d.createdAt ? min : d.createdAt), "9999"),
      );
      const paid = all
        .flatMap((d) => d.plan.filter((p) => p.paidAt).map((p) => ({ ...p, d })))
        .sort((a, b) => b.paidAt!.localeCompare(a.paidAt!));
      const groupsByReceipt = new Map<string | number, typeof paid>();
      for (const entry of paid) {
        const k = entry.receiptId ?? entry.id;
        const lines = groupsByReceipt.get(k) ?? [];
        lines.push(entry);
        groupsByReceipt.set(k, lines);
      }
      const receipts = [...groupsByReceipt.values()].map((lines) => {
        const amount = lines.reduce((s, p) => s + (p.paidAmount ?? 0), 0);
        const deposit = lines.reduce((n, p) => n + (p.depositSpent ?? 0), 0);
        const cash = lines.reduce(
          (s, p) =>
            s + (p.paidMethod === "cash" ? (p.paidAmount ?? 0) - (p.depositSpent ?? 0) : (p.cashAmount ?? 0)),
          0,
        );
        const transfer = amount - cash - deposit;
        const method =
          deposit === amount
            ? "С депозита"
            : cash === amount
              ? "Наличные"
              : transfer === amount
                ? "Перевод"
                : [
                    deposit ? "С депозита " + money(deposit) : "",
                    cash ? "Наличными " + money(cash) : "",
                    transfer ? "Переводом " + money(transfer) : "",
                  ]
                    .filter(Boolean)
                    .join(" · ");
        const breakdown = lines.map((p) => source(p.d) + " · " + money(p.paidAmount ?? 0)).join("\n");
        return { id: lines[0]!.id, at: lines[0]!.paidAt!, amount, method, breakdown, lines };
      });
      const since = paid
        .filter((p) => last && p.paidAt! >= last.createdAt)
        .reduce((s, p) => s + (p.paidAmount ?? 0), 0);
      const promiseLeft =
        last?.outcome === "promised"
          ? Math.min(total, Math.max(0, (last.promisedAmount ?? total + since) - since))
          : 0;
      const promise = promiseLeft ? last?.promisedDate : null;
      const when = last?.followUpAt;
      const follow = when && !since ? day(when) : null;
      const first = plan[0];
      const nextAmount = plan.filter((p) => p.date === first?.date).reduce((s, p) => s + p.amount, 0);
      const unplanned = plan.some((p) => !p.date);
      const due =
        promise ||
        follow ||
        (unplanned && (!first?.date || first.date > today) ? today : first?.date) ||
        today;
      const legal = active.some((d) => ["lawyer", "court", "police", "criminal_case"].includes(d.stage));
      const urgent = !!total && (due < today || (!follow && !promise && !!overdue));
      const action = !total
        ? "Дело закрыто"
        : promise
          ? "Проверить обещание"
          : follow
            ? "Перезвонить"
            : legal || arrears.length >= 3
              ? "Обсудить с юристом"
              : overdue
                ? "Позвонить клиенту"
                : unplanned
                  ? "Согласовать срок"
                  : first?.date
                    ? "Проверить оплату"
                    : "Согласовать срок";
      const hint = !total
        ? "Открытых долгов нет"
        : promise
          ? since
            ? `Обещал к ${pretty(promise)} · осталось ${money(promiseLeft)}`
            : `Обещал ${money(promiseLeft)} к ${pretty(promise)}`
          : follow && when
            ? `Перезвонить · ${pretty(follow)}, ${time(when)}`
            : overdue
              ? `Просрочено ${money(overdue)} с ${pretty(arrears[0]!.date)}`
              : unplanned
                ? "Уточните срок оплаты по делу без графика"
                : first?.date
                  ? `${pretty(first.date)} · ${money(nextAmount)}`
                  : "Срок оплаты не назначен";
      const handled =
        !!total &&
        ((last && day(last.createdAt) === today && due > today) ||
          (!urgent && paid.some((p) => day(p.paidAt!) === today) && due > today));
      return {
        key,
        head,
        all,
        active,
        total,
        plan,
        overdue,
        calls,
        promises: promiseHistory(calls, paid, today),
        paid,
        receipts,
        due,
        promise: promise
          ? {
              date: promise,
              amount: promiseLeft,
              original: last?.promisedAmount ?? null,
              paid: since,
              missed: promise < today,
            }
          : null,
        callback: follow && when ? when : null,
        action,
        hint,
        urgent,
        handled,
        legal,
        owner: active.find((d) => d.assignedUserId)?.assignedUserId ?? head.createdByUserId,
        name: head.clientName || head.externalName || head.caseNumber,
        phone: head.clientPhone || head.externalPhone,
      };
    })
    .sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.due.localeCompare(b.due) || b.total - a.total);
}
export type Account = ReturnType<typeof accounts>[number];

// Один и тот же срез питает сумму, график, историю, документы и формы операций.
export function accountScope(account: Account, id?: number, today = day()) {
  const target =
    id != null
      ? account.all.find((d) => d.id === id)
      : account.active.length === 1
        ? account.active[0]
        : undefined;
  return target ? accounts([target], today)[0]! : account;
}
export function allocate(a: Account, amount: number) {
  const shares: Record<number, number> = {};
  for (const p of a.plan) {
    const take = Math.min(amount, p.amount);
    shares[p.d.id] = (shares[p.d.id] ?? 0) + take;
    amount -= take;
  }
  return shares;
}
