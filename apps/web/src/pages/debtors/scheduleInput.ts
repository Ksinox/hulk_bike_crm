export type ScheduleMode = "by_amount" | "by_count";

const fmt = (n: number) => n.toLocaleString("ru-RU");

export function scheduleInput(mode: ScheduleMode, raw: string, remaining: number) {
  const amount = mode === "by_amount";
  const min = amount ? Math.ceil(remaining / 120) : 1;
  const max = amount ? remaining : Math.min(60, remaining);
  const text = raw.trim();
  const validFormat = amount
    ? /^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[ \u00a0\u202f]*₽)?$/.test(text)
    : /^\d+$/.test(text);
  // Нельзя удалять произвольные символы: «-500» и «1,50» меняют смысл.
  const value = validFormat ? Number(text.replace(/[ \u00a0\u202f₽]/g, "")) : NaN;
  let error = "";
  if (remaining <= 0) error = "Долг уже погашен";
  else if (text) {
    if (!validFormat) error = amount ? "Введите сумму в целых рублях" : "Введите целое число платежей";
    else if (value > max) error = amount
      ? 'Взнос больше остатка долга. Максимум — ' + fmt(max) + ' ₽'
      : 'Допустимое количество платежей — от 1 до ' + max;
    else if (value < min) error = amount && min > 1
      ? 'Минимум ' + fmt(min) + ' ₽, чтобы уложиться в 120 платежей'
      : amount ? "Минимальный взнос — 1 ₽" : "Нужен хотя бы один платёж";
  }
  return { min, max, error, value: error || !text ? null : value };
}
