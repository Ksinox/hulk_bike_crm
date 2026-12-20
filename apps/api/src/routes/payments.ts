import { needsExtensionReview } from "../services/extensionReview.js";
import type { FastifyInstance } from "fastify";
import { eq, and, isNull, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import { payments, rentals, debtorPayments, debtors, buyoutPayments, buyoutDeals } from "../db/schema.js";
import { requireDirectorApproval } from "./approvals.js";
import { briefPayment } from "../services/approvalBrief.js";
import { mirrorRentalPaymentToDebtor } from "../services/debtorMirror.js";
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

/**
 * v0.5: статус аренды больше не зависит от долга по ущербу — модель
 * упрощена до 'active' / 'completed'. Damage-долг живёт отдельно через
 * damage_reports + payments. maybeAutoClose оставлена как no-op для
 * совместимости вызовов: вызывающим не нужно знать, что логика ушла.
 */
async function maybeAutoClose(rentalId: number) {
  // v0.5: no-op. Модель статусов плоская — БД-статус не зависит от долга
  // по ущербу. Сохранён ради callsite-совместимости.
  void rentalId;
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
    const receiptCases = await db.select({receiptId:debtorPayments.receiptId,debtorId:debtorPayments.debtorId}).from(debtorPayments).where(isNotNull(debtorPayments.receiptId));
    const links = new Map(receiptCases.map(r=>[r.receiptId,r.debtorId]));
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
    return {items:[...buyouts,...rows.map(r=>r.debtorReceiptId?{...r,debtorId:links.get(r.debtorReceiptId)}:r),...standalone]};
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
    const [row] = await db
      .insert(payments)
      .values({
        rentalId: d.rentalId,
        type: d.type,
        amount: d.amount,
        method: d.method,
        paid: d.paid ?? false,
        paidAt: d.paidAt ? new Date(d.paidAt) : null,
        scheduledOn: d.scheduledOn ?? null,
        damageReportId: d.damageReportId ?? null,
        note: d.note ?? null,
      })
      .returning();
    if (d.paid) {
      await maybeAutoClose(d.rentalId);
      // v0.6: платёж по долгу аренды → отражаем в деле-должнике (кто принял).
      await mirrorRentalPaymentToDebtor(req, {
        rentalId: d.rentalId,
        type: d.type,
        amount: d.amount,
        method: d.method,
        damageReportId: d.damageReportId ?? null,
      }).catch((e) => req.log.warn({ err: e }, "debtor mirror failed"));
    }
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
    const patch: Record<string, unknown> = { ...parsed.data };
    if (parsed.data.paidAt !== undefined) {
      patch.paidAt = parsed.data.paidAt ? new Date(parsed.data.paidAt) : null;
    }
    // Пункт 8: для журнала смены способа нужно состояние ДО патча.
    const [before] = await db
      .select()
      .from(payments)
      .where(eq(payments.id, id));
    // 22.10 (обходы ключа): у УЖЕ принятого платежа можно было тихо поменять
    // сумму или снять «оплачен» — выручка менялась без ключа и без журнала.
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
    if (
      (before?.type === "parking" || amountChanged || unpaid) &&
      !(await requireDirectorApproval(app, req, reply, before?.type === "parking" ? "parking_edit" : "payment_edit", () =>
        briefPayment(id, { amount: parsed.data.amount, unpaid: !!unpaid }),
      ))
    )
      return;
    if (before?.type === "parking" && (amountChanged || unpaid || (parsed.data.paid && !before.paid)))
      return reply.code(409).send({ error: "parking_use_rollback", message: "Для изменения суммы отмените оплату паркинга и примите её заново." });
    const [row] = await db
      .update(payments)
      .set(patch)
      .where(eq(payments.id, id))
      .returning();
    if (!row) return reply.code(404).send({ error: "not found" });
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
      });
    }
    // Пункт 8: смена способа у УЖЕ проведённого платежа — в журнал с diff.
    // Приём placeholder'ов (paid false→true с установкой метода) не логируем:
    // это не «смена формата», а первичный выбор при оплате.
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
      });
    }
    if (parsed.data.paid === true) {
      await maybeAutoClose(row.rentalId);
      await mirrorRentalPaymentToDebtor(req, {
        rentalId: row.rentalId,
        type: row.type,
        amount: row.amount,
        method: row.method,
        damageReportId: row.damageReportId,
      }).catch((e) => req.log.warn({ err: e }, "debtor mirror failed"));
    }
    return row;
  });
}
