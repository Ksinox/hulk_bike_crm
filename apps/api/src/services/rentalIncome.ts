// Общая формула отчётов CRM и серверных выписок. Возврат залога и перевод
// денег между договором и депозитом не меняют выручку. У выданной разницы
// знак минус только в отчётах, сами проводки сохраняют исходную сумму.
type Receipt = {
  type: string;
  method: string;
  paid: boolean;
  note?: string | null;
  excludedFromRevenue?: boolean;
};

export function isCorrection(p: Receipt) {
  return p.method === "deposit" && p.note?.startsWith("Списано: ошибочный долг по замене") === true;
}

// В прежнем оформлении акт и удержание отражали один зачёт двумя строками.
// В выручке учитывается удержание, в погашении акта — оплата по акту.
export function isSecurityCredit(p: Receipt) {
  return p.type === "deposit_forfeit" ||
    (p.type === "damage" && p.method === "deposit" && /^Оплата по акту(?: · частичное погашение долга |$)/.test(p.note?.trim() ?? ""));
}

export function isCashRefund(p: Receipt) {
  if (p.type !== "refund" || p.method === "deposit") return false;
  const note = p.note?.trim() ?? "";
  return note === "Возврат за неиспользованные дни аренды" ||
    note === "Коррекция периода · выдано клиенту" ||
    note === "Возврат разницы при замене скутера" ||
    (note.startsWith("Возврат за уменьшение экипировки") && note.endsWith("выдан клиенту"));
}

export function isRentalIncome(p: Receipt) {
  if (!p.paid || p.excludedFromRevenue || p.type === "deposit" || isCorrection(p)) return false;
  if (p.type === "refund") return isCashRefund(p);
  return p.method !== "deposit" || p.type === "deposit_forfeit";
}

export function rentalIncomeAmount(p: Receipt & { amount: number }) {
  if (!isRentalIncome(p)) return 0;
  return p.type === "refund" ? -p.amount : p.amount;
}
