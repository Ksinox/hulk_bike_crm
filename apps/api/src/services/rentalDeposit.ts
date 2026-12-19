import { and, eq, sql } from "drizzle-orm";
import type { db } from "../db/index.js";
import { clients } from "../db/schema.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function paymentConflict(message = "Данные аренды изменились. Обновите расчёт перед оплатой."): never {
  throw Object.assign(new Error(message), { statusCode: 409, code: "rental_payment_conflict" });
}

// Только свободный остаток клиента. Залог выдававшегося скутера не участвует.
export async function spendBalance(tx: Tx, clientId: number, amount: number, expected?: number) {
  const [row] = await tx.update(clients)
    .set({ depositBalance: sql`${clients.depositBalance} - ${amount}` })
    .where(and(eq(clients.id, clientId), sql`${clients.depositBalance} >= ${amount}`,
      expected == null ? undefined : eq(clients.depositBalance, expected)))
    .returning({ balance: clients.depositBalance });
  if (!row) paymentConflict("Депозит изменился. Проверьте доступную сумму и повторите оплату.");
  return row.balance;
}

export type Funding = { deposit: number; cash: number; transfer: number };
export type Charge = { type: "rent" | "fine" | "swap_fee" | "equipment_fee"; amount: number; note: string };

export function allocateFunds(funding: Funding, charges: Charge[]) {
  const remaining = { ...funding };
  const parts: (Charge & { method: keyof Funding })[] = [];
  for (const charge of charges) {
    let due = charge.amount;
    for (const method of ["deposit", "cash", "transfer"] as const) {
      const amount = Math.min(due, remaining[method]);
      if (amount > 0) parts.push({ ...charge, amount, method });
      due -= amount;
      remaining[method] -= amount;
    }
    if (due !== 0) paymentConflict();
  }
  if (remaining.deposit || remaining.cash || remaining.transfer) paymentConflict();
  return parts;
}

export function extensionCost(rate: number, weekly: boolean, days: number, equipmentDaily: number) {
  return rate * (weekly ? Math.max(1, Math.round(days / 7)) : days) + equipmentDaily * days;
}
