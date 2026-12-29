/**
 * Пункт 1 — «Ключ директора», клиентское ядро.
 *
 * Бэкенд отвечает 428 { error: 'director_key_required', action } на
 * защищённые действия. api-клиент перехватывает это, вызывает гейт
 * (модальное окно), получает заголовок подтверждения и повторяет запрос.
 * Благодаря перехвату НИ ОДИН вызов защищённого действия менять не нужно.
 *
 * Окно показывает «краткий отчёт операции». Базовое название берётся из
 * ACTION_META, а вызывающий код может обогатить его деталями через
 * setNextApprovalContext(...) прямо перед мутацией (что за аренда, суммы).
 */

/**
 * 22.10: сводка операции, которую собрал СЕРВЕР (что за объект, было → стало).
 * Приходит в 428 вместе с подписанным билетом; билет уходит директору.
 */
export type BriefFact = { label: string; value?: string; from?: string; to?: string };
export type ApprovalBrief = { summary: string; facts: BriefFact[] };

export type ApprovalContext = {
  /** Человекочитаемо: что произойдёт (одна строка). */
  summary?: string;
  /** Детали: на что повлияет (строки списком). */
  details?: string[];
};

export const ACTION_META: Record<
  string,
  { title: string; generic: string; warn?: string }
> = {
  price_item_write: { title: "Изменение прейскуранта", generic: "Новая цена будет применяться при выборе позиции в следующих документах." },
  rental_balance_correction: { title:"Корректировка долга и штрафа", generic:"Изменится остаток по аренде." },
  debt_adjust: { title: "Корректировка долга", generic: "Изменится сумма к оплате." },
  fine_forgive: { title: "Списание штрафа", generic: "Уменьшится штраф за просрочку." },
  debt_forgive: { title: "Списание долга", generic: "Изменятся долг и срок аренды." },
  finance_edit: { title: "Изменить операцию", generic: "Изменится запись в финансах." },
  urgent_investment_remove: { title: "Изменить вложения", generic: "После удаления или уменьшения вложений изменятся себестоимость и прибыль." },
  finance_delete: { title: "Удалить операции", generic: "Операции перестанут учитываться в финансах." },
  buyout_agreed: { title: "Выкуп по договорённости", generic: "Принять согласованную сумму и закрыть выкуп без остатка." },
  buyout_settle: { title: "Досрочный выкуп", generic: "Снизить наценку и закрыть сделку." },
  buyout_custom: { title: "Произвольный тариф", generic: "Индивидуальный срок и цена аренды с выкупом." },
  parking_edit: { title: "Изменить платёж за паркинг", generic: "Изменятся данные оплаты паркинга." },
  parking_set: { title: "Поставить на паркинг", generic: "Аренда приостановится на выбранные дни." },
  rental_change_cash: {title:"Выдать сдачу клиенту", generic:"Проверьте сумму и способ расчёта."},
  period_refund: {title:"Возврат при изменении периода", generic:"Сумма оплаченной аренды уменьшится."},
  damage_settlement: {title:"Снижение суммы ущерба", generic:"Согласованная сумма уменьшит долг по акту."},
  equipment_cash: {title:"Возврат за экипировку", generic:"Клиент получит разницу за оставшиеся дни."},
  early_cash: {title:"Возврат за оставшиеся дни", generic:"Клиент получит деньги при сдаче."},
  swap_cash: {title:"Вернуть разницу при замене", generic:"Выдать разницу за новый тариф наличными."},
  wallet_payout: {title:"Выдать деньги с депозита", generic:"Доступный остаток клиента уменьшится."},
  parking_paid: { title: "Оплатить паркинг", generic: "Изменится сумма долга за паркинг." },
  parking_ended: { title: "Завершить паркинг", generic: "Период и стоимость паркинга будут пересчитаны." },
  parking_forgiven: { title: "Стоимость паркинга", generic: "Изменится плата за паркинг. Срок аренды сохранится." },
  parking_deleted: { title: "Отменить паркинг", generic: "Срок возврата будет пересчитан." },
  parking_rollback: { title: "Отменить операцию паркинга", generic: "Будет восстановлено предыдущее состояние." },
  rental_delete: {
    title: "Удаление аренды",
    generic: "Аренда будет удалена (перенесена в архив).",
    warn: "Действие затрагивает историю и выручку.",
  },
  scooter_status_change: {
    title: "Перенос техники в другую категорию",
    generic: "Скутер будет переведён в другую категорию парка.",
  },
  // 22.10 (обходы ключа): принятые деньги и поздние откаты.
  payment_edit: {
    title: "Изменение принятого платежа",
    generic: "У уже принятого платежа меняется сумма или снимается отметка «оплачен».",
    warn: "Действие меняет выручку — запись останется в журнале.",
  },
  rollback_late: {
    title: "Отмена операции",
    generic: "Прошло больше 10 минут — отменить операцию можно только с ключом директора.",
    warn: "Отмена убирает деньги или аренду из учёта.",
  },
  scooter_remove: {
    title: "Скутер покидает парк",
    generic: "Скутер будет убран из парка (в архив).",
    warn: "Общее количество техники в парке уменьшится.",
  },
  // Правка 2.2 (26.08): идентификаторы техники завязаны на договоры и
  // акты — их смена только с ключом.
  // 06.09 (п.11): прибыль и закуп в «Продажах» — только директору.
  sales_profit_reveal: {
    title: "Показать прибыль и закупочную стоимость",
    generic: "Цифры прибыли и закупа станут видны в этом окне браузера.",
  },
  // 23.10: «Должники» — закрыть без денег / убрать из списка.
  debtor_close: {
    title: "Закрыть дело в «Должниках» без оплаты",
    generic: "Дело закрывается без денег (мировая, списание, суд или вернули имущество).",
    warn: "Долг по делу перестанет числиться за клиентом.",
  },
  debtor_remove: {
    title: "Убрать из «Должников»",
    generic: "Дело уходит из списка должников с указанной причиной.",
    warn: "Долг по делу перестанет числиться за клиентом.",
  },
  scooter_identity_change: {
    title: "Изменение номера рамы / двигателя",
    generic: "У существующей техники меняется идентификатор (VIN, рама или двигатель).",
    warn: "Номер подставляется в договоры и акты — проверьте, что это не ошибка.",
  },
};

