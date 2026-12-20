import { eq, sql } from "drizzle-orm";
import type { db } from "../db/index.js";
import { clients } from "../db/schema.js";
import { paymentConflict, type Funding } from "./rentalDeposit.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type ParkingPart = { amount: number; expectedDue: number; cash: number; deposit: number };

// В форме указаны общие источники. Отделяем паркинг ровно один раз,
// не меняя соотношение способов оплаты, подтверждённое менеджером.
export function splitParkingFunds(total: Funding, p?: ParkingPart) {
  const deposit = p?.deposit ?? 0;
  const cash = p?.cash ?? 0;
  const transfer = (p?.amount ?? 0) - cash - deposit;
  if (transfer < 0 || total.deposit < deposit || total.cash < cash || total.transfer < transfer ||
      (p && (p.amount <= 0 || p.amount > p.expectedDue))) {
    paymentConflict("Проверьте сумму паркинга и распределение по способам оплаты.");
  }
  const rental = { deposit: total.deposit - deposit, cash: total.cash - cash, transfer: total.transfer - transfer };
  const parking = ([
    { method: "deposit", amount: deposit },
    { method: "cash", amount: cash },
    { method: "transfer", amount: transfer },
  ] as const).filter(part => part.amount > 0).map(part => ({
    ...part, type: "parking" as const, note: "Оплата паркинга",
  }));
  return { rental, parking, parkingOnly: !rental.deposit && !rental.cash && !rental.transfer };
}

// Заказчик распределяет общую сумму за паркинг, сессии погашаются
// последовательно. Только после проверки всего расчёта меняем строки.
export function parkingPlan<T extends { id: number; amount: number; paidAmount: number }>(
  sessions: T[], amount: number, expectedDue?: number,
) {
  const debt = sessions.reduce((total, s) => total + Math.max(0, s.amount - s.paidAmount), 0);
  if (amount <= 0 || amount > debt || (expectedDue != null && debt !== expectedDue))
    paymentConflict("Сумма за паркинг изменилась. Обновите расчёт.");
  let left = amount;
  const rows = [];
  for (const session of sessions) {
    const take = Math.min(left, Math.max(0, session.amount - session.paidAmount));
    if (!take) continue;
    rows.push({ session, take });
    left -= take;
    if (!left) break;
  }
  return rows;
}

export type WalletUse = { id: number; amount: number };

// Снятие денег потребляет излишки в порядке истечения срока. Под той же
// блокировкой клиента сохраняем разбивку для отмены без потери срока.
export async function walletUse(tx: Tx, clientId: number, amount: number) {
  if (!amount) return [];
  await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, clientId)).for("update");
  const lots = await tx.execute(sql`
    SELECT id,remaining FROM wallet_surplus WHERE client_id=${clientId} AND remaining>0
    ORDER BY expires_at,id FOR UPDATE`);
  let left = amount;
  const used: WalletUse[] = [];
  for (const row of lots) {
    if (!left) break;
    const take = Math.min(left, Number(row.remaining));
    used.push({ id: Number(row.id), amount: take });
    left -= take;
  }
  return used;
}

export async function restoreWalletUse(tx: Tx, clientId: number, spent: number, lots: WalletUse[] = []) {
  if (!spent) return;
  const [restored] = await tx.update(clients)
    .set({ depositBalance: sql`${clients.depositBalance} + ${spent}` })
    .where(eq(clients.id, clientId)).returning({ id: clients.id });
  if (!restored) paymentConflict("Не удалось вернуть деньги на депозит.");
  for (const lot of lots) {
    const [row] = await tx.execute(sql`
      UPDATE wallet_surplus SET remaining=remaining+${lot.amount}
      WHERE id=${lot.id} AND client_id=${clientId} AND remaining+expired+${lot.amount}<=amount
        AND expires_at>clock_timestamp() RETURNING id`);
    if (!row) paymentConflict("Срок или остаток излишка изменился. Сверьте депозит перед отменой.");
  }
}
