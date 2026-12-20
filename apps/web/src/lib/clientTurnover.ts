import type { ApiRental } from "./api/types";
import type { ApiPayment } from "./api/payments";

import { isCorrection, isSecurityCredit, rentalIncomeAmount } from "../../../api/src/services/rentalIncome";
export { isCorrection, isSecurityCredit, isRentalIncome, rentalIncomeAmount, isCashRefund } from "../../../api/src/services/rentalIncome";

const businessDay = (t: number) => Math.floor((t + 3 * 3600000) / 86400000);

export function rentalDays(r: ApiRental, now: number) {
  const start = Date.parse(r.startAt);
  const plan = Date.parse(r.endPlannedAt);
  const returned = Date.parse(r.endActualAt ?? "");
  if (r.status === "completed") {
    // Приёмка хранит выбранную дату в 12:00 МСК. Время выдачи не добавляет сутки.
    const end = Number.isFinite(returned) ? returned : plan;
    return Number.isFinite(start) && Number.isFinite(end)
      ? Math.max(1, businessDay(end) - businessDay(start)) : r.days;
  }
  // Для активного договора сохраняем оплаченный срок с учётом просрочки.
  return Number.isFinite(start) && Number.isFinite(plan)
    ? Math.max(1, Math.ceil((Math.max(now, plan) - start) / 86400000)) : r.days;
}

export function clientTurnover(rentals: ApiRental[], payments: ApiPayment[], now = Date.now()) {
  const byId = new Map(rentals.map(r => [r.id, {
    id:r.id, start:r.startAt, days:rentalDays(r,now), paid:0, fromDeposit:0, fromSecurity:0, refunded:0,
  }]));
  for (const p of payments) {
    const row = byId.get(p.rentalId);
    if (!row || !p.paid || p.excludedFromRevenue || p.type === "deposit" || isCorrection(p)) continue;
    const amount = rentalIncomeAmount(p);
    row.paid += amount;
    if (amount < 0) row.refunded -= amount;
    if (p.type === "deposit_forfeit") row.fromSecurity += amount;
    else if (p.method === "deposit" && p.type !== "refund" && !isSecurityCredit(p)) row.fromDeposit += p.amount;
  }
  const periods = Array.from(byId.values());
  return {
    periods,
    totalPaid: periods.reduce((s,r)=>s+r.paid,0),
    totalDays: periods.reduce((s,r)=>s+r.days,0),
  };
}
