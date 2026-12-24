export const rules = [
  ["Возвраты клиентам", "rental_change_cash", "Выдать сдачу за неполные сутки"],
  ["Возвраты клиентам", "period_refund", "Вернуть разницу при изменении периода"],
  ["Возвраты клиентам", "equipment_cash", "Вернуть деньги за экипировку"],
  ["Возвраты клиентам", "early_cash", "Вернуть деньги при досрочной сдаче"],
  ["Возвраты клиентам", "swap_cash", "Выдать разницу за замену скутера"],
  ["Возвраты клиентам", "wallet_payout", "Выдать средства с депозита"],
  ["Паркинг", "parking_set", "Поставить на паркинг"],
  ["Аренда", "damage_settlement", "Снизить сумму ущерба или удалить акт"],
  ["Паркинг", "parking_paid", "Принять оплату"],
  ["Паркинг", "parking_edit", "Изменить платёж"],
  ["Паркинг", "parking_ended", "Завершить досрочно"],
  ["Паркинг", "parking_forgiven", "Сделать паркинг бесплатным"],
  ["Паркинг", "parking_deleted", "Отменить паркинг"],
  ["Паркинг", "parking_rollback", "Отменить операцию паркинга"],
  ["Долги и штрафы", "debt_forgive", "Уменьшить долг за аренду с сохранением или снижением штрафа"],
  ["Долги и штрафы", "fine_forgive", "Списать только штраф"],
  ["Долги и штрафы", "debt_adjust", "Увеличить долг или штраф, изменить пеню"],
  ["Долги и штрафы", "debtor_close", "Закрыть дело без полной оплаты"],
  ["Долги и штрафы", "debtor_remove", "Удалить дело должника"],
  ["Продажи", "sales_profit_reveal", "Открыть скрытые показатели во вкладке"],
  ["Финансы", "finance_edit", "Изменить приход или расход"],
  ["Продажи", "urgent_investment_remove", "Удалить или уменьшить вложение в срочный выкуп"],
  ["Финансы", "finance_delete", "Удалить одну или несколько операций"],
  ["Аренда", "rental_delete", "Удалить аренду"],
  ["Аренда", "payment_edit", "Изменить платёж за аренду"],
  ["Аренда", "rollback_late", "Отменить давнюю операцию"],
  ["Аренда с выкупом", "buyout_markups", "Изменить наценки"],
  ["Аренда с выкупом", "buyout_settle", "Снизить наценку по сроку выкупа"],
  ["Аренда с выкупом", "buyout_agreed", "Закрыть выкуп по договорённости"],
  ["Аренда с выкупом", "buyout_custom", "Назначить произвольный тариф"],
  ["Скутеры", "scooter_status_change", "Сменить статус"],
  ["Скутеры", "scooter_remove", "Снять с учёта"],
  ["Скутеры", "scooter_purge", "Удалить безвозвратно"],
  ["Скутеры", "scooter_identity_change", "Изменить идентификационные данные"],
] as const;

export function overrides(stored: Record<string, boolean>) {
  return Object.fromEntries(rules.flatMap(([, k]) => typeof stored["approval."+k] === "boolean"
    ? [[k, stored["approval."+k]]] : [])) as Record<string,boolean>;
}

export function mergeRules(stored: Record<string, boolean>, changes?: Record<string, boolean|null>) {
  const result = {...stored};
  for (const [, k] of rules) {
    const value = changes?.[k];
    if (value === null) delete result["approval."+k];
    else if (typeof value === "boolean") result["approval."+k] = value;
  }
  return result;
}
