/** Целые рубли. Разрешаем пробелы только между группами тысяч. */
export function parseWholeRubles(raw: string, limit = 2_147_483_647) {
  const text = raw.trim();
  if (!text) return { value: null, error: null };
  if (!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)$/.test(text)) {
    return { value: null, error: "Укажите целую сумму в рублях без знака и копеек" };
  }
  const value = Number(text.replace(/\s/g, ""));
  if (value > limit) {
    return { value: null, error: `Максимальная сумма — ${limit.toLocaleString("ru-RU")} ₽` };
  }
  return { value, error: null };
}
