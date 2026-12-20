import { needsExtensionReview } from "../services/extensionReview.js";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { eq, and, isNull, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import { payments, rentals, debtorPayments, debtors, buyoutPayments, buyoutDeals } from "../db/schema.js";
import { requireDirectorApproval } from "./approvals.js";
import { briefPayment } from "../services/approvalBrief.js";
import { checkDamageBalance, damagePaid, lockedDamage, recordDamagePayment } from "../services/damageBalance.js";
import { paymentConflict } from "../services/rentalDeposit.js";
import { syncCases, withCaseLock } from "../services/debtorSync.js";
import { localDay } from "../services/overdueBill.js";
import { logActivity } from "../services/activityLog.js";

/** Человекочитаемый способ оплаты для журнала (пункт 8). */
const METHOD_RU: Record<string, string> = {
  cash: "наличные",
  card: "карта",
  transfer: "безнал",
  deposit: "из залога/депозита",
};

const PAYMENT_TYPE_RU: Record<string, string> = {
  rent: "аренда",
  deposit: "залог",
  fine: "штраф",
  damage: "ущерб",
  refund: "возврат",
  parking: "паркинг",
  swap_fee: "доплата за замену",
};

const CreatePaymentBody = z
  .object({
    rentalId: z.number().int().positive(),
    // v0.4.34: добавлен 'swap_fee' — он давно есть в БД-enum payment_type,
    // но в zod-валидаторе отсутствовал, делать руками платёж было нельзя.
    type: z.enum(["rent", "deposit", "fine", "damage", "refund", "swap_fee"]),
    amount: z.number().int().positive(),
    // v0.4.34: добавлен 'deposit' — спец-метод оплат из залога/депозита,
    // не попадает в revenue (см. lib/revenue.ts).
    method: z.enum(["cash", "card", "transfer", "deposit"]),
    paid: z.boolean().optional(),
    paidAt: z.string().optional().nullable(),
    scheduledOn: z.string().optional().nullable(),
    // v0.4.34: критично для платежей type='damage' — раньше схема
    // молча не принимала damageReportId, фронт получал 400 при оплате
    // ущерба (см. PaymentAcceptDialog.distribute → target='damage').
    damageReportId: z.number().int().positive().optional().nullable(),
    note: z.string().optional().nullable(),
  })
  .strict();

const PatchPaymentBody = z
  .object({
    paid: z.boolean().optional(),
    paidAt: z.string().optional().nullable(),
    amount: z.number().int().positive().optional(),
    // v0.4.50: разрешаем менять method при PATCH — PaymentAcceptDialog
    // помечает placeholder paid=true и обновляет method (с дефолтного
    // 'cash' на тот, что выбрал оператор: cash/transfer/deposit).
    method: z.enum(["cash", "card", "transfer", "deposit"]).optional(),
    note: z.string().optional().nullable(),
  })
  .strict();

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function requireDamageFunding(method: string) {
  // У этой ручки нет движения по кошельку. Залог уже хранится в самом акте.
  if (method === "deposit")
    paymentConflict("Списать депозит можно в «Должниках». Для зачёта залога укажите сумму в акте.");
}

function paidDate(value?: string | null) {
  const date = value ? new Date(value) : new Date();
  if (!Number.isFinite(date.getTime()) || localDay(date) > localDay(new Date()))
    paymentConflict("Проверьте дату платежа.");
  return date;
}

async function logReceipt(tx: Tx, req: FastifyRequest, row: typeof payments.$inferSelect) {
  if (row.type === "damage") return recordDamagePayment(tx, req, row);
  if (!row.paidAt) paymentConflict("Не указана дата оплаты.");
  await logActivity(req, {
    entity: "rental", entityId: row.rentalId, action: "payment",
    summary: `${PAYMENT_TYPE_RU[row.type] ?? row.type} · ${row.amount.toLocaleString("ru-RU")} ₽ · ${METHOD_RU[row.method]}`,
    meta: { paymentId: row.id, type: row.type, amount: row.amount, method: row.method,
      paidOn: localDay(row.paidAt), paidAt: row.paidAt.toISOString() },
  }, tx);
}

export async function paymentsRoutes(app: FastifyInstance) {
  // GET /api/payments?rentalId=123
  app.get<{ Querystring: { rentalId?: string } }>("/", async (req) => {
    const rentalId = req.query.rentalId ? Number(req.query.rentalId) : null;
    const records = rentalId
      ? await db
          .select()
          .from(payments)
          .where(eq(payments.rentalId, rentalId))
          .orderBy(payments.id)
      : await db.select().from(payments).orderBy(payments.id);
    const rows = records.filter(p=>!needsExtensionReview(p));
    // Старый сценарий отмечал оплату вторым запросом, сохраняя первоначальный текст.
    // Оригинал остаётся в БД. Убираем только служебную пометку из подтверждённых продлений.
    for(const row of rows) {
      if(row.paid && row.type==="rent" && row.note)
        row.note=row.note.replace(/^(продление на [0-9]+ дн) \(ожидает оплаты\)/i,"$1");
    }
    if (req.query.rentalId) return { items:rows };
    // Только самостоятельные дела. У аренды и акта уже есть реальные строки в payments.
    // Одна квитанция может погасить несколько дел. Не подставляем последнее дело всем платежам.
    const receiptCases = await db.select({receiptId:debtorPayments.receiptId, debtorId:debtors.id,
      rentalId:debtors.relatedRentalId, damageReportId:debtors.damageReportId})
      .from(debtorPayments).innerJoin(debtors,eq(debtors.id,debtorPayments.debtorId))
      .where(isNotNull(debtorPayments.receiptId));
    const links = new Map<string, Set<number>>();
    for (const part of receiptCases) {
      const key = part.receiptId + (part.damageReportId ? "/act/"+part.damageReportId : "/rental/"+part.rentalId);
      const cases = links.get(key) ?? new Set<number>();
      cases.add(part.debtorId);
      links.set(key,cases);
    }
    const linked = rows.map(r => {
      if (!r.debtorReceiptId) return r;
      const key = r.debtorReceiptId + (r.damageReportId ? "/act/"+r.damageReportId : "/rental/"+r.rentalId);
      const cases=links.get(key);
      return cases?.size===1 ? {...r,debtorId:cases.values().next().value} : r;
    });
    const extra = await db.select({ id:debtorPayments.id, debtorId:debtors.id,clientId:debtors.clientId,debtorReceiptId:debtorPayments.receiptId, paidAt:debtorPayments.paidAt,
      createdAt:debtorPayments.createdAt,amount:debtorPayments.paidAmount,method:debtorPayments.paidMethod,
      cash:debtorPayments.cashAmount,depositSpent:debtorPayments.depositSpent,receivedByUserId:debtorPayments.paidByUserId,note:debtors.caseNumber,
    }).from(debtorPayments).innerJoin(debtors,eq(debtors.id,debtorPayments.debtorId)).where(and(
      isNotNull(debtorPayments.receiptId),isNull(debtors.relatedRentalId),isNull(debtors.damageReportId)
    ));
    const standalone = extra.flatMap(p=>{
      const cash=p.method==="cash"?p.amount!:p.cash??0;
      return [cash,p.amount!-cash-p.depositSpent].map((amount,i)=>({...p,amount,id:-(p.id*2+i),type:"debtor",rentalId:null,
        paid:true,method:i?"transfer":"cash",excludedFromRevenue:false})).filter(p=>p.amount>0);
    });
    // Выкуп через дело уже включён в standalone. Прямой приём делим по кассам под общей квитанцией.
    const direct = await db.select({ id:buyoutPayments.id, buyoutDealId:buyoutPayments.dealId,
      clientId:buyoutDeals.clientId, note:buyoutDeals.scooterName, amount:buyoutPayments.amount,
      cash:buyoutPayments.cashAmount,depositSpent:buyoutPayments.depositSpent, paidAt:buyoutPayments.paidAt, receivedByUserId:buyoutPayments.userId,
    }).from(buyoutPayments).innerJoin(buyoutDeals, eq(buyoutDeals.id,buyoutPayments.dealId))
      .where(eq(buyoutPayments.directReceipt,true));
    const buyouts = direct.flatMap(p => [p.cash, p.amount-p.cash-p.depositSpent].map((amount,i)=>({
      ...p, amount, id:-20_000_000_000-p.id*2-i, type:"buyout", buyoutReceiptId:"buyout-"+p.id,
      createdAt:p.paidAt, rentalId:null, paid:true, method:i?"transfer":"cash", excludedFromRevenue:false,
    })).filter(r=>r.amount>0));
    return {items:[...buyouts,...linked,...standalone]};
  });

  // POST /api/payments
  app.post("/", async (req, reply) => {
    // v0.4.38: финансово-критичная операция — недоступна механику.
    if (req.user?.role === "mechanic") {
      return reply.code(403).send({
        error: "forbidden",
        message: "Создание платежей недоступно механику.",
      });
    }
    const parsed = CreatePaymentBody.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "validation", issues: parsed.error.issues });
    }
    const d = parsed.data;
    if (d.type === "refund") {
      if (!d.paid || d.method === "deposit")
        return reply.code(400).send({error:"validation", message:"Укажите способ выдачи денег и подтвердите возврат."});
      if (!await requireDirectorApproval(app, req, reply, "rental_change_cash", () => ({
        summary: `Возврат клиенту · аренда №${d.rentalId}`,
        facts: [
          { label:"К выдаче", value:d.amount.toLocaleString("ru-RU") + " ₽" },
          { label:"Способ", value:METHOD_RU[d.method]! },
          ...(d.note ? [{ label:"Основание", value:d.note }] : []),
        ],
      }))) return;
    }
    // v0.4.34: enforced — type='damage' ОБЯЗАН иметь damageReportId.
    // Иначе платёж не привяжется к конкретному акту и при множественных
    // damage_reports автозакрытие посчитает его в общую кучу. Раньше
    // это было «по соглашению», бэк молчал.
    if (d.type === "damage" && !d.damageReportId) {
      return reply.code(400).send({
        error: "validation",
        message: "damage payment requires damageReportId",
      });
    }
    if (d.type === "damage") requireDamageFunding(d.method);
    if (d.type !== "damage" && d.damageReportId != null)
      return reply.code(400).send({error:"validation", message:"Только оплата ущерба может быть привязана к акту."});
    const row = await withCaseLock(async tx => {
      const paidAt = d.paid ? paidDate(d.paidAt) : null;
      if (d.type === "damage") {
        const {report, rental} = await lockedDamage(tx, d.damageReportId!, d.rentalId);
        if (paidAt && localDay(paidAt) < localDay(rental.startAt))
          paymentConflict("Дата оплаты ущерба раньше выдачи.");
        if (d.paid) checkDamageBalance(report.total, report.depositCovered, await damagePaid(tx, report), d.amount);
      } else {
        const [rental] = await tx.select({id: rentals.id}).from(rentals).where(eq(rentals.id, d.rentalId)).for("update");
        if (!rental) paymentConflict("Аренда не найдена.");
      }
      const [created] = await tx.insert(payments).values({
        ...d, paidAt, receivedByUserId: d.paid ? req.user?.userId ?? null : null,
      }).returning();
      if (!created) throw new Error("Платёж не записан");
      if (created.paid) await logReceipt(tx, req, created);
      await syncCases(tx, d.rentalId);
      return created;
    });
    return reply.code(201).send(row);
  });

  // PATCH /api/payments/:id
  app.patch<{ Params: { id: string } }>("/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return reply.code(400).send({ error: "bad id" });
    }
    const parsed = PatchPaymentBody.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "validation", issues: parsed.error.issues });
    }
    if (req.user?.role === "mechanic")
      return reply.code(403).send({error:"forbidden", message:"Изменение платежей недоступно механику."});
    const patch: Record<string, unknown> = { ...parsed.data };
    // Пункт 8: для журнала смены способа нужно состояние ДО патча.
    const [before] = await db
      .select()
      .from(payments)
      .where(eq(payments.id, id));
    if (!before) return reply.code(404).send({ error:"not found" });
    if (parsed.data.paid === false && req.user?.role !== "director")
      return reply.code(403).send({error:"director_only", message:"Только директор может отменить оплату."});
    if (parsed.data.paidAt !== undefined || parsed.data.paid != null)
      patch.paidAt = !(parsed.data.paid ?? before.paid) ? null
        : parsed.data.paidAt ? paidDate(parsed.data.paidAt)
        : !before.paid && parsed.data.paid ? new Date() : before.paidAt;
    const dateChanged = before.paid && parsed.data.paidAt != null &&
      (patch.paidAt as Date | null)?.getTime() !== before.paidAt?.getTime();
    if (!before.paid && parsed.data.paid) patch.receivedByUserId = req.user?.userId ?? null;
    if (before && needsExtensionReview(before)) return reply.code(409).send({
      error:"extension_review", message:"Это старое продление. Сверьте его с кассой, повторная оплата не требуется.",
    });
    if (before?.type==="rent" && before.paid && parsed.data.paid===false &&
        (before.rollbackSnapshot as {kind?:string}|null)?.kind==="extend")
      return reply.code(409).send({error:"extension_use_rollback",message:"Отмените продление вместе с платежом."});
    if (before?.debtorReceiptId) return reply.code(409).send({error:"debtor_receipt",message:"Это часть общего платежа в «Должниках». Менять её отдельно нельзя."});
    const amountChanged =
      before?.paid && parsed.data.amount !== undefined && parsed.data.amount !== before.amount;
    const unpaid = before?.paid && parsed.data.paid === false;
    const methodChanged = parsed.data.method !== undefined && before.method !== parsed.data.method;
    if (before.type === "damage" && (methodChanged || parsed.data.paid && !before.paid))
      requireDamageFunding(parsed.data.method ?? before.method);
    const changesMoney = before.paid && (amountChanged || unpaid || dateChanged || methodChanged);
    if ((before.type === "refund" || before.type === "deposit_forfeit") &&
        (changesMoney || (parsed.data.note !== undefined && parsed.data.note !== before.note) ||
         (parsed.data.paid != null && parsed.data.paid !== before.paid) ||
         parsed.data.amount !== undefined || parsed.data.paidAt !== undefined || methodChanged))
      paymentConflict("Возврат или удержание нельзя менять отдельно. Сначала отмените исходную операцию.");
    if (changesMoney && (before.method === "deposit" || parsed.data.method === "deposit"))
      paymentConflict("Нельзя изменить зачёт залога или депозита отдельно. Отмените исходную операцию.");
    if (changesMoney) {
      const [group] = await db.select({id: payments.id}).from(payments).where(and(
        eq(payments.rentalId, before.rentalId),
        sql`(${payments.rollbackSnapshot} -> 'pairedPaymentIds' @> ${JSON.stringify([id])}::jsonb
            OR (${payments.id} = ${id} AND (
              ${payments.rollbackSnapshot} ? 'receiptAmount'
              OR jsonb_array_length(${payments.rollbackSnapshot} -> 'pairedPaymentIds') > 0)))`
      )).limit(1);
      if (group || ((amountChanged || unpaid || dateChanged) && before.rollbackSnapshot))
        paymentConflict("Платёж связан с расчётом аренды. Отмените операцию целиком и примите деньги заново.");
    }
    if (
      (before.type === "parking" || amountChanged || unpaid || dateChanged) &&
      !(await requireDirectorApproval(app, req, reply, before?.type === "parking" ? "parking_edit" : "payment_edit", () =>
        briefPayment(id, { amount: parsed.data.amount, unpaid: !!unpaid }),
      ))
    )
      return;
    if (before?.type === "parking" && (amountChanged || unpaid || (parsed.data.paid && !before.paid)))
      return reply.code(409).send({ error: "parking_use_rollback", message: "Для изменения суммы отмените оплату паркинга и примите её заново." });
    return withCaseLock(async tx => {
      if (before.type === "damage") {
        if (!before.damageReportId) paymentConflict("Не найден исходный акт ущерба.");
        const {report, rental} = await lockedDamage(tx, before.damageReportId, before.rentalId);
        const date = patch.paidAt as Date | null | undefined;
        if (date && localDay(date) < localDay(rental.startAt))
          paymentConflict("Дата оплаты ущерба раньше выдачи.");
        if ((parsed.data.paid ?? before.paid) && (!before.paid || amountChanged))
          checkDamageBalance(report.total, report.depositCovered, await damagePaid(tx, report, id), parsed.data.amount ?? before.amount);
      } else {
        await tx.select({id: rentals.id}).from(rentals).where(eq(rentals.id, before.rentalId)).for("update");
      }
      const [locked] = await tx.select().from(payments).where(eq(payments.id, id)).for("update");
      if (!locked || locked.amount !== before.amount || locked.method !== before.method ||
          locked.paid !== before.paid || locked.paidAt?.getTime() !== before.paidAt?.getTime() ||
          locked.debtorReceiptId !== before.debtorReceiptId || locked.damageReportId !== before.damageReportId)
        paymentConflict("Платёж уже изменился. Обновите расчёт.");
      if (amountChanged || dateChanged) {
        const [linked] = await tx.select({id: debtorPayments.id}).from(debtorPayments)
          .where(eq(debtorPayments.sourcePaymentId, id)).limit(1);
        if (linked) paymentConflict("Платёж уже учтён в графике долга. Отмените его и проведите заново.");
      }
      const [row] = await tx
        .update(payments)
        .set(patch)
        .where(eq(payments.id, id))
        .returning();
      if (!row) paymentConflict("Платёж уже отменён.");
      if (before && (amountChanged || unpaid)) {
        await logActivity(req, {
          entity: "rental",
          entityId: row.rentalId,
          action: "payment_edited",
          summary: unpaid
            ? `Платёж ${before.amount} ₽ (${PAYMENT_TYPE_RU[row.type] ?? row.type}) отмечен как не оплаченный`
            : `Изменена сумма принятого платежа (${PAYMENT_TYPE_RU[row.type] ?? row.type}): ${before.amount} → ${row.amount} ₽`,
          meta: { paymentId: row.id, type: row.type },
          diff: {
            ...(amountChanged
              ? { amount: { label: "Сумма", from: before.amount, to: row.amount, kind: "money" } }
              : {}),
            ...(unpaid ? { paid: { label: "Оплачен", from: "да", to: "нет", kind: "text" } } : {}),
          },
        }, tx);
      }
      if (
        parsed.data.method &&
        before &&
        before.paid &&
        before.method !== row.method
      ) {
        await logActivity(req, {
          entity: "rental",
          entityId: row.rentalId,
          action: "payment_method_changed",
          summary: `Изменён способ оплаты: ${row.amount} ₽ (${
            PAYMENT_TYPE_RU[row.type] ?? row.type
          }) — ${METHOD_RU[before.method] ?? before.method} → ${
            METHOD_RU[row.method] ?? row.method
          }`,
          meta: { paymentId: row.id, amount: row.amount, type: row.type },
          diff: {
            method: {
              label: "Способ оплаты",
              from: METHOD_RU[before.method] ?? before.method,
              to: METHOD_RU[row.method] ?? row.method,
              kind: "text",
            },
          },
        }, tx);
        await tx.update(debtorPayments).set({ paidMethod: row.method === "cash" ? "cash" : "transfer" })
          .where(eq(debtorPayments.sourcePaymentId, id));
      }
      if (dateChanged && row.paid && row.paidAt) await logActivity(req, {
        entity: "rental", entityId: row.rentalId, action: "payment_edited",
        summary: `Изменена дата оплаты №${id} на ${row.paidAt.toLocaleDateString("ru-RU", {timeZone:"Europe/Moscow"})}`,
        meta: { paymentId: id, before: before.paidAt, paidAt: row.paidAt, paidOn: localDay(row.paidAt) },
      }, tx);
      if (!before.paid && row.paid) await logReceipt(tx, req, row);
      if (before.paid !== row.paid || amountChanged)
        await syncCases(tx, row.rentalId, unpaid ? { reversedPaymentIds: [id] } : undefined);
      return row;
    });
  });
}
