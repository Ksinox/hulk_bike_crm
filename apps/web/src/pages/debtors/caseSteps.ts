import type { DebtType, Stage, DebtorDetail } from "@/lib/debtors/types";
import { isClosed, ruDate, needsPaymentCheck, isAwaitingPayment } from "@/lib/debtors/types";
import { day, money } from "./account";

// Локальная копия логики state machine для UI (зеркало бэка).
// Зеркало TRANSITIONS бэка (для отрисовки кнопок). closed_paid здесь НЕ
// перечисляем — закрытие «оплачено» происходит авто при полном погашении
// или кнопкой «Закрыть — долг погашен» (см. primaryAction). Прочие закрытия
// (recovered/settled/court/written_off) — управленческие, без денег.
export const NEXT_TRANSITIONS: Record<
  DebtType,
  Partial<Record<Stage, { to: Stage; label: string; primary?: boolean }[]>>
> = {
  dtp_guilty: {
    created: [
      { to: "pretrial", label: "Начать досудебное урегулирование", primary: true },
      { to: "closed_settled", label: "Мировое соглашение" },
      { to: "closed_written_off", label: "Списать долг" },
    ],
    pretrial: [
      { to: "payment_schedule", label: "Признал — график", primary: true },
      { to: "lawyer", label: "Не признал — юристу" },
      { to: "closed_settled", label: "Мировая" },
      { to: "closed_written_off", label: "Списать" },
    ],
    lawyer: [
      { to: "payment_schedule", label: "Юрист убедил — график", primary: true },
      { to: "court", label: "В суд" },
      { to: "closed_settled", label: "Мировая" },
      { to: "closed_written_off", label: "Списать" },
    ],
    payment_schedule: [
      { to: "lawyer", label: "Перестал платить — юристу" },
      { to: "closed_written_off", label: "Списать остаток" },
    ],
    court: [
      { to: "closed_court", label: "Решение суда", primary: true },
      { to: "closed_settled", label: "Мировая" },
      { to: "closed_written_off", label: "Списать" },
    ],
  },
  dtp_victim: {
    created: [
      { to: "insurance_docs", label: "Документы в страховую", primary: true },
      { to: "closed_written_off", label: "Не обращаемся — закрыть" },
    ],
    insurance_docs: [
      { to: "insurance_eval", label: "Оценка назначена", primary: true },
      { to: "closed_written_off", label: "Отказ страховой — списать" },
    ],
    insurance_eval: [
      { to: "insurance_wait", label: "Оценка получена", primary: true },
      { to: "lawyer", label: "Спор со страховой — юристу" },
      { to: "closed_written_off", label: "Отказ — списать" },
    ],
    insurance_wait: [
      { to: "closed_paid", label: "Выплата получена", primary: true },
      { to: "lawyer", label: "Занизили — юристу" },
      { to: "closed_written_off", label: "Отказ — списать" },
    ],
    lawyer: [
      { to: "court", label: "В суд на страховую", primary: true },
      { to: "closed_settled", label: "Урегулировали — мировая" },
      { to: "closed_written_off", label: "Списать" },
    ],
    court: [
      { to: "closed_court", label: "Решение суда", primary: true },
      { to: "closed_settled", label: "Мировая" },
      { to: "closed_written_off", label: "Списать" },
    ],
  },
  damage: {
    created: [
      { to: "payment_schedule", label: "Создать график", primary: true },
      { to: "closed_settled", label: "Мировое соглашение" },
      { to: "closed_written_off", label: "Списать" },
    ],
    payment_schedule: [
      { to: "lawyer", label: "Нарушения — юристу" },
      { to: "closed_settled", label: "Мировая" },
      { to: "closed_written_off", label: "Списать остаток" },
    ],
    lawyer: [
      { to: "payment_schedule", label: "Возобновить график", primary: true },
      { to: "court", label: "В суд" },
      { to: "closed_settled", label: "Мировая" },
      { to: "closed_written_off", label: "Списать" },
    ],
    court: [
      { to: "closed_court", label: "Решение суда", primary: true },
      { to: "closed_settled", label: "Мировая" },
      { to: "closed_written_off", label: "Списать" },
    ],
  },
  theft: {
    created: [
      { to: "pretrial", label: "Связаться с клиентом", primary: true },
      { to: "closed_recovered", label: "Скутер вернулся" },
      { to: "police", label: "Заявление в полицию" },
      { to: "closed_written_off", label: "Списать (скутер потерян)" },
    ],
    pretrial: [
      { to: "payment_schedule", label: "Согласен выкупить — график", primary: true },
      { to: "closed_recovered", label: "Скутер вернулся" },
      { to: "police", label: "Не признал — полиция" },
      { to: "closed_written_off", label: "Списать" },
    ],
    payment_schedule: [
      { to: "closed_recovered", label: "Скутер вернулся — закрыть" },
      { to: "lawyer", label: "Перестал платить — юристу" },
      { to: "closed_written_off", label: "Списать остаток" },
    ],
    police: [
      { to: "criminal_case", label: "Уголовное дело возбуждено", primary: true },
      { to: "closed_recovered", label: "Скутер вернулся" },
      { to: "closed_settled", label: "Мировое соглашение" },
      { to: "closed_written_off", label: "Списать" },
    ],
    criminal_case: [
      { to: "closed_court", label: "Приговор", primary: true },
      { to: "closed_recovered", label: "Скутер вернулся" },
      { to: "closed_written_off", label: "Не нашли — списать" },
    ],
    lawyer: [
      { to: "payment_schedule", label: "Возобновить выкуп", primary: true },
      { to: "court", label: "В суд" },
      { to: "closed_recovered", label: "Скутер вернулся" },
      { to: "closed_written_off", label: "Списать" },
    ],
    court: [
      { to: "closed_court", label: "Решение суда", primary: true },
      { to: "closed_recovered", label: "Скутер вернулся" },
      { to: "closed_written_off", label: "Списать" },
    ],
  },
  // Выкуп ведётся как долг за аренду — заполняется ниже.
  buyout_overdue: {},
  rental_overdue: {
    created: [
      { to: "payment_schedule", label: "Создать график", primary: true },
      { to: "closed_settled", label: "Мировое соглашение" },
      { to: "closed_written_off", label: "Списать" },
    ],
    payment_schedule: [
      { to: "lawyer", label: "Нарушения — юристу" },
      { to: "closed_settled", label: "Мировая" },
      { to: "closed_written_off", label: "Списать остаток" },
    ],
    lawyer: [
      { to: "payment_schedule", label: "Возобновить", primary: true },
      { to: "court", label: "В суд" },
      { to: "closed_settled", label: "Мировая" },
      { to: "closed_written_off", label: "Списать" },
    ],
    court: [
      { to: "closed_court", label: "Решение суда", primary: true },
      { to: "closed_settled", label: "Мировая" },
      { to: "closed_written_off", label: "Списать" },
    ],
  },
};

