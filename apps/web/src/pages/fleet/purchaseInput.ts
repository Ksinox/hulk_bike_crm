/** Целые рубли. Разрешаем пробелы только между группами тысяч. */
export function parsePurchaseInput(raw: string) {
  const text = raw.trim();
  if (!text) return { value: null, error: null };
  if (!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)$/.test(text)) {
    return { value: null, error: "Укажите целую сумму в рублях без знака и копеек" };
  }
  const value = Number(text.replace(/\s/g, ""));
  if (value > 100_000_000) {
    return { value: null, error: "Цена закупа не может превышать 100 000 000 ₽" };
  }
  return { value, error: null };
}
