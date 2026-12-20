import { z } from "zod";
import type { FastifyRequest } from "fastify";
import { and, eq, ne, sum } from "drizzle-orm";
import type { db } from "../db/index.js";
import { damageReports, payments, rentals } from "../db/schema.js";
import { logActivity } from "./activityLog.js";
import { localDay } from "./overdueBill.js";
import { paymentConflict } from "./rentalDeposit.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Report = typeof damageReports.$inferSelect;
const rub = (n: number) => n.toLocaleString("ru-RU") + " ₽";

export function checkDamageBalance(total: number, deposit: number, paid: number, incoming = 0) {
  const available = total - deposit - paid;
  if (incoming > 0 && incoming > available)
    paymentConflict(`Остаток по акту ${rub(Math.max(0, available))}. Уточните сумму и обновите расчёт.`);
  if (available < 0)
    paymentConflict(`Уже зачтено ${rub(deposit + paid)} с учётом залога. Сумма акта меньше на ${rub(-available)}. Сначала согласуйте возврат или зачёт разницы с директором.`);
}

export const settlementBody = z.object({
  amount: z.number().int().nonnegative(),
  expectedTotal: z.number().int().positive(),
  expectedPaid: z.number().int().nonnegative(),
  expectedDeposit: z.number().int().nonnegative(),
  reason: z.string().trim().min(3).max(500),
}).strict();

export function validateSettlement(
  proposal: z.infer<typeof settlementBody>,
  report: Pick<Report, "total" | "depositCovered">,
  paid: number,
) {
  if (proposal.expectedTotal !== report.total || proposal.expectedDeposit !== report.depositCovered ||
      proposal.expectedPaid !== paid)
    paymentConflict("Сумма акта или оплаты изменилась. Обновите расчёт и согласуйте сумму заново.");
  if (proposal.amount >= report.total) paymentConflict("Укажите сумму меньше текущей стоимости ущерба.");
  checkDamageBalance(proposal.amount, report.depositCovered, paid);
  return proposal.amount - report.depositCovered - paid;
}

export function remainingSecurity(current: number, original: number, delta: number, returned?: boolean | null) {
  if (delta && returned)
    paymentConflict("Залог уже возвращён. Для изменения удержания сначала отмените завершение аренды.");
  if (delta > current)
    paymentConflict(`Остаток залога ${rub(current)}. Уменьшите сумму зачёта.`);
  if (delta < 0 && current - delta > original)
    paymentConflict("Возврат превышает первоначальный залог. Сначала сверьте пополнения и удержания.");
  return current - delta;
}

export async function lockedDamage(tx: Tx, reportId: number, rentalId?: number) {
  const [ref] = await tx.select({ rentalId: damageReports.rentalId }).from(damageReports)
    .where(eq(damageReports.id, reportId));
  if (!ref) throw Object.assign(new Error("Акт не найден"), {statusCode: 404});
  if (rentalId != null && rentalId !== ref.rentalId)
    paymentConflict("Акт относится к другой аренде. Откройте расчёт заново.");
  const [rental] = await tx.select().from(rentals).where(eq(rentals.id, ref.rentalId)).for("update");
  const [report] = await tx.select().from(damageReports).where(eq(damageReports.id, reportId)).for("update");
  if (!report || !rental || report.rentalId !== rental.id)
    paymentConflict("Акт изменился. Откройте расчёт заново.");
  return { rental, report };
}

export async function damagePaid(tx: Tx, report: Report, except?: number) {
  const [row] = await tx.select({ paid: sum(payments.amount) }).from(payments)
    .where(and(eq(payments.type, "damage"), eq(payments.damageReportId, report.id), eq(payments.paid, true),
      except == null ? undefined : ne(payments.id, except)));
  return Number(row?.paid ?? 0);
}

export async function recordDamagePayment(tx: Tx, req: FastifyRequest, row: typeof payments.$inferSelect) {
  if (!row.damageReportId || !row.paidAt) paymentConflict("Проверьте акт и дату оплаты.");
  await logActivity(req, {
    entity: "damage_report",
    entityId: row.damageReportId,
    action: "payment",
    summary: `Аренда #${String(row.rentalId).padStart(4, "0")}: оплата ущерба ${rub(row.amount)} (акт #${row.damageReportId})`,
    meta: {
      rentalId: row.rentalId, damageReportId: row.damageReportId, paymentId: row.id,
      amount: row.amount, method: row.method, paidAt: row.paidAt.toISOString(), paidOn: localDay(row.paidAt),
    },
  }, tx);
}
