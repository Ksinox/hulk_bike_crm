import { installmentPlan, planAmounts } from "./buyoutPlan.js";
import { moscowDay } from "./buyoutSettlement.js";

/**
 * Расчёты «аренды с выкупом» (01.09).
 *
 * Правила заказчика:
 *   • стоимость техники увеличивается на наценку за срок: 1 мес +10 000,
 *     2 мес +20 000, 3 мес +30 000, 4 мес +35 000, 5 мес +40 000,
 *     6 мес +45 000. Справочник меняется с ключом директора;
 *   • клиент вносит первоначальный взнос, остаток гасится равными
 *     платежами — раз в месяц или раз в неделю;
 *   • копейки не размазываем: все платежи одинаковые, а разницу
 *     округления добирает ПОСЛЕДНИЙ платёж. Так в графике нет «1 233,33»,
 *     и сумма графика точно равна остатку.
 */

export const DEFAULT_MARKUPS: Record<number, number> = {
  1: 10_000,
  2: 20_000,
  3: 30_000,
  4: 35_000,
  5: 40_000,
  6: 45_000,
};

export type BuyoutPeriod = "month" | "week";

export type BuyoutTerms = {
  scooterPrice: number;
  termMonths: number;
  markup: number;
  total: number;
  downPayment: number;
  financed: number;
  period: BuyoutPeriod;
  paymentAmount: number;
  paymentsCount: number;
};

/** Сколько платежей в сделке: помесячно — по числу месяцев, понедельно — 4 в месяц. */
export function paymentsCount(termMonths: number, period: BuyoutPeriod): number {
  return period === "week" ? termMonths * 4 : termMonths;
}

export function computeTerms(input: {
  scooterPrice: number;
  termMonths: number;
  downPayment: number;
  period: BuyoutPeriod;
  markups?: Record<number, number>;
}): BuyoutTerms {
  const markups = input.markups ?? DEFAULT_MARKUPS;
  const term = Math.max(1, Math.round(input.termMonths));
  const markup = markups[term] ?? 0;
  const total = Math.max(0, Math.round(input.scooterPrice)) + markup;
  const down = Math.min(Math.max(0, Math.round(input.downPayment)), total);
  const financed = total - down;
  const amounts = planAmounts(financed, term, input.period);
  return {
    scooterPrice: Math.round(input.scooterPrice),
    termMonths: term,
    markup,
    total,
    downPayment: down,
    financed,
    period: input.period,
    paymentAmount: amounts[0] ?? 0,
    paymentsCount: amounts.length,
  };
}

export type ScheduleRow = { seq: number; dueDate: string; amount: number };

export function buildSchedule(terms: BuyoutTerms, startDate: string): ScheduleRow[] {
  return installmentPlan(terms.financed, terms.termMonths, terms.period, startDate);
}

/**
 * Разносит платёж по графику: гасим ближайшие непогашенные строки.
 * Возвращает, что записать в каждую строку и сколько денег осталось
 * неразнесённым (переплата — она уходит в «досрочно»).
 */
export function applyPayment(
  rows: { id: number; amount: number; paidAmount: number }[],
  amount: number,
): { updates: { id: number; paidAmount: number; closed: boolean }[]; rest: number } {
  let left = Math.max(0, Math.round(amount));
  const updates: { id: number; paidAmount: number; closed: boolean }[] = [];
  for (const r of rows) {
    if (left <= 0) break;
    const need = r.amount - r.paidAmount;
    if (need <= 0) continue;
    const take = Math.min(need, left);
    left -= take;
    updates.push({
      id: r.id,
      paidAmount: r.paidAmount + take,
      closed: r.paidAmount + take >= r.amount,
    });
  }
  return { updates, rest: left };
}

export type BuyoutProgress = {
  /** Сколько всего должен по графику. */
  due: number;
  /** Сколько внесено по графику. */
  paid: number;
  /** Остаток к выплате. */
  left: number;
  /** Процент погашения (с учётом первоначального взноса). */
  percent: number;
  /** Сколько платежей закрыто и сколько осталось. */
  paidCount: number;
  leftCount: number;
  /** Просроченные строки и сумма просрочки. */
  overdueCount: number;
  overdueAmount: number;
  /** Дней просрочки по самой старой неоплаченной строке. */
  overdueDays: number;
  /** Ближайший платёж. */
  nextDue: { date: string; amount: number } | null;
};

export function computeProgress(
  deal: { downPayment: number; total: number; earlySettlement?: { finalTotal: number } | null },
  rows: { dueDate: string; amount: number; paidAmount: number }[],
  today = new Date(),
): BuyoutProgress {
  const t = new Date(moscowDay(today));
  let due = 0;
  let paid = 0;
  let paidCount = 0;
  let leftCount = 0;
  let overdueCount = 0;
  let overdueAmount = 0;
  let overdueDays = 0;
  let nextDue: { date: string; amount: number } | null = null;

  for (const r of rows) {
    due += r.amount;
    paid += Math.min(r.paidAmount, r.amount);
    const closed = r.paidAmount >= r.amount;
    if (closed) {
      paidCount++;
      continue;
    }
    leftCount++;
    const d = new Date(r.dueDate);
    if (d.getTime() < t.getTime()) {
      overdueCount++;
      overdueAmount += r.amount - r.paidAmount;
      const days = Math.round((t.getTime() - d.getTime()) / 86_400_000);
      if (days > overdueDays) overdueDays = days;
    } else if (!nextDue) {
      nextDue = { date: r.dueDate, amount: r.amount - r.paidAmount };
    }
  }

  const totalPaid = paid + deal.downPayment;
  const total = deal.earlySettlement?.finalTotal ?? deal.total;
  return {
    due,
    paid,
    left: Math.max(0, due - paid),
    percent:
      total > 0 ? Math.min(due === paid ? 100 : 99, Math.round((totalPaid / total) * 100)) : (due === paid ? 100 : 0),
    paidCount,
    leftCount,
    overdueCount,
    overdueAmount,
    overdueDays,
    nextDue,
  };
}

/**
 * Платёжная дисциплина клиента — для рейтинга.
 * Считаем по закрытым строкам: вовремя ли пришли деньги.
 */
export function computeDiscipline(
  rows: { dueDate: string; paidAmount: number; amount: number; paidAt: Date | null }[],
): { onTime: number; late: number; avgLateDays: number; score: number } {
  let onTime = 0;
  let late = 0;
  let lateDaysSum = 0;
  for (const r of rows) {
    if (r.paidAmount < r.amount || !r.paidAt) continue;
    const days = (Date.parse(moscowDay(r.paidAt)) - Date.parse(r.dueDate)) / 86_400_000;
    if (days <= 0) onTime++;
    else {
      late++;
      lateDaysSum += days;
    }
  }
  const total = onTime + late;
  return {
    onTime,
    late,
    avgLateDays: late > 0 ? Math.round(lateDaysSum / late) : 0,
    // 100 — платит идеально; каждая просрочка снижает, длинные — сильнее.
    score:
      total === 0
        ? 100
        : Math.max(
            0,
            Math.round(
              (onTime / total) * 100 - Math.min(30, (lateDaysSum / total) * 2),
            ),
          ),
  };
}
