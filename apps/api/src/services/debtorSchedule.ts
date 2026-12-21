/**
 * v0.8 — Конструктор графика платежей.
 *
 * Когда дело переходит в стадию payment_schedule, оператор задаёт:
 *  - totalAmount   (сумма к взысканию)
 *  - count         (количество платежей)
 *  - startDate     (когда первый платёж)
 *  - frequency     ('weekly' | 'biweekly' | 'monthly')
 *
 * Функция распределяет сумму по N платежам. Если сумма не делится
 * нацело — остаток ложится на ПОСЛЕДНИЙ платёж (так клиент платит
 * ровные суммы и только финальный — «доплата хвоста»).
 */

export type ScheduleFrequency = "daily" | "every3" | "weekly" | "biweekly" | "monthly";

export type ScheduledPayment = {
  /** Порядковый номер 1..N. */
  n: number;
  /** Дата платежа (Date в локальной TZ, время 00:00). */
  date: Date;
  /** Сумма этого платежа в ₽. */
  amount: number;
};

export type ScheduleParams = {
  totalAmount: number;
  count: number;
  startDate: Date;
  frequency: ScheduleFrequency;
};

/** Прибавить к дате период согласно frequency. */
export function addPeriod(d: Date, periods: number, freq: ScheduleFrequency): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  if (freq === "daily") {
    out.setDate(out.getDate() + periods);
  } else if (freq === "every3") {
    out.setDate(out.getDate() + periods * 3);
  } else if (freq === "weekly") {
    out.setDate(out.getDate() + periods * 7);
  } else if (freq === "biweekly") {
    out.setDate(out.getDate() + periods * 14);
  } else {
    // Всегда от даты первого взноса: 31 января → 28 февраля → 31 марта.
    out.setMonth(out.getMonth() + periods, 1);
    const last = new Date(out.getFullYear(), out.getMonth() + 1, 0).getDate();
    out.setDate(Math.min(last, d.getDate()));
  }
  if (!Number.isFinite(out.getTime()) || out.getFullYear() < 1000 || out.getFullYear() > 9999) {
    throw new Error("Проверьте даты графика. Год каждого взноса должен состоять из четырёх цифр");
  }
  return out;
}

/** Построить график. Бросает Error при некорректных параметрах. */
export function buildSchedule(params: ScheduleParams): ScheduledPayment[] {
  const { totalAmount, count, startDate, frequency } = params;
  if (!Number.isSafeInteger(totalAmount) || totalAmount <= 0) {
    throw new Error("totalAmount must be a positive number");
  }
  if (!Number.isInteger(count) || count < 1 || count > 60) {
    throw new Error("Укажите от 1 до 60 платежей");
  }
  if (count > totalAmount) throw new Error("Каждый взнос должен быть не меньше 1 ₽");
  const base = Math.floor(totalAmount / count);
  const remainder = totalAmount - base * count;
  return Array.from({ length: count }, (_, i) => ({
    n: i + 1,
    date: addPeriod(startDate, i, frequency),
    amount: base + (i === count - 1 ? remainder : 0),
  }));
}

/**
 * Построить график по «комфортной сумме платежа»: клиент платит ровно
 * `perPayment` каждый период, последний платёж — остаток (≤ perPayment).
 * Пример: 1600 ₽ по 500 → [500, 500, 500, 100]. Так клиент платит
 * привычную сумму, а хвост закрывается меньшим финальным платежом.
 */
export function buildScheduleByAmount(params: {
  totalAmount: number;
  perPayment: number;
  startDate: Date;
  frequency: ScheduleFrequency;
}): ScheduledPayment[] {
  const { totalAmount, perPayment, startDate, frequency } = params;
  if (!Number.isSafeInteger(totalAmount) || totalAmount <= 0) {
    throw new Error("totalAmount must be a positive number");
  }
  if (!Number.isSafeInteger(perPayment) || perPayment <= 0) {
    throw new Error("Укажите целую сумму от 1 ₽");
  }
  if (perPayment > totalAmount) {
    throw new Error(`Взнос превышает сумму графика. Максимум — ${totalAmount.toLocaleString("ru-RU")} ₽`);
  }
  const count = Math.ceil(totalAmount / perPayment);
  if (count > 120) {
    throw new Error("слишком много платежей — увеличьте сумму платежа");
  }
  const out: ScheduledPayment[] = [];
  let left = totalAmount;
  for (let i = 0; i < count; i++) {
    const amount = Math.min(perPayment, left);
    out.push({ n: i + 1, date: addPeriod(startDate, i, frequency), amount });
    left -= amount;
  }
  return out;
}

type PaidLike = {
  paidAt: Date | string | null;
  paidAmount?: number | null;
};

/**
 * Сумма уже зачисленных платежей (paidAmount). Используется в UI:
 *  «погашено 36 000 / 90 000 ₽».
 */
export function paidSoFar(payments: PaidLike[]): number {
  return payments
    .filter((p) => p.paidAt)
    .reduce((s, p) => s + (p.paidAmount ?? 0), 0);
}

export function progressPercent(totalAmount: number, paidAmount: number): number {
  if (totalAmount <= 0) return 0;
  return Math.min(100, Math.round((paidAmount / totalAmount) * 100));
}

/** Полностью закрыто (paid >= total) — критерий авто-закрытия дела. */
export function isFullyPaid(totalAmount: number, payments: PaidLike[]): boolean {
  return paidSoFar(payments) >= totalAmount;
}