NEXT_TRANSITIONS.buyout_overdue = NEXT_TRANSITIONS.rental_overdue;

export function casePlan(d: DebtorDetail, today = day()) {
  const closed = isClosed(d.stage);
  const remaining = closed ? 0 : (d.remaining ?? Math.max(0, d.totalAmount - d.paid));
  // Как в paymentsForTotals на сервере, после снижения суммы акта берём
  // ближайшие взносы только в пределах актуального остатка.
  let left = remaining;
  const due = d.payments
    .filter((p) => !p.paidAt && p.scheduledAmount > 0)
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate) || a.n - b.n)
    .flatMap((p) => {
      const scheduledAmount = Math.min(left, p.scheduledAmount);
      left -= scheduledAmount;
      if (!scheduledAmount) return [];
      return [scheduledAmount === p.scheduledAmount ? p : { ...p, scheduledAmount }];
    });
  const receipts = d.payments.filter((p) => !!p.paidAt).sort((a, b) => b.paidAt!.localeCompare(a.paidAt!));
  const next = due[0],
    call = d.calls[0];
  const steps = closed ? [] : (NEXT_TRANSITIONS[d.type]?.[d.stage] ?? []);
  const hasDeadline = !!d.paymentDueDate && left > 0;
  const canSchedule =
    remaining > 0 && (d.stage === "payment_schedule" || steps.some((t) => t.to === "payment_schedule"));
  const actions = steps.filter((t) => t.to !== "payment_schedule");
  const promise =
    call?.outcome === "promised" && call.promisedDate && !receipts.some((p) => p.paidAt! >= call.createdAt)
      ? call.promisedDate
      : null;
  const missed = promise && promise < today;
  const title = closed
    ? "Дело закрыто"
    : hasDeadline && needsPaymentCheck(d, today)
      ? "Проверить оплату"
      : missed
        ? "Уточнить оплату"
        : d.overdueAmount > 0
          ? "Связаться с клиентом"
          : promise
            ? "Клиент обещал оплатить"
            : hasDeadline && isAwaitingPayment(d, today)
              ? "Ждём оплату по акту"
              : next
                ? next.scheduledDate === today
                  ? "Взнос сегодня"
                  : "Ближайший взнос"
                : d.stage === "lawyer"
                  ? "Уточнить у юриста"
                  : d.type === "dtp_victim"
                    ? "Проверить этап страхования"
                    : canSchedule
                      ? "Согласовать оплату"
                      : "Выбрать следующий этап";
  const detail = closed
    ? d.closedReason || (d.closedAt ? ruDate(d.closedAt) : "")
    : hasDeadline && needsPaymentCheck(d, today)
      ? "Срок по акту истёк " + ruDate(d.paymentDueDate)
      : missed
        ? "Обещание на " + ruDate(promise) + " прошло. Поступлений после звонка нет."
        : d.overdueAmount > 0
          ? "Просрочено " + money(d.overdueAmount) + (d.overdueDays ? " · " + d.overdueDays + " дн." : "")
          : promise
            ? (call.promisedAmount ? money(call.promisedAmount) + " · " : "") + "до " + ruDate(promise)
            : hasDeadline && isAwaitingPayment(d, today)
              ? "До " + ruDate(d.paymentDueDate)
              : next
                ? money(next.scheduledAmount) + " · " + ruDate(next.scheduledDate)
                : d.lawyerName ||
                  d.insuranceCompany ||
                  (call
                    ? {
                        answered: "Ответил",
                        no_answer: "Не дозвонились",
                        refused: "Отказался платить",
                        promised: "Обещал оплатить",
                      }[call.outcome] +
                      " · " +
                      ruDate(call.createdAt)
                    : "Звонков пока не было");
  return {
    promise,
    hasDeadline,
    closed,
    remaining,
    due,
    receipts,
    next,
    actions,
    canSchedule,
    title,
    detail,
    attention: !closed && !!(missed || d.overdueAmount > 0 || (hasDeadline && needsPaymentCheck(d, today))),
  };
}
