import { localDay, overdueBill } from "./overdueBill.js";
import { allocateFunds, type Funding } from "./rentalDeposit.js";

// Все части одной квитанции оплачивают один и тот же срок. Вычисляем сдвиг
// один раз и только затем делим поступление между кассами и депозитом.
export function planOverdueReceipt(
  rental: Parameters<typeof overdueBill>[0],
  entries: Parameters<typeof overdueBill>[1],
  paidAt: Date,
  funding: Funding,
) {
  const paidOn = localDay(paidAt);
  const bill = overdueBill(rental, entries, paidOn);
  const received = funding.deposit + funding.cash + funding.transfer;
  const rent = Math.min(received, bill.daysCharge);
  const fine = Math.min(received - rent, bill.fine);
  const days = rent ? Math.floor((rent + bill.dayCredit) / bill.daily) : 0;
  const carry = days * bill.perDay;
  const dayDelta = rent - days * bill.daily;
  const endPlannedAt = new Date(rental.endPlannedAt.getTime() + days * 86_400_000);
  let left = rent + fine;
  const remainder = [];
  const applied = { ...funding };
  for (const method of ["deposit", "cash", "transfer"] as const) {
    applied[method] = Math.min(funding[method], left);
    left -= applied[method];
    const amount = funding[method] - applied[method];
    if (amount > 0) remainder.push({ amount, method });
  }
  const payments = allocateFunds(applied, [
    { type: "rent", amount: rent, note: "Оплата дней просрочки" },
    { type: "fine", amount: fine, note: "Оплата штрафа просрочки" },
  ]);
  return {
    paidOn, days, dayDelta, rent, fine, carry, endPlannedAt,
    dayCost: days * bill.daily,
    fineBasis: { end: bill.end, days, perDay: bill.perDay },
    paidPeriod: rent ? {
      endBefore: bill.end, days, amount: rent, paidOn, finePaid: fine,
      partial: bill.dayCredit + dayDelta,
    } : undefined,
    payments, remainder,
  };
}

// Время ввода и дата поступления различаются. Квитанцию из «Должников»
// связываем с делом по ID. Оплату долга через карточку учитываем и при
// позднем вводе. Плата за будущий срок не закрывает взнос графика.
export function isRentDebtPayment(p: {
  type: string;
  paidAt: Date | null;
  createdAt: Date;
  note: string | null;
  debtorReceiptId: string | null;
  rollbackSnapshot: unknown;
}, created: Date, closed?: Date | null) {
  if (p.debtorReceiptId || (closed && p.createdAt > closed)) return false;
  // Дополнительная экипировка покупается отдельно. При оплате потом
  // возникает ручное начисление и оплачивается как долг по аренде.
  if (p.type === "equipment_fee" || p.note?.startsWith("Пеня по п. 5.7")) return false;
  const snapshot = p.rollbackSnapshot as { kind?: string; payKind?: string } | null;
  const settledDays = /^Оплата (дней просрочки|\d+ дн просрочки)/i.test(p.note ?? "");
  if (p.type === "rent" && !settledDays && (snapshot?.kind === "extend" ||
    /^продление (на \d+ дн|без погашения долга)/i.test(p.note ?? ""))) return false;
  if (!p.paidAt && p.type === "swap_fee" && /^Списано: ошибочный долг по замене/.test(p.note ?? "")) return false;
  if ((p.paidAt ?? p.createdAt) >= created) return true;
  return p.createdAt >= created && (
    snapshot?.payKind === "overdue_days" || snapshot?.payKind === "overdue_fine" ||
    /^Оплата (дней просрочки|штрафа просрочки|начислений по аренде|ручного долга|паркинга|аренды|замены скутера|\d+ дн просрочки)/i.test(p.note ?? "")
  );
}