/** Контекст ближайшего защищённого действия (ставится перед мутацией). */
let nextContext: ApprovalContext | null = null;
export function setNextApprovalContext(ctx: ApprovalContext | null) {
  nextContext = ctx;
}
export function takeApprovalContext(): ApprovalContext | null {
  const c = nextContext;
  nextContext = null;
  return c;
}

/** Обработчик-гейт: рендерится провайдером в App, возвращает значение
 *  заголовка `x-director-approval` или null (оператор отменил). */
export type GateHandler = (args: {
  action: string;
  context: ApprovalContext | null;
  brief: ApprovalBrief | null;
  ticket: string | null;
}) => Promise<string | null>;

let handler: GateHandler | null = null;
export function setDirectorGateHandler(h: GateHandler | null) {
  handler = h;
}

export async function acquireDirectorApproval(
  action: string,
  server: { brief: ApprovalBrief | null; ticket: string | null } = { brief: null, ticket: null },
): Promise<string | null> {
  if (!handler) return null;
  return handler({ action, context: takeApprovalContext(), ...server });
}

export const detailedApproval = (action: string) => action.startsWith("parking_") ||
  ["price_item_write","rental_balance_correction","debt_adjust","damage_settlement","equipment_cash","period_refund","rental_change_cash","early_cash","swap_cash","wallet_payout","fine_forgive", "debt_forgive", "finance_edit", "finance_delete", "urgent_investment_remove", "buyout_custom", "buyout_settle", "buyout_agreed"].includes(action);
