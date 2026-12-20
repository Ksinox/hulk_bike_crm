import type { DamageSettlement } from "../db/schema.js";

/** В экземпляре клиента — расчёт. Внутренние пояснения и имена согласовавших остаются в журнале. */
export function settlementRows(settlement?: DamageSettlement | null) {
  if (!settlement) return "";
  const day = new Date(settlement.agreedAt).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" });
  return `<tr><td colspan="4" style="text-align:right">Сумма по позициям</td>
      <td class="num">${settlement.originalTotal.toLocaleString("ru-RU")} ₽</td></tr>
    <tr><td colspan="4" style="text-align:right">Снижение по договорённости от ${day}</td>
      <td class="num">−${settlement.discount.toLocaleString("ru-RU")} ₽</td></tr>`;
}
