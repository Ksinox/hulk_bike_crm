import { checkMatches, lookupReceipts } from "../services/similarReceipts.js";
import { splitParkingFunds, walletUse, restoreWalletUse, type WalletUse } from "../services/rentalCollection.js";
import { allocateParking, parkingRange } from "./parking.js";
import { collectiblePayment, needsExtensionReview } from "../services/extensionReview.js";
import { registerSurplus, reverseSwapCredit } from "../services/walletSurplus.js";
import { overdueBill, localDay, backdateAudit } from "../services/overdueBill.js";
import { assertAllowed } from "../services/clientWallet.js";
import { allocateFunds, spendBalance, paymentConflict, extensionCost, type Charge } from "../services/rentalDeposit.js";
import { repairJobs } from "../db/schema.js";
import { ru as parkingDate, rub as parkingMoney } from "../services/parkingTerms.js";
import { earlyReturnQuote, moscowDay } from "../services/earlyReturn.js";
import type { FastifyInstance } from "fastify";
import { and, desc, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { insertSplitPayment, splitMethodText } from "../services/splitPayment.js";
import { db } from "../db/index.js";
import {
  debtors,
  equipmentItems,
  activityLog,
  clients,
  damageReports,
  damageReportItems,
  debtEntries,
  noteStickers,
  parkingSessions,
  payments,
  rentals,
  returnInspections,
  scooters,
  scooterModels,
  scooterSwaps,
  users as usersTable,
} from "../db/schema.js";

/**
 * Тарифная ступень по числу дней — для ставки ₽/сут (включает "day" на 1-2
 * дня: короткий прокат дороже). Едино с фронтом (ratePeriodForDays). Поле
 * tariffPeriod в БД "day" не хранит (enum short/week/month), поэтому ступень
 * для расчёта ставки выводим из числа дней, а не из tariffPeriod.
 */
function rateTierForDays(days: number): "day" | "short" | "week" | "month" {
  if (days <= 2) return "day";
  if (days <= 6) return "short";
  if (days < 30) return "week";
  return "month";
}

/**
 * Возвращает ставку модели за тарифную ступень. Используется при свапе
 * на другую модель чтобы посчитать доплату.
 */
function pickRateByPeriod(
  model: typeof scooterModels.$inferSelect,
  period: "day" | "short" | "week" | "month",
): number | null {
  if (period === "day") return model.dayRate ?? model.shortRate ?? null;
  if (period === "short") return model.shortRate ?? model.dayRate ?? null;
  if (period === "week") return model.weekRate ?? null;
  if (period === "month") return model.monthRate ?? null;
  return null;
}
import { paymentPeriods } from "../services/paymentPeriods.js";
import { logActivity } from "../services/activityLog.js";
import type { DiffPayload } from "../services/activityLog.js";
import { keyRequired, requireDirectorApproval } from "./approvals.js";
import { ensureRepairJobForScooter } from "./repair-jobs.js";
import {
  briefPayment,
  briefRentalDelete,
  briefRentalScooterStatus,
  briefRollbackAction,
  scooterName as scooterBriefName,
} from "../services/approvalBrief.js";
import { rentalStatusLabel, scooterStatusLabel } from "../services/activityMessages.js";
import { overdueDailyRate, equipDailyFromJson } from "../services/overdueCharge.js";
import { syncCases, withCaseLock } from "../services/debtorSync.js";
import { addDaysYmd, mskTodayYmd } from "../services/debtorFinance.js";

// Тот же источник, что в карточке, включая адрес из связанной заявки.
async function requireResidence(reply: import("fastify").FastifyReply, target: {clientId:number} | {rentalId:number}) {
  const client = "clientId" in target ? sql`${target.clientId}` : sql`(SELECT client_id FROM rentals WHERE id = ${target.rentalId})`;
  const [missing] = await db.execute(sql`
    SELECT 1 FROM client_residence_status WHERE client_id = ${client} AND nullif(trim(address), '') IS NULL
  `);
  if (!missing) return true;
  reply.code(409).send({error:"residence_required", message:"Уточните фактический адрес проживания клиента."});
  return false;
}

const RentalStatusEnum = z.enum(["active", "completed"]);

/** Снимок экипировки на момент аренды — { itemId?, name, price, free }. */
const EquipmentJsonItem = z
  .object({
    itemId: z.number().int().positive().optional().nullable(),
    name: z.string().min(1).max(100),
    price: z.number().int().min(0).max(1_000_000).default(0),
    free: z.boolean().default(true),
  })
  .strict();

function sameEquipment(row: typeof rentals.$inferSelect, expected: z.infer<typeof EquipmentJsonItem>[]) {
  const actual = Array.isArray(row.equipmentJson) && row.equipmentJson.length
    ? row.equipmentJson : (row.equipment ?? []).map(name => ({ name }));
  return actual.length === expected.length && expected.every((item, i) => {
    const current = actual[i];
    return (item.itemId ?? null) === (current.itemId ?? null) && item.name === current.name
      && item.free === (current.free ?? true) && item.price === (current.price ?? 0);
  });
}

const CreateRentalBody = z
  .object({
    clientId: z.number().int().positive(),
    scooterId: z.number().int().positive().optional().nullable(),
    parentRentalId: z.number().int().positive().optional().nullable(),
    status: RentalStatusEnum.optional(),
    sourceChannel: z
      .enum(["avito", "repeat", "ref", "passing", "other"])
      .optional(),
    tariffPeriod: z.enum(["short", "week", "month"]),
    rate: z.number().int().positive(),
    /** v0.4.25: 'day' (default) или 'week' — единица измерения ставки. */
    rateUnit: z.enum(["day", "week"]).optional(),
    /** Сумма залога в ₽. 0 если неденежный. */
    deposit: z.number().int().min(0).optional(),
    /** Описание предмета, если залог неденежный */
    depositItem: z.string().max(200).optional().nullable(),
    startAt: z.string(), // ISO
    endPlannedAt: z.string(),
    days: z.number().int().positive(),
    sum: z.number().int().min(0),
    paymentMethod: z.enum(["cash", "card", "transfer", "deposit"]),
    clientDeposit: z.number().int().positive().optional(),
    expectedBalance: z.number().int().nonnegative().optional(),
    /**
     * 2.0.2: смешанная оплата при открытии — доли наличных и перевода.
     * Сумма долей = sum минус депозит клиента; обе доли больше нуля. Платёж пишется двумя строками.
     */
    paymentSplit: z
      .object({
        cash: z.number().int().min(1),
        transfer: z.number().int().min(1),
      })
      .strict()
      .optional()
      .nullable(),
    /** Legacy список строк. Желательно присылать equipmentJson. */
    equipment: z.array(z.string()).optional(),
    /** Новый формат экипировки — снимок из каталога */
    equipmentJson: z.array(EquipmentJsonItem).optional(),
    note: z.string().optional().nullable(),
    /** v0.9.8: создана по произвольному («своему») тарифу (ставка вручную). */
    customTariff: z.boolean().optional(),
    /**
     * Осознанное согласие оформить клиенту ВТОРУЮ открытую аренду.
     * По умолчанию вторая аренда блокируется (см. проверку client_busy).
     */
    allowSecondForClient: z.boolean().optional(),
  })
  .strict();

const PatchRentalBody = z
  .object({
    status: RentalStatusEnum.optional(),
    scooterId: z.number().int().positive().optional().nullable(),
    startAt: z.string().optional(),
    endPlannedAt: z.string().optional(),
    endActualAt: z.string().optional().nullable(),
    damageAmount: z.number().int().min(0).optional().nullable(),
    depositReturned: z.boolean().optional().nullable(),
    contractUploaded: z.boolean().optional(),
    note: z.string().optional().nullable(),
    rate: z.number().int().positive().optional(),
    rateUnit: z.enum(["day", "week"]).optional(),
    // v0.6.50: «Изменить период» меняет тарифную ступень при пересчёте дней.
    tariffPeriod: z.enum(["short", "week", "month"]).optional(),
    days: z.number().int().positive().optional(),
    sum: z.number().int().min(0).optional(),
    deposit: z.number().int().min(0).optional(),
    depositItem: z.string().max(200).nullable().optional(),
    equipmentJson: z.array(EquipmentJsonItem).optional(),
    // v0.8.x: «Изменить период» для ПРОДЛЁННОЙ аренды синхронизирует rent-
    // платёж КОНКРЕТНОЙ (последней) ветки продления — фронт присылает его id.
    // Без этого reconcile подгонял бы ПЕРВЫЙ платёж, ломая сумму первоначалки.
    rentPaymentId: z.number().int().positive().optional(),
    periodRefund: z.object({ amount:z.number().int().positive(), destination:z.enum(["deposit","cash"]) }).optional(),
  })
  .strict();

// v0.6.1: scooterNextStatus — выбор оператора что делать со скутером после
// завершения. Если не задан — старое поведение (rental_pool). Допустимые
// варианты соответствуют scooterBaseStatusEnum (не все — `ready` и `sold`
// для /complete нерелевантны).
const SCOOTER_NEXT_STATUSES = [
  "rental_pool",
  "repair",
  "for_sale",
  "disassembly",
  "buyout",
] as const;

const CompleteBody = z
  .object({
    dateActual: z.string().date(),
    earlyDestination: z.enum(["cash","deposit"]).optional(),
    earlyCredit: z.number().int().nonnegative().optional(),
    expectedClientId: z.number().int().positive().optional(),
    parkingPayment: z.object({
      amount: z.number().int().nonnegative(),
      cash: z.number().int().nonnegative(),
    }).strict().optional(),
    conditionOk: z.boolean(),
    equipmentOk: z.boolean(),
    depositReturned: z.boolean(),
    damageAmount: z.number().int().min(0).optional(),
    damageNotes: z.string().optional().nullable(),
    /** Баг 13.10: без потолка опечатка «45674567» навсегда ломала учёт
     *  пробега скутера (дальше любой честный пробег был «меньше текущего»). */
    mileageAtReturn: z
      .number()
      .int()
      .min(0)
      .max(1_000_000, "Пробег больше 1 000 000 км — проверьте, нет ли лишних цифр")
      .optional(),
    /** Оператор осознанно записывает пробег МЕНЬШЕ прежнего: прежний был ошибкой. */
    mileageCorrection: z.boolean().optional(),
    expectedScooterId: z.number().int().positive().nullable().optional(),
    scooterNextStatus: z.enum(SCOOTER_NEXT_STATUSES).optional(),
    /** Пункт 4: причина возврата (обязательность обеспечивает UI). */
    returnReason: z.string().max(200).optional().nullable(),
    /** 22.10: что сломалось — при сдаче в ремонт, уходит в ремонт скутера. */
    breakdownReason: z.string().trim().max(200).optional().nullable(),
  })
  .strict();

async function summaryForRental(rentalId: number, source: Pick<typeof db, "select"> = db): Promise<string> {
  const [r] = await source.select().from(rentals).where(eq(rentals.id, rentalId));
  if (!r) return `#${rentalId}`;
  const [cl] = await source
    .select({ name: clients.name })
    .from(clients)
    .where(eq(clients.id, r.clientId));
  const [sc] =
    r.scooterId != null
      ? await source.select({ name: scooters.name }).from(scooters).where(eq(scooters.id, r.scooterId))
      : [];
  return `#${r.id} · ${cl?.name ?? "—"}${sc?.name ? " · " + sc.name : ""}`;
}

/**
 * v0.4.38: финансово-чувствительные endpoint'ы (списания/прощения долгов,
 * приёмы оплат, нормализация статуса, удаление debt-entry, смена скутера
 * с доплатой) недоступны механику. Mechanic — это парень в гараже,
 * деньги клиента ему трогать нельзя. creator/director/admin/accountant
 * проходят. Возвращает true если роль OK, иначе шлёт 403 и возвращает false.
 */
/** Сколько после операции её можно отменить без ключа директора (22.10). */
const UNDO_FREE_MS = 10 * 60 * 1000;

function quickReceipt(req:{body?:unknown;user?:{role?:string}}) {
  const id = (req.body as {quickActivityId?:unknown}|null)?.quickActivityId;
  return req.user?.role==="admin" && typeof id==="number" && Number.isSafeInteger(id) && id>0 ? id : null;
}

function assertRentalRollback(
  req: { user?: { role?: string } },
  reply: { code: (n: number) => { send: (b: unknown) => unknown } },
): boolean {
  if (req.user?.role === "director" || quickReceipt(req)) return true;
  reply.code(403).send({ error: "director_only", message: "Только директор может откатить операцию аренды." });
  return false;
}

function assertFinancialRole(
  req: { user?: { role?: string } },
  reply: { code: (n: number) => { send: (b: unknown) => unknown } },
): boolean {
  const role = req.user?.role;
  if (role && role !== "mechanic") return true;
  reply.code(403).send({
    error: "forbidden",
    message: "Эта операция недоступна механику. Обратитесь к директору.",
  });
  return false;
}

export async function rentalsRoutes(app: FastifyInstance) {
  // Деньги клиента, доплата и изменение договора фиксируются одной транзакцией.
  // В отличие от залога, депозит уже учтён при поступлении денег в кассу.
  app.post<{ Params: { id: string } }>("/:id/check-receipt", async (req,reply) => {
    if (!assertFinancialRole(req,reply)) return reply;
    const id=Number(req.params.id);
    const parsed=z.object({paidOn:z.string().date(),amount:z.number().int().positive(),
      days:z.number().int().min(0).max(3650),extensionAmount:z.number().int().nonnegative()}).strict().safeParse(req.body);
    if (!Number.isSafeInteger(id) || !parsed.success) return reply.code(400).send({error:"validation"});
    return {matches:await lookupReceipts(db,id,parsed.data.paidOn,parsed.data)};
  });

  app.post<{ Params: { id: string } }>("/:id/pay-from-deposit", async (req, reply) => {
    if (!assertFinancialRole(req, reply)) return reply;
    const id = Number(req.params.id);
    const rub = z.number().int().min(0).max(1_000_000_000);
    const body = z.object({
      clientId: z.number().int().positive(), expectedBalance: rub, expectedDays: rub,
      confirmedReceipts: z.array(z.number().int().positive()).max(200).optional(),
      expected: z.object({daysDebt:rub, fine:rub, manual:rub, rent:rub, swap:rub}).strict().optional(),
      deposit: rub, cash: rub, transfer: rub, paidAt: z.string().datetime().optional(),
      daysDebt: rub, fine: rub, manual: rub, swap: rub, rent: rub,
      surplus: z.object({amount:rub.positive(),destination:z.enum(["cash","deposit"])}).strict().optional(),
      parking: z.object({ amount: rub.positive(), expectedDue: rub.positive(), cash: rub, deposit: rub }).strict().optional(),
      extension: z.object({
        days: z.number().int().min(1).max(3650), rate: rub.positive(),
        unit: z.enum(["day", "week"]), period: z.enum(["short", "week", "month"]),
        equipment: z.array(EquipmentJsonItem), previous: z.array(EquipmentJsonItem),
      }).strict().optional(),
    }).strict().safeParse(req.body);
    if (!Number.isSafeInteger(id) || !body.success) return reply.code(400).send({ error: "validation", message: "Проверьте параметры оплаты." });
    const d = body.data;
    if (!(d.deposit + d.cash + d.transfer)) return reply.code(400).send({error:"empty_payment"});
    const label = await summaryForRental(id);
    const ext = d.extension;
    if (ext && !await requireResidence(reply, {clientId:d.clientId})) return reply;
    const paidAt = d.paidAt ? new Date(d.paidAt) : new Date();
    if (localDay(paidAt)>localDay(new Date())) return reply.code(400).send({error:"future_date"});
    const parking = d.parking;
    const funds = splitParkingFunds(d, parking);
    const parkingOnly = !!parking && funds.parkingOnly;
    const receiptAmount = d.deposit + d.cash + d.transfer;
    let approvedBy: string | undefined;
    if (d.surplus && d.deposit) return reply.code(400).send({error:"surplus_wallet",message:"Уменьшите сумму списания с депозита."});
    const cashChange = d.surplus?.destination === "cash" && await keyRequired("rental_change_cash", req.user.userId);
    if ((parking || cashChange) && !await requireDirectorApproval(app, req, reply, cashChange ? "rental_change_cash" : "parking_paid", async () => {
      const sessions = await db.select().from(parkingSessions)
        .where(eq(parkingSessions.rentalId, id)).orderBy(parkingSessions.startDate, parkingSessions.id);
      return {
        summary: `Платёж ${parkingMoney(receiptAmount)} · ${label}`,
        facts: [
          { label: "Поступление", value: parkingDate(localDay(paidAt)) },
          { label: "Способ", value: [d.cash && "наличными " + parkingMoney(d.cash),
            d.transfer && "переводом " + parkingMoney(d.transfer), d.deposit && "депозит " + parkingMoney(d.deposit)].filter(Boolean).join(" · ") },
          ...(d.surplus ? [{label:d.surplus.destination === "cash" ? "Сдача клиенту" : "На депозит",value:parkingMoney(d.surplus.amount)}] : []),
          ...(parking ? [{ label: "Паркинг", value: parkingMoney(parking.amount) },
          { label: "Останется за паркинг", value: parkingMoney(parking.expectedDue - parking.amount) }] : []),
          ...sessions.filter(s => parking && s.amount > s.paidAmount).map(s => ({label: parkingRange(s), value: parkingMoney(s.amount - s.paidAmount)})),
          ...(d.daysDebt ? [{label: "За дни просрочки", value: parkingMoney(d.daysDebt)}] : []),
          ...(d.fine ? [{label: "Штраф", value: parkingMoney(d.fine)}] : []),
          ...(d.rent + d.manual + d.swap ? [{label: "Остальные начисления", value: parkingMoney(d.rent + d.manual + d.swap)}] : []),
          ...(ext ? [{label: "Продление", value: ext.days + " дн. · " +
            parkingMoney(extensionCost(ext.rate, ext.unit === "week", ext.days, equipDailyFromJson(ext.equipment)))}] : []),
        ],
      };
    }, decision => { approvedBy = decision.name; })) return reply;
    const userId = req.user?.userId ?? null;
    const result = await withCaseLock(async tx => {
      const [old] = await tx.select().from(rentals).where(eq(rentals.id, id)).for("update");
      if (!old || old.archivedAt || old.status !== "active" || old.clientId !== d.clientId ||
          old.days !== d.expectedDays) paymentConflict();
      if (localDay(paidAt) < localDay(old.startAt)) paymentConflict("Дата оплаты раньше выдачи.");
      if (ext && !ext.previous.length && (!Array.isArray(old.equipmentJson) || !old.equipmentJson.length) && old.equipment?.length) {
        const original = old.equipment.map(name => ({ name, free: true, price: 0 }));
        ext.previous = original;
        if (!ext.equipment.length) ext.equipment = original;
      }
      if (ext && !sameEquipment(old, ext.previous)) paymentConflict("Комплект уже изменился. Откройте расчёт заново.");
      const events = await tx.select().from(debtEntries).where(eq(debtEntries.rentalId, id));
      const manual = events.reduce((s, e) => s + (e.kind === "manual_charge" ? e.amount : e.kind === "manual_forgive" ? -e.amount : 0), 0);
      const bill = overdueBill(old, events, localDay(paidAt));
      const {daily,days:overdue,perDay:fineRate,fine} = bill;
      const days = d.daysDebt ? Math.floor((d.daysDebt+bill.dayCredit) / daily) : 0;
      if (d.manual > Math.max(0, manual) || d.fine > fine || d.daysDebt > bill.daysCharge || days > overdue) paymentConflict();
      if (ext && d.daysDebt !== bill.daysCharge) paymentConflict("До продления погасите дни просрочки.");
      if (d.expected && (d.expected.daysDebt !== bill.daysCharge || d.expected.fine !== fine ||
          d.expected.manual !== Math.max(0, manual))) paymentConflict();
      const extra = ext ? extensionCost(ext.rate, ext.unit === "week", ext.days, equipDailyFromJson(ext.equipment)) : 0;
      const confirmed = checkMatches(await lookupReceipts(tx,id,localDay(paidAt),
        {amount:receiptAmount,days:ext?.days ?? 0,extensionAmount:extra}),d.confirmedReceipts);
      const charges: Charge[] = [
        { type: "rent", amount: d.daysDebt, note: "Оплата дней просрочки" },
        { type: "fine", amount: d.fine, note: "Оплата штрафа просрочки" },
        { type: "rent", amount: d.manual, note: "Оплата начислений по аренде" },
        { type: "swap_fee", amount: d.swap, note: "Оплата замены скутера" },
        { type: "rent", amount: d.rent, note: "Оплата аренды" },
        { type: "rent", amount: extra, note: `Продление на ${ext?.days} дн.` },
      ];
      const parts = [...funds.parking, ...allocateFunds(funds.rental, charges)];
      const parkResult = parking ? await allocateParking(tx,
        await tx.select().from(parkingSessions).where(eq(parkingSessions.rentalId, id))
          .orderBy(parkingSessions.startDate, parkingSessions.id).for("update"),
        parking.amount, parking.expectedDue) : undefined;
      if (funds.rental.deposit) await assertAllowed(tx, "rentPayment");
      if (parking?.deposit) await assertAllowed(tx, "parking");
      const walletLots = await walletUse(tx, old.clientId, d.deposit);
      let balance = d.deposit ? await spendBalance(tx, old.clientId, d.deposit, d.expectedBalance) : undefined;
      let surplus = d.surplus as (typeof d.surplus & {id?:number}) | undefined;
      if (surplus?.destination === "deposit") {
        const [credited] = await tx.update(clients)
          .set({depositBalance:sql`${clients.depositBalance} + ${surplus.amount}`})
          .where(and(eq(clients.id,old.clientId),eq(clients.depositBalance,d.expectedBalance)))
          .returning({balance:clients.depositBalance});
        if (!credited) paymentConflict("Остаток на депозите изменился. Обновите расчёт.");
        balance = credited.balance;
        const lot = await registerSurplus(tx,old.clientId,id,surplus.amount,"surplus");
        surplus = {...surplus,id:lot.id};
        await logActivity(req,{entity:"client",entityId:old.clientId,action:"deposit_charged",
          summary:`Остаток по аренде #${id} на депозит +${surplus.amount} ₽`,
          meta:{amount:surplus.amount,rentalId:id,source:"surplus",surplusId:lot.id,paidAt:paidAt.toISOString(),after:balance}},tx);
      }
      const pending = [];
      for (const [type, due] of [["rent", d.rent], ["swap_fee", d.swap]] as const) {
        if (!due && !d.expected) continue;
        let left: number = due;
        const rows = await tx.select().from(payments).where(and(eq(payments.rentalId, id),
          eq(payments.paid, false), eq(payments.type, type), collectiblePayment)).orderBy(payments.id).for("update");
        if (d.expected && d.expected[type === "rent" ? "rent" : "swap"] !== rows.reduce((sum, p) => sum + p.amount, 0)) paymentConflict();
        for (const row of rows) {
          if (!left) break;
          pending.push(row);
          const take = Math.min(row.amount, left);
          if (take === row.amount) await tx.delete(payments).where(eq(payments.id, row.id));
          else await tx.update(payments).set({ amount: row.amount - take }).where(eq(payments.id, row.id));
          left -= take;
        }
        if (left) paymentConflict();
      }
      const [user] = await tx.select({ name: usersTable.name }).from(usersTable).where(eq(usersTable.id, userId ?? -1));
      const entries: number[] = [];
      for (const [kind, amount, comment] of [
        ["overdue_days_payment", d.daysDebt, "Оплата дней просрочки"],
        ["overdue_fine_carry", days * fineRate, "Штраф за оплаченные дни просрочки"],
        ["overdue_fine_payment", d.fine, "Оплата штрафа"],
        ["manual_forgive", d.manual, "Оплата начислений по аренде"],
      ] as const) {
        if (!amount) continue;
        const [entry] = await tx.insert(debtEntries).values({ rentalId: id, amount, kind, comment,
          fineBasis: kind === "overdue_days_payment" ? {dayDelta:d.daysDebt-days*daily}
            : kind === "overdue_fine_carry" ? {end:bill.end, days, perDay:fineRate}
            : kind === "overdue_fine_payment" ? {asOf:localDay(paidAt)} : null,
          appliedToEndPlanned: kind === "overdue_days_payment" || kind === "overdue_fine_carry",
          createdByUserId: userId, createdByName: user?.name ?? "система" }).returning({ id: debtEntries.id });
        entries.push(entry!.id);
      }
      const added = days + (ext?.days ?? 0);
      const end = new Date(old.endPlannedAt.getTime() + added * 86_400_000);
      if (added) await tx.update(rentals).set({
        endPlannedAt: end, sum: old.sum + days * daily + extra, days: old.days + added, updatedAt: sql`now()`,
        ...(ext ? { rate: ext.rate, tariffPeriod: ext.period, rateUnit: ext.unit,
          equipmentJson: ext.equipment, equipment: ext.equipment.map(e => e.name) } : {}),
      }).where(eq(rentals.id, id));
      const pairedPaymentIds: number[] = [];
      const payKind = d.daysDebt ? "overdue_days" : d.fine ? "overdue_fine" : "manual";
      for (const [index, part] of parts.entries()) {
        const [posted] = await tx.insert(payments).values({
          ...part, rentalId: id, paid: true, paidAt, receivedByUserId: userId,
          note: part.note + (part.method === "deposit" ? " · с депозита клиента" : ""),
          rollbackSnapshot: index === parts.length - 1 ? {
            kind: ext ? "extend" : parkingOnly ? "parking" : "payment", payKind,
            allocations: parkResult?.allocations, walletLots, receiptAmount, surplus,
            extraDays: ext?.days, endPlannedAt: old.endPlannedAt.toISOString(), days: old.days, sum: old.sum,
            rate: old.rate, rateUnit: old.rateUnit, tariffPeriod: old.tariffPeriod, equipment: old.equipment,
            equipmentJson: old.equipmentJson, depositSpent: d.deposit, clientId: old.clientId, pairedPaymentIds,
            settledEntries: entries, settledPending: pending,
          } : null,
        }).returning({ id: payments.id });
        pairedPaymentIds.push(posted!.id);
      }
      const paidOn = localDay(paidAt);
      const enteredOn=localDay(new Date());
      const backdate = paidOn<enteredOn ? backdateAudit(enteredOn,paidOn,overdueBill(old,events,enteredOn),
        overdueBill({...old,endPlannedAt:end,...(ext?{rate:ext.rate,rateUnit:ext.unit,equipmentJson:ext.equipment}:{})},
          await tx.select().from(debtEntries).where(eq(debtEntries.rentalId,id)),enteredOn),
        d.daysDebt+d.rent+extra,d.fine) : undefined;
      const paidPeriod = d.daysDebt ? {
        endBefore: bill.end, days, amount: d.daysDebt, paidOn, finePaid: d.fine,
        openFine: Math.max(0,days*fineRate - (bill.charge-bill.current) - Math.max(0,d.fine-bill.carried)),
        partial: bill.dayCredit + d.daysDebt - days * daily,
      } : undefined;
      const details = [d.deposit && `с депозита ${d.deposit} ₽`, d.cash && `наличными ${d.cash} ₽`,
        d.transfer && `переводом ${d.transfer} ₽`].filter(Boolean).join(" · ");
      const method = d.cash && d.transfer || d.deposit && (d.cash || d.transfer) ? "mixed"
        : d.deposit ? "deposit" : d.cash ? "cash" : "transfer";
      await logActivity(req, {
        entity: "rental", entityId: id, action: ext ? "rental_extended" : parkingOnly ? "parking_paid" : "debt_payment",
        summary: (backdate ? "Задним числом · поступление "+parkingDate(paidOn)+" · пересчёт штрафа −"+parkingMoney(backdate.recalculatedFine)+" · " : "") +
          (confirmed ? "Подтверждено отдельное поступление после сверки с "+confirmed.map(p=>"№"+p.id).join(", ")+" · " : "") +
          `${ext ? "Продление на " + ext.days + " дн." : parkingOnly ? "Оплата паркинга" : "Оплата долга"} ${label} · ${details}` +
          (parking && !parkingOnly ? " · в том числе паркинг " + parkingMoney(parking.amount) : "") +
          (surplus ? (surplus.destination==="cash" ? " · сдача " : " · на депозит ") + parkingMoney(surplus.amount) : ""),
        meta: { ...d, similarPayments: confirmed, surplus, backdate, expected: undefined, paidOn, paidAt: paidAt.toISOString(), paidPeriod,
          paymentId: pairedPaymentIds.at(-1), payKind, paymentIds: pairedPaymentIds,
          parkingTitle: parkingOnly ? "Оплата паркинга · " + parkingMoney(receiptAmount) : undefined,
          parkingFacts: parkResult?.parts, allocations: parkResult?.allocations,
          directorApproved: approvedBy ? true : undefined, confirmed: approvedBy,
          extension: undefined,
          composition:ext ? {rate:ext.rate, rateUnit:ext.unit, days:ext.days, sum:extra, equipment:ext.equipment,
            scooterId:old.scooterId, tariffPeriod:ext.period} : undefined,
          extensionStart: ext ? localDay(new Date(end.getTime() - (ext.days - 1) * 86400000)) : undefined, extra, extraDays: ext?.days, newRate: ext?.rate, newEndPlannedAt: end,
          split: d.cash && d.transfer ? {cash:d.cash, transfer:d.transfer} : undefined,
          amount: d.deposit + d.cash + d.transfer, depositSpent: d.deposit, method },
      }, tx);
      await syncCases(tx, id);
      return { balance };
    });
    return { balance: result.balance };
  });

  // Основной список — без архива.
  app.get("/", async () => {
    const rows = await db
      .select()
      .from(rentals)
      .where(isNull(rentals.archivedAt))
      .orderBy(desc(rentals.id));
    return { items: rows };
  });

  /**
   * Список архива — удалённые аренды. Видны для истории клиента,
   * могут быть восстановлены директором/создателем.
   */
  app.get("/archived", async () => {
    // v0.4.18: возвращаем ВСЕ архивные (archivedAt IS NOT NULL),
    // независимо от status. Фильтрация по статусу для отображения
    // во вкладке «Архив» переехала на фронт (rentalsStore.useArchivedRentals).
    //
    // Раньше на бэке резался WHERE status IN (completed, ...). Из-за этого
    // если аренда была удалена с нестандартным статусом (например
    // 'returning') — она не возвращалась в API, но её платежи всё равно
    // считались в выручке и в списке RevenueRentalsList показывались
    // как «— · —» (rental не найден в массиве). Двойная фильтрация
    // здесь не нужна — фронт сам решает что показывать в каждом UI-месте.
    const rows = await db
      .select()
      .from(rentals)
      .where(isNotNull(rentals.archivedAt))
      .orderBy(desc(rentals.archivedAt));
    return { items: rows };
  });

  app.get<{ Params: { id: string } }>("/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const [row] = await db.select().from(rentals).where(eq(rentals.id, id));
    if (!row) return reply.code(404).send({ error: "not found" });
    return row;
  });

  app.post("/", async (req, reply) => {
    const parsed = CreateRentalBody.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "validation", issues: parsed.error.issues });
    }
    const d = parsed.data;

    // Аренда в статусе «выдана» обязана иметь скутер. Иначе в системе
    // появляются «призраки» — аренды без скутера, которые раздувают
    // счётчик «активных» и не имеют физического смысла.
    const issuedStatuses = new Set(["active"]);
    if (d.status && issuedStatuses.has(d.status) && !d.scooterId) {
      return reply.code(400).send({
        error: "scooter_required",
        message: "Для аренды в статусе «выдана» обязателен скутер.",
      });
    }

    // Блокируем выдачу скутера, по которому уже есть открытая аренда.
    // Открытая = active / overdue / returning + archived_at IS NULL.
    // v0.4.44: добавлен фильтр archived_at IS NULL — иначе старые
    // архивные записи со status='active' (legacy до v0.4.36) ложно
    // блокировали выдачу свободного скутера.
    if (d.scooterId) {
      const openRentals = await db
        .select({ id: rentals.id, status: rentals.status })
        .from(rentals)
        .where(
          and(
            eq(rentals.scooterId, d.scooterId),
            sql`${rentals.status} = 'active'`,
            isNull(rentals.archivedAt),
          ),
        );
      if (openRentals.length > 0) {
        const r = openRentals[0]!;
        return reply.code(409).send({
          error: "scooter_busy",
          message: `Скутер ещё в открытой аренде #${String(r.id).padStart(4, "0")} (${rentalStatusLabel(r.status)}). Сначала закройте её.`,
          rentalId: r.id,
          rentalStatus: r.status,
        });
      }
    }

    /**
     * Одна открытая аренда на клиента (правка 27.08).
     *
     * Заказчик увидел на превью двух активных аренд у одного человека и
     * сказал, что так быть не должно. На практике вторая открытая аренда —
     * почти всегда ошибка оператора: прошлую не закрыли, а оформили новую,
     * и дальше по клиенту двоятся долги, депозит и просрочка.
     *
     * Блокируем, но не намертво: редкий законный случай (человек берёт
     * вторую единицу) проходит с флагом allowSecondForClient — фронт
     * показывает, какая аренда уже открыта, и спрашивает подтверждение.
     *
     * Продление (parentRentalId) под проверку не попадает: это
     * продолжение той же сделки, а не второй договор.
     */
    if (!d.allowSecondForClient && !d.parentRentalId) {
      const openForClient = await db
        .select({ id: rentals.id, scooterId: rentals.scooterId })
        .from(rentals)
        .where(
          and(
            eq(rentals.clientId, d.clientId),
            sql`${rentals.status} = 'active'`,
            isNull(rentals.archivedAt),
          ),
        );
      if (openForClient.length > 0) {
        const open = openForClient[0]!;
        return reply.code(409).send({
          error: "client_busy",
          message: `У клиента уже открыта аренда #${String(open.id).padStart(4, "0")}. Сначала закройте её — или подтвердите, что это вторая единица.`,
          rentalId: open.id,
          scooterId: open.scooterId,
        });
      }
    }

    const initialStatus = d.status ?? "active";
    const split = d.paymentSplit ?? null;
    const issued = initialStatus === "active";
    if (issued && !await requireResidence(reply, {clientId:d.clientId})) return reply;
    const fromBalance = d.clientDeposit ?? 0;
    const due = d.sum - fromBalance;
    if (fromBalance > 0 && !assertFinancialRole(req, reply)) return reply;
    if (due < 0 || (fromBalance > 0 && (initialStatus !== "active" || !d.scooterId || d.expectedBalance == null))
        || (d.paymentMethod === "deposit") !== (fromBalance > 0 && due === 0)) {
      return reply.code(400).send({ error: "deposit_mismatch", message: "Проверьте сумму с депозита и остаток к оплате." });
    }
    if (split && split.cash + split.transfer !== due) {
      return reply.code(400).send({
        error: "split_mismatch",
        message: `Наличные и перевод должны покрыть остаток (${due.toLocaleString("ru-RU")} ₽).`,
      });
    }
    // Способ аренды — по большей доле: его берут продления и пересчёты.
    const mainMethod = split
      ? split.cash >= split.transfer
        ? ("cash" as const)
        : ("transfer" as const)
      : d.paymentMethod;
    // v0.4.60: snapshot пробега скутера на момент выдачи. Используется
    // в шаблонах актов выдачи через {rental.mileageAtStart} — иначе
    // {scooter.mileage} рендерил бы live-значение, которое после
    // возврата уже изменено и не соответствует моменту выдачи.
    let scooterMileageSnapshot: number | null = null;
    if (d.scooterId) {
      const [s] = await db
        .select({ mileage: scooters.mileage })
        .from(scooters)
        .where(eq(scooters.id, d.scooterId));
      scooterMileageSnapshot = s?.mileage ?? null;
    }
    const row = await db.transaction(async tx => {
      const walletLots = await walletUse(tx, d.clientId, fromBalance);
      if (fromBalance) {
        await assertAllowed(tx,"rental");
        await spendBalance(tx, d.clientId, fromBalance, d.expectedBalance);
        const [busy] = await tx.select({ id: rentals.id }).from(rentals)
          .where(and(eq(rentals.scooterId, d.scooterId!), eq(rentals.status, "active"), isNull(rentals.archivedAt)));
        if (busy) paymentConflict("Скутер уже выдан. Проверьте активные аренды.");
      }
      const [row] = await tx
        .insert(rentals)
        .values({
          clientId: d.clientId,
          scooterId: d.scooterId ?? null,
          parentRentalId: d.parentRentalId ?? null,
          status: initialStatus,
          sourceChannel: d.sourceChannel ?? null,
          tariffPeriod: d.tariffPeriod,
          rate: d.rate,
          rateUnit: d.rateUnit ?? "day",
          deposit: d.deposit ?? 2000,
          // v0.4.49: snapshot для проверки «нужно ли пополнить залог».
          // Любое списание уменьшает deposit, depositOriginal — константа
          // на момент выдачи. Если depositItem — оригинал не нужен.
          depositOriginal:
            d.depositItem ? 0 : (d.deposit ?? 2000),
          depositItem: d.depositItem ?? null,
          startAt: new Date(d.startAt),
          endPlannedAt: new Date(d.endPlannedAt),
          days: d.days,
          sum: d.sum,
          paymentMethod: mainMethod,
          paymentSplit: split,
          equipment: d.equipment ?? [],
          equipmentJson: (d.equipmentJson ?? []) as unknown as object,
          customTariff: d.customTariff ?? false,
          mileageAtStart: scooterMileageSnapshot,
          note: d.note ?? null,
        })
        .returning();
      if (!row) throw new Error("insert failed");

      // Авто-платёж за аренду: если статус сразу «выдана» (active/overdue/
      // returning), значит клиент уже оплатил при выдаче — фиксируем платёж
      // как paid. Раньше платёж создавался отдельным шагом «Подтвердить
      // оплату», но этот функционал убран по решению заказчика: «если
      // аренда есть — значит оплачена».
      if (issued && row.sum > 0) {
        const note = "Оплата аренды при выдаче";
        const parts: { amount: number; method: typeof row.paymentMethod; note: string }[] = [];
        if (fromBalance) parts.push({ amount: fromBalance, method: "deposit", note: note + " · с депозита клиента" });
        if (split) {
          parts.push({ amount: split.cash, method: "cash", note }, { amount: split.transfer, method: "transfer", note });
        } else if (due) parts.push({ amount: due, method: row.paymentMethod, note });
        const paidAt = new Date();
        await tx.insert(payments).values(
          parts.map((p) => ({
            rentalId: row.id,
            type: "rent" as const,
            amount: p.amount,
            method: p.method,
            paid: true,
            paidAt,
            note: p.note,
            // Снимок для «отката создания аренды в день»: kind=created.
            // Откат архивирует аренду и удаляет платежи создания.
            receivedByUserId: req.user?.userId,
            rollbackSnapshot: { kind: "created", walletLots, depositSpent: fromBalance, clientId: d.clientId } as unknown as object,
          })),
        );
      }

      return row;
    });

    const summary = await summaryForRental(row.id);
    // v0.9.7: снимок «тела аренды» в meta — чтобы в истории и финдетализации
    // видеть из чего складывается сумма (аренда + экипировка + залог).
    const compEquip = (
      (row.equipmentJson ?? []) as Array<{
        name?: string;
        price?: number;
        free?: boolean;
      }>
    ).map((e) => ({
      name: e.name ?? "",
      price: e.price ?? 0,
      free: e.free !== false,
    }));
    await logActivity(req, {
      entity: "rental",
      entityId: row.id,
      action: "created",
      summary: `Создана аренда ${summary}${fromBalance ? ` · с депозита ${fromBalance} ₽ · доплата ${due} ₽` : ""}`,
      meta: {
        ...(fromBalance ? { depositSpent: fromBalance, received: due } : {}),
        composition: {
          rate: row.rate, scooterId:row.scooterId, tariffPeriod:row.tariffPeriod,
          rateUnit: row.rateUnit,
          days: row.days,
          sum: row.sum,
          deposit: row.deposit,
          customTariff: row.customTariff,
          equipment: compEquip,
        },
        // Способ оплаты — только если при создании реально взяли платёж
        // (issued && sum>0). Создание «в долг» метод не пишет.
        method: issued && row.sum > 0 ? (split ? "mixed" : row.paymentMethod) : undefined,
        split: issued && row.sum > 0 && split ? split : undefined,
      },
    });
    return reply.code(201).send(row);
  });

  app.patch<{ Params: { id: string } }>("/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const parsed = PatchRentalBody.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "validation", issues: parsed.error.issues });
    }
    const [before] = await db.select().from(rentals).where(eq(rentals.id, id));
    if (!before) return reply.code(404).send({ error: "not found" });

    if (before.status === "active" && parsed.data.status !== "completed" &&
        ((parsed.data.days ?? before.days) > before.days ||
          (parsed.data.endPlannedAt && new Date(parsed.data.endPlannedAt) > before.endPlannedAt)) &&
        !await requireResidence(reply, {clientId:before.clientId})) return reply;

    // 22.10 (обходы ключа): PATCH менял скутер аренды напрямую — мимо замены
    // (без записи замены, без пробега и без ключа на категорию снятого).
    // Интерфейс так не делает; скутер меняется только «Заменой».
    if (
      parsed.data.scooterId !== undefined &&
      parsed.data.scooterId !== before.scooterId
    ) {
      return reply.code(409).send({
        error: "use_swap",
        message: "Скутер в аренде меняется только через «Заменить скутер».",
      });
    }

    // Закрытие и его отмена сверяют фактическую дату, акты и возвраты.
    // Обычное редактирование не должно обходить этот расчёт.
    if ((parsed.data.status && parsed.data.status !== before.status) ||
        (parsed.data.depositReturned !== undefined && parsed.data.depositReturned !== before.depositReturned) ||
        (parsed.data.endActualAt !== undefined &&
          (parsed.data.endActualAt ? Date.parse(parsed.data.endActualAt) : null) !== (before.endActualAt?.getTime() ?? null)))
      return reply.code(409).send({
        error: "invalid_status_transition",
        message: "Используйте «Закрыть аренду» или «Отменить завершение», чтобы сверить расчёт и возврат залога.",
      });
    // Не перезаписываем статус, если к моменту сохранения аренду уже сдали.
    delete parsed.data.status;
    delete parsed.data.depositReturned;
    delete parsed.data.endActualAt;

    // v0.2.97: запрет переназначить аренду на скутер у которого уже есть
    // открытая аренда. Раньше POST /rentals защищался, а PATCH — нет,
    // что плодило дубли «две active аренды на одном скутере». Если
    // оператор хочет именно подменить скутер активной аренды — для этого
    // есть отдельный POST /:id/swap-scooter (с правильной транзакцией).
    if (
      parsed.data.scooterId !== undefined &&
      parsed.data.scooterId !== null &&
      parsed.data.scooterId !== before.scooterId
    ) {
      const targetScooterId = parsed.data.scooterId;
      // v0.4.44: добавлен фильтр archived_at IS NULL — см. комментарий
      // в POST /. Архивные записи не должны блокировать переназначение.
      const conflict = await db
        .select({ id: rentals.id, status: rentals.status })
        .from(rentals)
        .where(
          and(
            eq(rentals.scooterId, targetScooterId),
            sql`${rentals.id} <> ${id}`,
            sql`${rentals.status} = 'active'`,
            isNull(rentals.archivedAt),
          ),
        );
      if (conflict.length > 0) {
        const r = conflict[0]!;
        return reply.code(409).send({
          error: "scooter_busy",
          message: `Скутер уже в открытой аренде (#${r.id}, статус ${r.status}). Сначала закройте её или используйте «Заменить скутер».`,
          rentalId: r.id,
        });
      }
    }

    const { periodRefund: refund, rentPaymentId, ...fields } = parsed.data;
    const periodEdit = fields.sum !== undefined || fields.days !== undefined || !!fields.endPlannedAt;
    if (periodEdit && !assertFinancialRole(req, reply)) return reply;
    const delta = before.sum - (fields.sum ?? before.sum);
    if (periodEdit && (before.status !== "active" || before.archivedAt ||
        (fields.days ?? before.days) > before.days || delta < 0 ||
        (fields.endPlannedAt && localDay(new Date(fields.endPlannedAt)) > localDay(before.endPlannedAt)))) {
      return reply.code(409).send({error:"paid_extension_required",message:"Продление и доплату оформите через «Принять оплату»."});
    }
    if ((refund?.amount ?? 0) !== delta || (refund && (!fields.endPlannedAt || !fields.days))) {
      return reply.code(409).send({error:"check_period",message:"Сумма изменилась. Проверьте стоимость и способ возврата."});
    }
    const summary = await summaryForRental(id);
    if (refund && !await requireDirectorApproval(app,req,reply,"period_refund",async()=>({
      summary:"Коррекция периода · " + summary,
      facts:[{label:"Новый срок",value:fields.days + " дн."},
        {label:refund.destination==="cash"?"Выдать клиенту":"Вернуть на депозит",value:parkingMoney(delta)}],
    }))) return reply;
    const patch: Record<string, unknown> = { ...fields };
    if (parsed.data.equipmentJson) patch.equipment = parsed.data.equipmentJson.map((item) => item.name);
    if (parsed.data.startAt)
      patch.startAt = new Date(parsed.data.startAt);
    if (parsed.data.endPlannedAt)
      patch.endPlannedAt = new Date(parsed.data.endPlannedAt);
    patch.updatedAt = sql`now()`;
    return db.transaction(async tx => {
    const [locked] = await tx.select().from(rentals).where(eq(rentals.id,id)).for("update");
    if (!locked || (periodEdit && (locked.sum !== before.sum || locked.days !== before.days ||
        locked.status !== before.status || locked.clientId !== before.clientId || locked.archivedAt ||
        locked.endPlannedAt.getTime() !== before.endPlannedAt.getTime()))) paymentConflict();
    if (refund) {
      // Не изменяем задним числом ни один чек. Возврат — отдельное движение.
      const receipts = await tx.select().from(payments).where(eq(payments.rentalId,id)).for("update");
      const received = receipts.filter(p=>p.type==="rent" && p.paid).reduce((a,p)=>a+p.amount,0);
      const returned = receipts.filter(p=>p.type==="refund" && p.paid && p.note?.startsWith("Коррекция периода")).reduce((a,p)=>a+p.amount,0);
      if (received-returned < before.sum || (rentPaymentId && !receipts.some(p=>p.id===rentPaymentId &&
          p.paid && p.type==="rent" && p.amount>=delta))) paymentConflict("Не удалось подтвердить оплату периода. Проверьте историю платежей.");
      const [movement] = await tx.insert(payments).values({rentalId:id,type:"refund",amount:delta,
        method:refund.destination,paid:true,paidAt:new Date(),receivedByUserId:req.user.userId,
        note:"Коррекция периода · " + (refund.destination==="cash" ? "выдано клиенту" : "на депозит")}).returning({id:payments.id});
      if (refund.destination==="deposit") {
        await tx.update(clients).set({depositBalance:sql`${clients.depositBalance} + ${delta}`}).where(eq(clients.id,before.clientId));
        const lot=await registerSurplus(tx,before.clientId,id,delta,"period");
        await logActivity(req,{entity:"client",entityId:before.clientId,action:"deposit_charged",
          summary:"Коррекция периода #"+id+" · на депозит +"+parkingMoney(delta),
          meta:{amount:delta,rentalId:id,source:"period",surplusId:lot.id,paymentId:movement?.id}},tx);
      }
    }
    const [row] = await tx.update(rentals).set(patch).where(eq(rentals.id,id)).returning();
    if (!row) paymentConflict();
    {
      // v0.7.16: собираем структурированный diff изменённых полей, чтобы
      // в ленте показывать «Тариф: 500 → 600 ₽», «Дата возврата: …» и т.п.
      const editDiff: DiffPayload = {};
      const dateOnly = (v: unknown): string | null =>
        v ? new Date(v as string).toISOString().slice(0, 10) : null;
      if (parsed.data.rate !== undefined && parsed.data.rate !== before.rate) {
        editDiff.rate = {
          label: "Тариф",
          from: before.rate,
          to: parsed.data.rate,
          kind: "money",
        };
      }
      if (parsed.data.sum !== undefined && parsed.data.sum !== before.sum) {
        editDiff.sum = {
          label: "Сумма аренды",
          from: before.sum,
          to: parsed.data.sum,
          kind: "money",
        };
      }
      if (parsed.data.days !== undefined && parsed.data.days !== before.days) {
        editDiff.days = {
          label: "Срок",
          from: before.days,
          to: parsed.data.days,
          kind: "number",
          suffix: "дн",
        };
      }
      if (parsed.data.deposit !== undefined && parsed.data.deposit !== before.deposit) {
        editDiff.deposit = {
          label: "Залог",
          from: before.deposit,
          to: parsed.data.deposit,
          kind: "money",
        };
      }
      if (
        parsed.data.endPlannedAt !== undefined &&
        dateOnly(parsed.data.endPlannedAt) !==
          dateOnly(before.endPlannedAt as unknown)
      ) {
        editDiff.endPlanned = {
          label: "Дата возврата",
          from: dateOnly(before.endPlannedAt as unknown),
          to: dateOnly(parsed.data.endPlannedAt),
          kind: "date",
        };
      }
      if (
        parsed.data.startAt !== undefined &&
        dateOnly(parsed.data.startAt) !== dateOnly(before.startAt as unknown)
      ) {
        editDiff.start = {
          label: "Дата начала",
          from: dateOnly(before.startAt as unknown),
          to: dateOnly(parsed.data.startAt),
          kind: "date",
        };
      }
      if (
        parsed.data.depositItem !== undefined &&
        (parsed.data.depositItem ?? "") !== (before.depositItem ?? "")
      ) {
        editDiff.depositItem = {
          label: "Залог-предмет",
          from: before.depositItem ?? "—",
          to: parsed.data.depositItem ?? "—",
          kind: "text",
        };
      }
      // v0.8.x: «Изменить период» продлённой аренды — ясный текст про ВЕТКУ:
      // «Период продления изменён: 05.06–12.06 → 05.06–09.06, N дн, X ₽».
      // dd.MM формат дат, N = новые дни ветки, X = новая сумма ветки.
      const editSummary = refund ? "Коррекция периода " + summary + " · " +
        (refund.destination==="cash" ? "выдано клиенту " : "на депозит ") + parkingMoney(delta)
        : "Отредактирована аренда " + summary;
      await logActivity(req, {
        entity: "rental",
        entityId: id,
        action: "updated",
        summary: editSummary,
        ...(Object.keys(editDiff).length > 0 ? { diff: editDiff } : {}),
      },tx);
    }
    return row;
    });
  });

  /**
   * DELETE /api/rentals/:id
   * Soft-delete: аренда уходит в архив (archivedAt = now()).
   * История клиента и платежи сохраняются, но в основных списках
   * аренда не показывается. Восстановить можно через POST /:id/unarchive.
   *
   * Доступно только creator/director. Удаляется ВНЕ ЗАВИСИМОСТИ от статуса
   * аренды — это сознательное решение заказчика, ответственность за
   * корректность учёта на нём. Активная аренда удалится тоже.
   */
  app.delete<{ Params: { id: string } }>("/:id", async (req, reply) => {
    if (req.user.role !== "creator" && req.user.role !== "director") {
      return reply.code(403).send({ error: "forbidden" });
    }
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    // Пункт 1: удаление аренды — защищённое действие, требует ключ директора.
    if (
      !(await requireDirectorApproval(app, req, reply, "rental_delete", () => {
        const b = (req.body ?? {}) as { reason?: unknown };
        return briefRentalDelete(id, typeof b.reason === "string" ? b.reason.trim() : null);
      }))
    )
      return reply;

    // v0.6.51: опциональная причина удаления в архив (напр. «Создано
    // случайно»). Передаётся из карточки аренды; сохраняется в archivedReason
    // и попадает в ленту, чтобы в архиве было видно почему связку убрали.
    const delBody = (req.body ?? {}) as { reason?: unknown };
    const archiveReason =
      typeof delBody.reason === "string" && delBody.reason.trim()
        ? delBody.reason.trim().slice(0, 500)
        : null;

    const [row] = await db.select().from(rentals).where(eq(rentals.id, id));
    if (!row) return reply.code(404).send({ error: "not found" });
    // Различаем «уже удалена вручную» (archivedBy != null) и «авто-архив»
    // (archivedAt != null, archivedBy == null — связка ушла в архив при
    // extend/swap старой архитектуры). Второе — нормальная связка цепочки,
    // её должно быть можно убрать из цепочки через кнопку «удалить».
    if (row.archivedBy) {
      return reply.code(409).send({ error: "already_archived" });
    }

    // v0.4.36: блокируем soft-delete если по аренде остался непогашенный
    // долг по ущербу или открытый damage_report без agreement. Иначе
    // оператор «архивирует» аренду — в дашборде долг исчезает, но акт
    // ущерба остаётся в БД и потом всплывает рассинхрон. Если нужно
    // правда снести вместе с долгом — есть hard-delete /purge/:id.
    const damageRows = await db
      .select({
        id: damageReports.id,
        total: damageReports.total,
        depositCovered: damageReports.depositCovered,
        clientAgreement: damageReports.clientAgreement,
      })
      .from(damageReports)
      .where(eq(damageReports.rentalId, id));
    if (damageRows.length > 0) {
      // Открытый акт ущерба (pending — клиент ещё не отреагировал)
      // блокирует удаление сам по себе.
      const pending = damageRows.filter((d) => d.clientAgreement === "pending");
      if (pending.length > 0) {
        return reply.code(409).send({
          error: "damage_pending",
          message:
            "По аренде есть акт ущерба без реакции клиента — закройте его (согласен/не согласен) перед удалением",
        });
      }
      // Считаем непогашенный долг по ущербу.
      const damagePaid = await db
        .select({
          amount: payments.amount,
          damageReportId: payments.damageReportId,
        })
        .from(payments)
        .where(
          sql`${payments.rentalId} = ${id} AND ${payments.type} = 'damage' AND ${payments.paid} = true`,
        );
      const paidByReport = new Map<number, number>();
      let unassigned = 0;
      for (const p of damagePaid) {
        if (p.damageReportId != null) {
          paidByReport.set(
            p.damageReportId,
            (paidByReport.get(p.damageReportId) ?? 0) + (p.amount ?? 0),
          );
        } else {
          unassigned += p.amount ?? 0;
        }
      }
      const debt = damageRows.reduce((s, d) => {
        const reportPaid = paidByReport.get(d.id) ?? 0;
        const myDebt = Math.max(
          0,
          (d.total ?? 0) - (d.depositCovered ?? 0) - reportPaid,
        );
        return s + myDebt;
      }, 0);
      const totalDebt = Math.max(0, debt - unassigned);
      if (totalDebt > 0) {
        return reply.code(409).send({
          error: "damage_debt",
          message: `По аренде висит непогашенный долг по ущербу ${totalDebt} ₽. Закройте долг или используйте /purge для физического удаления`,
          debt: totalDebt,
        });
      }
    }

    const [u] = await db
      .select({ name: usersTable.name })
      .from(usersTable)
      .where(eq(usersTable.id, req.user.userId));
    const by = u?.name ?? "система";
    // Сшиваем цепочку: дети удаляемой связки переподцепляются к её
    // родителю. Иначе при удалении mid-chain потомки осиротеют —
    // getRentalChainIds их потеряет, цепочка разорвётся.
    await db
      .update(rentals)
      .set({ parentRentalId: row.parentRentalId, updatedAt: sql`now()` })
      .where(eq(rentals.parentRentalId, id));
    // v0.4.36: при ручной архивации live-аренды (active/overdue/returning/
    // new_request/meeting/problem) принудительно ставим статус
    // 'cancelled' — иначе нарушается инвариант «archived ⇒ status ∈
    // {completed, cancelled, completed_damage}». Без этого аренда с
    // archivedAt + status='active' путала фильтры и отчёты.
    // v0.4.37: симметрия с /complete — блокируем DELETE при unpaid
    // swap_fee/fine. Иначе оператор обходит блокировку, нажав «удалить»
    // вместо «завершить» — долг улетает в архив с висящими платежами.
    const unpaidExtras = await db
      .select({ id: payments.id, type: payments.type, amount: payments.amount })
      .from(payments)
      .where(
        sql`${payments.rentalId} = ${id} AND ${payments.paid} = false AND ${payments.type} IN ('swap_fee', 'fine')`,
      );
    if (unpaidExtras.length > 0) {
      const total = unpaidExtras.reduce((s, p) => s + (p.amount ?? 0), 0);
      return reply.code(409).send({
        error: "unpaid_extras",
        message: `По аренде висят неоплаченные ${unpaidExtras.map((p) => p.type).join(", ")} платежи на ${total} ₽. Закройте перед архивацией.`,
        unpaid: unpaidExtras,
      });
    }

    const wasLive = row.status === "active";
    const nextStatus: "active" | "completed" = wasLive ? "completed" : row.status;
    await db
      .update(rentals)
      .set({
        archivedAt: sql`now()`,
        archivedBy: by,
        archivedReason: archiveReason,
        status: nextStatus,
        updatedAt: sql`now()`,
      })
      .where(eq(rentals.id, id));
    // v0.4.37: при cancel живой аренды освобождаем скутер (rental_pool).
    // Иначе скутер остаётся «занятым», в парке не показывается как
    // готовый к выдаче, а оператор не может его выдать новому клиенту.
    if (wasLive && row.scooterId) {
      await db
        .update(scooters)
        .set({ baseStatus: "rental_pool", updatedAt: sql`now()` })
        .where(eq(scooters.id, row.scooterId));
    }

    // Если удаляемая связка БЫЛА «головой» цепочки (т.е. больше не было
    // потомков) и у неё есть родитель, который ушёл в архив автоматически
    // (archivedBy == null — авто-архив при extend / legacy swap) — нужно
    // его возродить. Иначе после удаления head у пользователя в active
    // нет ни одной связки этой аренды, и карточка «пропадает». Бизнес-
    // логика: если новая связка отменена, старая снова становится head.
    //
    // ВАЖНО: возрождать родителя ИМЕЕТ СМЫСЛ только если в цепочке
    // вообще не осталось ни одной active-связки (archivedAt IS NULL).
    // Иначе bulk-delete нескольких head'ов подряд возродит сразу
    // несколько предков → у клиента появятся 2-3 active-аренды в одной
    // серии, что нарушает инвариант «одна active на цепочку».
    const hadChildren = await db
      .select({ id: rentals.id })
      .from(rentals)
      .where(eq(rentals.parentRentalId, id));
    if (hadChildren.length === 0 && row.parentRentalId != null) {
      // Поднимаемся к корню цепочки.
      let rootId = id;
      let parentCursor: number | null = row.parentRentalId;
      let safety = 100;
      while (parentCursor != null && safety-- > 0) {
        const [p] = await db
          .select()
          .from(rentals)
          .where(eq(rentals.id, parentCursor));
        if (!p) break;
        rootId = p.id;
        parentCursor = p.parentRentalId;
      }
      // BFS вниз по дереву, собираем все id цепочки.
      const chainIds = new Set<number>([rootId]);
      const queue: number[] = [rootId];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        const kids = await db
          .select({ id: rentals.id })
          .from(rentals)
          .where(eq(rentals.parentRentalId, cur));
        for (const k of kids) {
          if (!chainIds.has(k.id)) {
            chainIds.add(k.id);
            queue.push(k.id);
          }
        }
      }
      // Есть ли в цепочке (кроме самой удаляемой) хоть одна active-связка?
      const otherIds = [...chainIds].filter((cid) => cid !== id);
      let hasOtherActive = false;
      if (otherIds.length > 0) {
        const otherActive = await db
          .select({ id: rentals.id })
          .from(rentals)
          .where(
            and(
              sql`${rentals.id} IN (${sql.join(
                otherIds.map((x) => sql`${x}`),
                sql`, `,
              )})`,
              isNull(rentals.archivedAt),
            ),
          );
        hasOtherActive = otherActive.length > 0;
      }
      if (!hasOtherActive) {
        const [parent] = await db
          .select()
          .from(rentals)
          .where(eq(rentals.id, row.parentRentalId));
        if (parent && parent.archivedBy == null && parent.archivedAt != null) {
          // v0.5: всегда возрождаем как 'active' — просрочка теперь
          // computed на фронте через effectiveRentalStatus().
          const reborn: "active" = "active";
          // v0.4.38: проверяем что скутер родителя не занят другой
          // активной арендой (через swap-scooter он мог уйти к другой
          // аренде). Если занят — отвязываем (scooterId=null), оператор
          // подберёт новый через UI. Иначе будет инвариант-bust:
          // две live-аренды на одном скутере.
          let parentScooterId: number | null = parent.scooterId ?? null;
          if (parentScooterId != null) {
            const otherOpen = await db
              .select({ id: rentals.id })
              .from(rentals)
              .where(
                and(
                  eq(rentals.scooterId, parentScooterId),
                  sql`${rentals.id} <> ${parent.id}`,
                  sql`${rentals.status} = 'active'`,
                  isNull(rentals.archivedAt),
                ),
              );
            if (otherOpen.length > 0) {
              parentScooterId = null;
            }
          }
          await db
            .update(rentals)
            .set({
              archivedAt: null,
              endActualAt: null,
              status: reborn,
              scooterId: parentScooterId,
              ...(!parentScooterId ? { mileageAtStart: null } : {}),
              updatedAt: sql`now()`,
            })
            .where(eq(rentals.id, parent.id));
        }
      }
    }

    // Пункт 2: оплаты удалённой аренды исключаем из выручки (флагом, не
    // удалением — история платежей сохраняется и видна в карточке).
    // Сумму «сколько ушло из выручки» считаем по тем же правилам, что и
    // выручка: paid, не залог/возврат, не оплата из депозита (кроме
    // deposit_forfeit — удержанный залог был доходом).
    const rentPays = await db
      .select()
      .from(payments)
      .where(eq(payments.rentalId, id));
    const excludedRevenue = rentPays
      .filter(
        (p) =>
          p.paid &&
          !p.excludedFromRevenue &&
          p.type !== "deposit" &&
          p.type !== "refund" &&
          !(p.method === "deposit" && p.type !== "deposit_forfeit"),
      )
      .reduce((s, p) => s + p.amount, 0);
    await db
      .update(payments)
      .set({ excludedFromRevenue: true })
      .where(eq(payments.rentalId, id));

    await logActivity(req, {
      entity: "rental",
      entityId: id,
      action: "archived",
      summary: `Аренда #${String(id).padStart(4, "0")} удалена в архив${archiveReason ? ` · ${archiveReason}` : ""}${excludedRevenue > 0 ? ` · из выручки исключено ${excludedRevenue} ₽` : ""} · подтверждено ключом директора`,
      meta: { directorApproved: true, excludedRevenue, reason: archiveReason },
      diff:
        excludedRevenue > 0
          ? {
              revenue: {
                label: "В выручке от аренды",
                from: excludedRevenue,
                to: 0,
                kind: "money",
              },
            }
          : undefined,
    });
    return reply.code(204).send();
  });

  /**
   * DELETE /api/rentals/scooter-swaps/:swapId — удаляет одну запись
   * замены скутера из scooter_swaps. Используется когда оператор хочет
   * почистить лишние замены вручную через «Изменить аренду». Сама
   * аренда не трогается, scooterId не возвращается на старый — просто
   * чистим историю. Доступ — creator/director.
   *
   * Путь /scooter-swaps/:swapId статичный (без /:id перед ним), чтобы
   * Fastify radix tree не путал его с DELETE /:id.
   */
  app.delete<{ Params: { swapId: string } }>(
    "/scooter-swaps/:swapId",
    async (req, reply) => {
      if (req.user.role !== "creator" && req.user.role !== "director") {
        return reply.code(403).send({ error: "forbidden" });
      }
      const sid = Number(req.params.swapId);
      if (!Number.isFinite(sid))
        return reply.code(400).send({ error: "bad id" });
      const [row] = await db
        .select()
        .from(scooterSwaps)
        .where(eq(scooterSwaps.id, sid));
      if (!row) return reply.code(404).send({ error: "not found" });

      // Проверяем, последняя ли это запись в истории замен этой аренды.
      // Если последняя — отменяем замену: текущий scooterId аренды
      // возвращаем на prevScooterId, текущий скутер уходит в rental_pool
      // (был в repair после свапа). Старшие записи не трогаем — пользователь
      // их удаляет как «чистку истории», физически возврат к более ранним
      // состояниям не делаем.
      const [latest] = await db
        .select({ id: scooterSwaps.id })
        .from(scooterSwaps)
        .where(eq(scooterSwaps.rentalId, row.rentalId))
        .orderBy(desc(scooterSwaps.swapAt))
        .limit(1);
      const isLatest = latest?.id === sid;
      let revertedTo: number | null = null;
      const [refundLog] = await db.select({id:activityLog.id}).from(activityLog)
        .where(and(eq(activityLog.entity,"rental"),eq(activityLog.entityId,row.rentalId),
          eq(activityLog.action,"scooter_swapped"),sql`${activityLog.meta}->>'swapId' = ${String(sid)}`,
          sql`coalesce((${activityLog.meta}->>'refundAmount')::integer,0)>0`)).limit(1);
      if(refundLog) return reply.code(409).send({error:"swap_refund",message:"Отмените замену с возвратом через хронологию аренды."});
      if (isLatest && row.prevScooterId != null) {
        const [rental] = await db
          .select()
          .from(rentals)
          .where(eq(rentals.id, row.rentalId));
        if (rental) {
          // Старый (текущий) скутер аренды — снова свободен.
          if (rental.scooterId != null) {
            await db
              .update(scooters)
              .set({ baseStatus: "rental_pool", updatedAt: sql`now()` })
              .where(eq(scooters.id, rental.scooterId));
          }
          // Снимок выдачи принадлежит снятой машине. При отсутствии
          // истории лучше оставить поле пустым, чем взять одометр другой.
          const [event] = await db.select({ meta: activityLog.meta }).from(activityLog)
            .where(and(eq(activityLog.entity, "rental"), eq(activityLog.entityId, row.rentalId),
              eq(activityLog.action, "scooter_swapped"),
              sql`${activityLog.meta}->>'swapId' = ${String(sid)}`))
            .orderBy(desc(activityLog.id)).limit(1);
          const snapshot = event?.meta as { prevScooterId?: number; mileageAtStartBefore?: number } | null;
          // Возвращаем prev на аренду.
          await db
            .update(rentals)
            .set({
              scooterId: row.prevScooterId,
              mileageAtStart: snapshot?.prevScooterId === row.prevScooterId
                ? snapshot.mileageAtStartBefore ?? null : null,
              updatedAt: sql`now()`,
            })
            .where(eq(rentals.id, row.rentalId));
          revertedTo = row.prevScooterId;
        }
      }

      // Если был payment swap_fee на эту замену — удаляем его (доплата
      // отменяется вместе с самой заменой). Привязки swap_fee→scooter_swaps
      // у нас нет, поэтому ищем последний неоплаченный swap_fee аренды.
      if (isLatest && row.feeAmount > 0) {
        const [feePayment] = await db
          .select()
          .from(payments)
          .where(
            and(
              eq(payments.rentalId, row.rentalId),
              eq(payments.type, "swap_fee"),
              eq(payments.paid, false),
            ),
          )
          .orderBy(desc(payments.createdAt))
          .limit(1);
        if (feePayment) {
          await db.delete(payments).where(eq(payments.id, feePayment.id));
        }
      }

      // ОГРАНИЧЕНИЕ: если откатываемая замена была НА ДЕШЁВУЮ модель, она при
      // совершении могла (а) зачесть висящий swap_fee и/или (б) вернуть разницу
      // в депозит. Здесь это НЕ восстанавливается обратно (scooter_swaps хранит
      // только feeAmount, не canceledFee/refundToDeposit). То есть откат
      // refund-замены вернёт скутер, но не «вернёт» погашенный долг / не снимет
      // депозит. Это согласуется с прежним поведением (депозит и до правки не
      // откатывался) и приемлемо: ручное удаление замены — редкая операция
      // creator/director. Полная симметрия отката — отдельная задача.
      await db.delete(scooterSwaps).where(eq(scooterSwaps.id, sid));
      await logActivity(req, {
        entity: "rental",
        entityId: row.rentalId,
        action: "scooter_swap_deleted",
        summary: isLatest
          ? `Отменена замена в аренде #${String(row.rentalId).padStart(4, "0")} — скутер возвращён к предыдущему`
          : `Удалена запись о замене из истории #${String(row.rentalId).padStart(4, "0")}`,
        meta: {
          swapId: sid,
          prevScooterId: row.prevScooterId,
          newScooterId: row.newScooterId,
          revertedTo,
          isLatest,
        },
      });
      return reply.code(200).send({ revertedTo, isLatest });
    },
  );

  /**
   * GET /api/rentals/:id/scooter-swaps
   *
   * Возвращает историю замен скутера в этой аренде (из таблицы
   * scooter_swaps, заполняется новым in-place /swap-scooter). UI
   * вкладки «Условия» использует это для блока «Ранее в этой аренде».
   * Сортировка: от старых к новым (по swapAt).
   */
  app.get<{ Params: { id: string } }>(
    "/:id/scooter-swaps",
    async (req, reply) => {
      const id = Number(req.params.id);
      if (!Number.isFinite(id))
        return reply.code(400).send({ error: "bad id" });
      const rows = await db
        .select()
        .from(scooterSwaps)
        .where(eq(scooterSwaps.rentalId, id))
        .orderBy(scooterSwaps.swapAt);
      return { items: rows };
    },
  );

  /**
   * POST /api/rentals/:id/reset-chain
   *
   * Жёсткая «очистка» аренды — оставляет в цепочке только корневую
   * (базовую) связку, физически удаляет всех её потомков (продления и
   * замены) вместе с платежами, инспекциями возврата, swap-записями
   * и activity_log. Корень разархивируется и status сбрасывается в
   * active. Используется когда оператор перенакручивал замены/продления
   * и хочет вернуться к чистому состоянию.
   *
   * Доступ — только creator. Операция необратима.
   */
  app.post<{ Params: { id: string } }>(
    "/:id/reset-chain",
    async (req, reply) => {
      if (req.user.role !== "creator") {
        return reply.code(403).send({ error: "creator_only" });
      }
      const id = Number(req.params.id);
      if (!Number.isFinite(id))
        return reply.code(400).send({ error: "bad id" });

      const [start] = await db
        .select()
        .from(rentals)
        .where(eq(rentals.id, id));
      if (!start) return reply.code(404).send({ error: "not found" });

      // Поднимаемся к корню цепочки (обходим parentRentalId до конца).
      // Защита от циклов через лимит итераций — на проде ситуация
      // невозможна, но если БД повреждена не висим вечно.
      let rootId = start.id;
      let parentId = start.parentRentalId;
      let safety = 100;
      while (parentId != null && safety-- > 0) {
        const [parent] = await db
          .select()
          .from(rentals)
          .where(eq(rentals.id, parentId));
        if (!parent) break;
        rootId = parent.id;
        parentId = parent.parentRentalId;
      }

      // BFS вниз — собираем все id потомков корня.
      const allIds: number[] = [rootId];
      const queue: number[] = [rootId];
      while (queue.length > 0) {
        const head = queue.shift()!;
        const kids = await db
          .select({ id: rentals.id })
          .from(rentals)
          .where(eq(rentals.parentRentalId, head));
        for (const k of kids) {
          allIds.push(k.id);
          queue.push(k.id);
        }
      }
      const credited = await db.select().from(returnInspections)
        .where(and(inArray(returnInspections.rentalId, allIds), gt(returnInspections.earlyCredit, 0)));
      if (credited.length) return reply.code(409).send({
        error: "return_credit", message: "Сначала отмените завершение с зачислением на депозит.",
      });
      const [parked] = await db.select({ id: parkingSessions.id }).from(parkingSessions)
        .where(inArray(parkingSessions.rentalId, allIds)).limit(1);
      if (parked && !await requireDirectorApproval(app, req, reply, "parking_rollback", () => ({
        summary: "Сбросить цепочку аренды с паркингом",
        facts: [{ label: "Аренды", value: allIds.map(i => "#" + i).join(", ") }],
      }))) return reply;
      const descendantIds = allIds.filter((x) => x !== rootId);

      // Чистим всё что висит на потомках (и на корне — activity_log).
      const inList = (ids: number[]) =>
        sql.join(
          ids.map((x) => sql`${x}`),
          sql`, `,
        );
      for (const rid of allIds) {
        await db
          .delete(activityLog)
          .where(
            and(
              eq(activityLog.entity, "rental"),
              eq(activityLog.entityId, rid),
            ),
          );
      }
      if (descendantIds.length > 0) {
        await db
          .delete(payments)
          .where(sql`${payments.rentalId} IN (${inList(descendantIds)})`);
        await db
          .delete(returnInspections)
          .where(sql`${returnInspections.rentalId} IN (${inList(descendantIds)})`);
        await db
          .delete(scooterSwaps)
          .where(sql`${scooterSwaps.rentalId} IN (${inList(descendantIds)})`);
        await db
          .delete(rentals)
          .where(sql`${rentals.id} IN (${inList(descendantIds)})`);
      }
      // swap-записи самого корня тоже стираем — историю замен сбрасываем.
      await db.delete(scooterSwaps).where(eq(scooterSwaps.rentalId, rootId));
      // Корень — разархивируем и возвращаем в active.
      await db
        .update(rentals)
        .set({
          archivedAt: null,
          archivedBy: null,
          endActualAt: null,
          status: "active",
          updatedAt: sql`now()`,
        })
        .where(eq(rentals.id, rootId));

      await logActivity(req, {
        entity: "rental",
        entityId: rootId,
        action: "chain_reset",
        summary: `Сброс цепочки аренды #${String(rootId).padStart(4, "0")} — удалено связок: ${descendantIds.length}`,
        meta: { removedRentalIds: descendantIds },
      });

      return reply.code(200).send({ rootId, removed: descendantIds.length });
    },
  );

  /**
   * POST /api/rentals/:id/unarchive — вернуть аренду из архива.
   * Сбрасывает archivedAt/archivedBy.
   */
  app.post<{ Params: { id: string } }>(
    "/:id/unarchive",
    async (req, reply) => {
      if (req.user.role !== "creator" && req.user.role !== "director") {
        return reply.code(403).send({ error: "forbidden" });
      }
      const id = Number(req.params.id);
      if (!Number.isFinite(id))
        return reply.code(400).send({ error: "bad id" });

      const [row] = await db
        .update(rentals)
        .set({ archivedAt: null, archivedBy: null })
        .where(and(eq(rentals.id, id), isNotNull(rentals.archivedAt)))
        .returning();
      if (!row)
        return reply
          .code(404)
          .send({ error: "not found or not archived" });

      // Пункт 2: восстановление возвращает оплаты аренды в выручку.
      const backPays = await db
        .update(payments)
        .set({ excludedFromRevenue: false })
        .where(
          and(
            eq(payments.rentalId, id),
            eq(payments.excludedFromRevenue, true),
          ),
        )
        .returning();
      const returnedRevenue = backPays
        .filter(
          (p) =>
            p.paid &&
            p.type !== "deposit" &&
            p.type !== "refund" &&
            !(p.method === "deposit" && p.type !== "deposit_forfeit"),
        )
        .reduce((s, p) => s + p.amount, 0);

      await logActivity(req, {
        entity: "rental",
        entityId: id,
        action: "unarchived",
        summary: `Аренда #${String(id).padStart(4, "0")} восстановлена из архива${returnedRevenue > 0 ? ` · оплаты возвращены в выручку (${returnedRevenue} ₽)` : ""}`,
        meta: { returnedRevenue },
      });
      return row;
    },
  );

  /**
   * DELETE /api/rentals/:id/purge — ХАРДКОРНОЕ физическое удаление.
   * Только для creator. Удаляет аренду + все связанные платежи +
   * инспекции возврата + ВСЕ записи activity_log по этой аренде —
   * т.е. в системе не остаётся вообще никакого следа. Сам факт
   * удаления тоже НЕ логируется (по требованию заказчика).
   *
   * Операция необратимая. Использовать осознанно.
   */
  // ВАЖНО: путь /purge/:id (а не /:id/purge) — иначе Fastify radix tree
  // конфликтует с уже объявленным DELETE /:id и второй маршрут не
  // регистрируется (молча). Префикс «purge/» делает путь статичным.
  app.delete<{ Params: { id: string } }>(
    "/purge/:id",
    async (req, reply) => {
      if (req.user.role !== "creator") {
        return reply.code(403).send({ error: "creator_only" });
      }
      const id = Number(req.params.id);
      if (!Number.isFinite(id))
        return reply.code(400).send({ error: "bad id" });

      const [row] = await db.select().from(rentals).where(eq(rentals.id, id));
      if (!row) return reply.code(404).send({ error: "not found" });

      // Чистим в обратном порядке зависимостей. v0.4.34: расширено —
      // добавили damage_reports, debt_entries и scooter_swaps. Раньше
      // покупная purge оставляла damage_reports с битым FK на rental_id
      // → /api/damage-reports начинал отдавать 500.
      //   1. activity_log — все записи про эту аренду
      //   2. damage_reports (включая damage_report.payments — каскадно через FK)
      //   3. debt_entries
      //   4. payments
      //   5. return_inspections
      //   6. scooter_swaps
      //   7. сама аренда (после дочерних — FK)
      // Дочерние аренды-продления (parentRentalId = id) тоже зачищаем —
      // иначе останутся осиротевшие записи.
      const childIds = (
        await db
          .select({ id: rentals.id })
          .from(rentals)
          .where(eq(rentals.parentRentalId, id))
      ).map((c) => c.id);
      const allIds = [id, ...childIds];
      const [parked] = await db.select({ id: parkingSessions.id }).from(parkingSessions)
        .where(inArray(parkingSessions.rentalId, allIds)).limit(1);
      if (parked && !await requireDirectorApproval(app, req, reply, "parking_rollback", () => ({
        summary: "Удалить аренду вместе с историей паркинга",
        facts: [{ label: "Аренды", value: allIds.map(i => "#" + i).join(", ") }],
      }))) return reply;


      // 23.10: открытые дела «Должников» по этой аренде закрываем с пометкой —
      // после удаления аренды они остались бы сиротами с суммой без источника.
      await db
        .update(debtors)
        .set({
          stage: "closed_written_off",
          clientStatus: "closed",
          closedAt: new Date(),
          stageEnteredAt: new Date(),
          closedReason: `Аренда #${String(id).padStart(4, "0")} удалена полностью`,
          updatedAt: new Date(),
        })
        .where(
          and(
            inArray(debtors.relatedRentalId, allIds),
            sql`${debtors.stage}::text NOT LIKE 'closed_%'`,
          ),
        );

      for (const rid of allIds) {
        await db
          .delete(activityLog)
          .where(
            and(
              eq(activityLog.entity, "rental"),
              eq(activityLog.entityId, rid),
            ),
          );
        await db
          .delete(damageReports)
          .where(eq(damageReports.rentalId, rid));
        await db
          .delete(debtEntries)
          .where(eq(debtEntries.rentalId, rid));
        await db.delete(payments).where(eq(payments.rentalId, rid));
        await db
          .delete(returnInspections)
          .where(eq(returnInspections.rentalId, rid));
        await db
          .delete(scooterSwaps)
          .where(eq(scooterSwaps.rentalId, rid));
      }
      // Дочерние сначала (FK), потом сама
      if (childIds.length > 0) {
        await db
          .delete(rentals)
          .where(
            sql`${rentals.id} IN (${sql.join(
              childIds.map((c) => sql`${c}`),
              sql`, `,
            )})`,
          );
      }
      await db.delete(rentals).where(eq(rentals.id, id));

      // Сознательно НЕ пишем activity_log про purge — заказчик попросил
      // «нигде инфа не запишется».
      return reply.code(204).send();
    },
  );

  app.get<{ Params: { id: string }; Querystring: { date?: string } }>(
    "/:id/return-quote",
    async (req, reply) => {
      const id = Number(req.params.id);
      const date = z.string().date().safeParse(req.query.date);
      if (!date.success || !Number.isSafeInteger(id)) return reply.code(400).send({ error: "bad_input" });
      const [row] = await db.select().from(rentals).where(eq(rentals.id, id));
      if (!row) return reply.code(404).send({ error: "not_found" });
      const rent = await db.select().from(payments)
        .where(and(eq(payments.rentalId, id), inArray(payments.type, ["rent", "refund"])));
      return earlyReturnQuote(row, date.data, rent);
    },
  );

  // Объединяем парковочный платёж и смену статуса в одно подтверждение.
  // Приёмка сначала запрашивает билет без каких-либо записей в БД.
  const complete = async (req: import("fastify").FastifyRequest<{ Params: { id: string } }>,
                          reply: import("fastify").FastifyReply) => {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
      const parsed = CompleteBody.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: "validation", issues: parsed.error.issues });
      const d = parsed.data;
      if ((d.earlyCredit || d.parkingPayment?.amount) && !assertFinancialRole(req, reply)) return reply;
      const withDamage = (d.damageAmount ?? 0) > 0 || !d.conditionOk;
      const [cur] = await db.select({ scooterId: rentals.scooterId }).from(rentals).where(eq(rentals.id, id));
      const [sc] = cur?.scooterId ? await db.select({ baseStatus: scooters.baseStatus })
        .from(scooters).where(eq(scooters.id, cur.scooterId)) : [];
      const next = d.scooterNextStatus ?? "rental_pool";
      const move = sc && sc.baseStatus !== next && cur?.scooterId;
      if (d.earlyCredit && !d.earlyDestination) return reply.code(409).send({error:"choose_return",message:"Выберите способ возврата за неиспользованные дни."});
      let parkingApprover: string | undefined;
      if (d.earlyCredit && d.earlyDestination==="cash" && await keyRequired("early_cash", req.user.userId)) {
        if (!await requireDirectorApproval(app,req,reply,"early_cash",async()=>({
          summary:"Досрочный возврат · " + await summaryForRental(id),
          facts:[{label:"Дата сдачи",value:parkingDate(d.dateActual)},
            {label:"Выдать наличными за остаток срока",value:parkingMoney(d.earlyCredit!)},
            ...(d.parkingPayment?.amount ? [{label:"Принять за паркинг",value:parkingMoney(d.parkingPayment.amount)}] : []),
            ...(move ? (await briefRentalScooterStatus(id,move,next,"Закрытие аренды")).facts : [])],
        }), decision => { parkingApprover = decision.name; })) return reply;
      } else if (d.parkingPayment?.amount && await keyRequired("parking_paid", req.user.userId)) {
        const { amount, cash } = d.parkingPayment;
        if (!await requireDirectorApproval(app, req, reply, "parking_paid", async () => ({
          summary: `Закрыть аренду #${id} и принять за паркинг ${parkingMoney(amount)}`,
          facts: [
            { label: "Дата сдачи", value: parkingDate(d.dateActual) },
            { label: "Наличные", value: parkingMoney(cash) },
            { label: "Перевод", value: parkingMoney(amount - cash) },
            { label: d.earlyDestination==="cash" ? "Выдать клиенту" : "За неиспользованные дни на депозит", value: parkingMoney(d.earlyCredit ?? 0) },
            ...(move ? (await briefRentalScooterStatus(id, move, next, "Закрытие аренды")).facts : []),
          ],
        }), decision => { parkingApprover = decision.name; })) return reply;
      } else if (move && !await requireDirectorApproval(app, req, reply, "scooter_status_change", () =>
        briefRentalScooterStatus(id, move, next, "Закрытие аренды"))) return reply;
      if (req.routeOptions.url?.endsWith("/approval")) return reply.code(204).send();

      // v0.4.36: блокируем complete если по аренде висят неоплаченные
      // swap_fee/fine платежи. Раньше аренда уезжала в архив с долгом
      // по доплате за свап или штрафом — клиент должен, но в системе
      // запись «висит на завершённой аренде», работать с ней неудобно.
      // Если оператор хочет завершить с непогашенным платежом — его
      // нужно явно списать (forgive-overdue / debt/manual) или принять
      // (PaymentAcceptDialog), либо использовать «Закрыть с ущербом»
      // (complete с damageAmount) — тогда долг будет в damage_report.
      const unpaidExtras = await db
        .select({
          id: payments.id,
          type: payments.type,
          amount: payments.amount,
        })
        .from(payments)
        .where(
          sql`${payments.rentalId} = ${id} AND ${payments.paid} = false AND ${payments.type} IN ('swap_fee', 'fine')`,
        );
      if (unpaidExtras.length > 0) {
        const total = unpaidExtras.reduce((s, p) => s + (p.amount ?? 0), 0);
        return reply.code(409).send({
          error: "unpaid_extras",
          message: `По аренде есть неоплаченные ${unpaidExtras.map((p) => p.type).join(", ")} платежи на сумму ${total} ₽. Примите оплату или спишите перед завершением.`,
          unpaid: unpaidExtras,
        });
      }

      const result = await withCaseLock(async (tx) => {
        const [current] = await tx.select().from(rentals).where(eq(rentals.id, id)).for("update");
        if (!current || current.status !== "active" ||
            (d.expectedClientId !== undefined && d.expectedClientId !== current.clientId) ||
            (d.expectedScooterId !== undefined && current.scooterId !== d.expectedScooterId)) return null;
        // Даже при закрытии без платежа нельзя оставить действующий паркинг
        // или учесть дни после фактической сдачи.
        const sessions = await tx.select().from(parkingSessions)
          .where(eq(parkingSessions.rentalId, id)).for("update");
        if (sessions.some(p => p.status === "active" || (p.days > 0 && p.endDate > d.dateActual))) return null;
        // Даже у старого клиента без полей расчёта проверяем остаток в БД.
        // Решение о возврате нельзя принимать за менеджера.
        if (d.dateActual < moscowDay(current.startAt) || d.dateActual > moscowDay(new Date())) return null;
        const returnedAt = d.dateActual === localDay(new Date()) ? new Date() : new Date(d.dateActual+"T12:00:00+03:00");
        let earlyLotId: number | null = null;
        const earlyCredit = d.earlyCredit ?? 0;
        {
          const rent = await tx.select().from(payments)
            .where(and(eq(payments.rentalId, id), inArray(payments.type, ["rent", "refund"]))).for("update");
          const quote = earlyReturnQuote(current, d.dateActual, rent);
          if (quote.credit > 0 && (d.earlyCredit == null || !d.earlyDestination))
            paymentConflict("Остаток за неиспользованные дни " + parkingMoney(quote.credit) + ". Выберите возврат клиенту или зачисление на депозит.");
          if (earlyCredit !== quote.credit)
            paymentConflict("Изменилась сумма возврата за неиспользованные дни. Обновите расчёт.");
          if (!d.parkingPayment && sessions.some(p => p.amount > p.paidAmount))
            paymentConflict("Остался долг за паркинг. Укажите оплату при сдаче.");
          if (d.parkingPayment) {
            // При сдаче отдельно полученные деньги за стоянку проводим в той
            // же транзакции. При отказе в закрытии не останется частичной оплаты.
            const due = sessions.reduce((sum, p) => sum + Math.max(0, p.amount - p.paidAmount), 0);
            if (due !== d.parkingPayment.amount || d.parkingPayment.cash > due) return null;
            if (due) {
              for (const p of sessions) {
                if (p.amount <= p.paidAmount) continue;
                await tx.update(parkingSessions).set({ paidAmount: p.amount }).where(eq(parkingSessions.id, p.id));
              }
              const cash = d.parkingPayment.cash;
              await insertSplitPayment(tx, {
                rentalId: id, type: "parking", paid: true, paidAt: returnedAt,
                receivedByUserId: req.user?.userId ?? null, note: "Оплата паркинга при возврате",
              }, due, cash === due ? "cash" : cash === 0 ? "transfer" : "mixed", cash, {
                kind: "parking", clientId: current.clientId, depositSpent: 0,
                allocations: sessions.filter(p => p.amount > p.paidAmount)
                  .map(p => ({ sessionId: p.id, amount: p.amount - p.paidAmount })),
              });
              const paid = sessions.filter(p => p.amount > p.paidAmount).map(p => ({
                label: parkingDate(p.startDate) + "–" + parkingDate(p.endDate),
                value: parkingMoney(p.amount - p.paidAmount) + " · долг погашен",
              }));
              const title = `При сдаче принято за паркинг ${parkingMoney(due)} · наличные ${cash} ₽, перевод ${due - cash} ₽`;
              await logActivity(req, { entity: "rental", entityId: id, action: "parking_paid",
                summary: `${title} · аренда #${id} · ${paid.map(f => f.label).join(", ")}` +
                  (parkingApprover ? " · подтверждено директором" : ""),
                meta: { paidOn: d.dateActual, parking: { amount: due }, parkingTitle: title, parkingFacts: paid,
                  ...(parkingApprover ? { directorApproved: true, confirmed: "Подтверждено директором · " + parkingApprover } : {}) },
              }, tx);
            }
          }
          if (earlyCredit > 0 && d.earlyDestination==="cash") {
            await tx.insert(payments).values({rentalId:id,type:"refund",amount:earlyCredit,method:"cash",
              paid:true,paidAt:new Date(),receivedByUserId:req.user.userId,note:"Возврат за неиспользованные дни аренды"});
          } else if (earlyCredit > 0) {
            await tx.update(clients)
              .set({ depositBalance: sql`${clients.depositBalance} + ${earlyCredit}` })
              .where(eq(clients.id, current.clientId));
            earlyLotId=(await registerSurplus(tx,current.clientId,id,earlyCredit,"early")).id;
          }
        }
        // После возврата уже нет динамической просрочки. Остаток становится
        // фиксированной задолженностью, погашаемой через существующий реестр.
        const debtEvents = await tx.select().from(debtEntries).where(eq(debtEntries.rentalId, id)).for("update");
        const {daysCharge,fine:fineLeft,total:fixed} = overdueBill(current, debtEvents, d.dateActual);
        if (fixed > 0) {
          await tx.insert(debtEntries).values({
            rentalId: id, kind: "manual_charge", amount: fixed, appliedToEndPlanned: true,
            comment: "Остаток при возврате " + d.dateActual + " · аренда " + daysCharge + " ₽, штраф " + fineLeft + " ₽",
            createdByUserId: req.user.userId,
          });
        }
        const [r] = await tx
          .update(rentals)
          .set({
            returnReason: d.returnReason?.trim() || null,
            status: "completed",
            endActualAt: new Date(`${d.dateActual}T12:00:00+03:00`),
            depositReturned: d.depositReturned,
            damageAmount: d.damageAmount ?? null,
            // v0.4.48: завершённая аренда НЕ уходит в архив сразу — она
            // получает status='completed' и остаётся видимой в фильтре
            // «Завершены». В архив попадает автоматически при наступлении
            // нового расчётного периода (через scheduler) ИЛИ вручную
            // оператором через DELETE. Раньше /complete сразу ставил
            // archivedAt=now() — оператор не мог посмотреть свежезавершённую
            // аренду в обычном списке, надо было лезть в Архив.
            // С ущербом — НЕ архивируется, остаётся как «проблемная».
            archivedAt: null,
            updatedAt: sql`now()`,
          })
          .where(eq(rentals.id, id))
          .returning();
        if (!r) throw new Error("not found");

        // Скутер возвращается в парк аренды — становится доступным
        // для следующей аренды. Если был ущерб и нужен ремонт — оператор
        // отдельно переводит в "repair" через карточку скутера.
        // v0.4.60: при возврате обновляем пробег скутера если оператор
        // его ввёл. Логируем изменение в activity_log на сущность scooter
        // — это видно в карточке скутера и в общей ленте событий.
        let mileageBefore: number | null = null;
        let mileageAfter: number | null = null;
        if (r.scooterId) {
          // v0.6.1: оператор может выбрать что делать со скутером (ремонт/
          // продажа/разборка/выкуп/назад в парк). Если не указано — старое
          // поведение «обратно в парк».
          const nextStatus = d.scooterNextStatus ?? "rental_pool";
          const setVals: Record<string, unknown> = {
            baseStatus: nextStatus,
            updatedAt: sql`now()`,
          };
          if (
            d.mileageAtReturn != null &&
            Number.isFinite(d.mileageAtReturn) &&
            d.mileageAtReturn >= 0
          ) {
            const [s] = await tx
              .select({ mileage: scooters.mileage })
              .from(scooters)
              .where(eq(scooters.id, r.scooterId));
            mileageBefore = s?.mileage ?? 0;
            // Защита от опечатки: пробег должен только расти. Меньшее
            // значение записываем лишь когда оператор явно отметил, что
            // прежнее было ошибкой (13.10) — иначе не трогаем и логируем.
            if (d.mileageAtReturn >= mileageBefore || d.mileageCorrection) {
              setVals.mileage = d.mileageAtReturn;
              setVals.mileageNeedsCheck = false;
              mileageAfter = d.mileageAtReturn;
            } else {
              mileageAfter = mileageBefore; // не меняем
            }
          }
          await tx
            .update(scooters)
            .set(setVals)
            .where(eq(scooters.id, r.scooterId));
        }

        await tx
          .insert(returnInspections)
          .values({
            rentalId: id,
            inspectedOn: d.dateActual,
            earlyCredit, earlyLotId,
            conditionOk: d.conditionOk,
            equipmentOk: d.equipmentOk,
            depositReturned: d.depositReturned,
            mileageAtReturn: d.mileageAtReturn,
            damageNotes: d.damageNotes ?? null,
          })
          .onConflictDoUpdate({
            target: returnInspections.rentalId,
            set: {
              inspectedOn: d.dateActual,
              earlyCredit, earlyLotId,
              conditionOk: d.conditionOk,
              equipmentOk: d.equipmentOk,
              depositReturned: d.depositReturned,
              mileageAtReturn: d.mileageAtReturn,
              damageNotes: d.damageNotes ?? null,
            },
          });

        // v0.5.1: при завершении с ущербом создаём полноценный
        // damage_report — раньше создавался только payment(type='damage',
        // paid=false) без damage_report, и debt-aggregator его не цеплял
        // (unassignedPaid падал в 0 потому что damageBalance считается по
        // damage_reports). Из-за этого после /complete долг по ущербу
        // не отображался — оператор завершал аренду «без видимого долга»
        // и сумма пропадала. Теперь создаётся настоящий акт с одной
        // авто-позицией; оператор позже может его отредактировать через
        // обычный DamageReportDialog и добавить позиции из прейскуранта.
        if (withDamage && d.damageAmount && d.damageAmount > 0) {
          const userId = req.user?.userId ?? null;
          const [report] = await tx
            .insert(damageReports)
            .values({
              rentalId: id,
              createdByUserId: userId,
              total: d.damageAmount,
              depositCovered: 0,
              note: d.damageNotes ?? "Ущерб зафиксирован при возврате",
              // 23.10: срок оплаты по акту (п. 2.3.15) — 7 дней.
              payDueDate: addDaysYmd(mskTodayYmd(), 7),
            })
            .returning();
          if (report) {
            await tx.insert(damageReportItems).values({
              reportId: report.id,
              priceItemId: null,
              name: "Ущерб при возврате",
              originalPrice: d.damageAmount,
              finalPrice: d.damageAmount,
              quantity: 1,
              comment: d.damageNotes ?? null,
              sortOrder: 0,
            });
          }
        }
        // v0.4.34/v0.5: при возврате залога создаём payment(type='refund')
        // чтобы отразить выплату в учёте. Refund исключён из revenue.
        // Чеклист «depositReceived» удалён — наличие deposit-платежа
        // проверяем по payments напрямую.
        const [depPay] = await tx
          .select({ id: payments.id })
          .from(payments)
          .where(
            and(eq(payments.rentalId, id), eq(payments.type, "deposit")),
          )
          .limit(1);
        if (d.depositReturned && (r.deposit ?? 0) > 0 && depPay) {
          // Проверяем что для этой аренды нет уже созданного refund
          // (idempotent на случай повторного вызова /complete).
          const [existing] = await tx
            .select({ id: payments.id })
            .from(payments)
            .where(
              and(
                eq(payments.rentalId, id),
                eq(payments.type, "refund"),
                eq(payments.note, "Залог возвращён клиенту при сдаче"),
              ),
            )
            .limit(1);
          if (!existing) {
            await tx.insert(payments).values({
              rentalId: id,
              type: "refund",
              amount: r.deposit,
              method: "cash",
              paid: true,
              paidAt: returnedAt,
              receivedByUserId: req.user.userId,
              note: "Залог возвращён клиенту при сдаче",
            });
          }
        }
        // В форме сдачи акт создаётся отдельно до оплаты. Сверяемся с БД,
        // чтобы не продублировать начисление и не показать «ущерб 0 ₽».
        const reports = await tx.select({
          id: damageReports.id, total: damageReports.total, depositCovered: damageReports.depositCovered,
        }).from(damageReports).where(eq(damageReports.rentalId, id)).orderBy(damageReports.id);
        const damageInfo = reports.length
          ? reports.map(a => `акт №${a.id} на ${parkingMoney(a.total)}` +
              (a.depositCovered ? `, из залога ${parkingMoney(a.depositCovered)}` : "")).join(" · ")
          : withDamage ? "отмечены повреждения без оценки" : "без ущерба";
        await syncCases(tx, id);
        const summary = await summaryForRental(id, tx);
        await logActivity(req, {
          entity: "rental",
          entityId: id,
          action: "completed",
          summary: `Завершена аренда ${summary} · ${damageInfo}${r.deposit > 0
            ? ` · остаток залога ${parkingMoney(r.deposit)} ${d.depositReturned ? "возвращён клиенту" : "удержан"}` : ""}${earlyCredit ? ` · досрочный возврат, ${d.earlyDestination==="cash" ? "выдано наличными " : "на депозит +"}${earlyCredit} ₽` : ""}${d.returnReason ? ` · причина возврата: ${d.returnReason}` : ""}${d.breakdownReason && d.scooterNextStatus === "repair" ? ` · в ремонт: ${d.breakdownReason}` : ""}`,
          diff: {
            status: {
              label: "Статус",
              from: "active",
              to: "completed",
              kind: "text",
            },
            ...(mileageBefore != null && mileageAfter != null
              ? {
                  mileage: {
                    label: "Пробег",
                    from: mileageBefore,
                    to: mileageAfter,
                    kind: "number",
                    suffix: "км",
                  },
                }
              : {}),
            ...(withDamage && d.damageAmount && d.damageAmount > 0
              ? {
                  damage: {
                    label: "Ущерб",
                    from: 0,
                    to: d.damageAmount,
                    kind: "money",
                  },
                }
              : {}),
          },
          // Судьба залога при сдаче — чтобы по хронологии было видно, вернули
          // клиенту или удержали и сколько (структурно, а не только в summary).
          meta: {
            dateActual: d.dateActual, earlyCredit: earlyCredit, earlyLotId, earlyDestination:d.earlyDestination,
            parkingPayment: d.parkingPayment,
            damageReports: reports,
            deposit: {
              returned: !!d.depositReturned,
              amount: r.deposit ?? 0,
            },
          },
        }, tx);
        return {
          rental: r,
          earlyCredit,
          scooterId: r.scooterId,
          mileageBefore,
          mileageAfter,
        };
      });

      if (!result) return reply.code(409).send({
        error: "rental_changed", message: "Изменились условия аренды, пробег или расчёт. Откройте карточку заново.",
      });
      // 22.10: скутер сдали в ремонт — открываем ремонт с причиной поломки
      // (видна в карточке скутера, вкладка «Ремонты», и в разделе «Ремонты»).
      if (result.scooterId && (d.scooterNextStatus ?? "rental_pool") === "repair") {
        try {
          await ensureRepairJobForScooter({
            scooterId: result.scooterId,
            rentalId: id,
            createdByUserId: req.user?.userId ?? null,
            breakdownReason: d.breakdownReason ?? null,
          });
        } catch (e) {
          req.log?.warn?.({ err: e }, "ensureRepairJobForScooter (complete) failed");
        }
      }
      // v0.4.60: лог изменения пробега скутера (на сущность scooter,
      // чтобы запись была видна в карточке скутера и в его таймлайне).
      if (
        result.scooterId &&
        result.mileageBefore != null &&
        result.mileageAfter != null
      ) {
        if (result.mileageAfter > result.mileageBefore) {
          await logActivity(req, {
            entity: "scooter",
            entityId: result.scooterId,
            action: "mileage_updated",
            summary: `Пробег: ${result.mileageBefore.toLocaleString("ru-RU")} → ${result.mileageAfter.toLocaleString("ru-RU")} км (+${(result.mileageAfter - result.mileageBefore).toLocaleString("ru-RU")} после аренды #${id})`,
            meta: {
              before: result.mileageBefore,
              after: result.mileageAfter,
              delta: result.mileageAfter - result.mileageBefore,
              rentalId: id,
            },
          });
        } else if (result.mileageAfter < result.mileageBefore) {
          // 13.10: оператор отметил, что прежний пробег был ошибкой.
          await logActivity(req, {
            entity: "scooter",
            entityId: result.scooterId,
            action: "mileage_corrected",
            summary: `Пробег исправлен при возврате аренды #${id}: ${result.mileageBefore.toLocaleString("ru-RU")} → ${result.mileageAfter.toLocaleString("ru-RU")} км (прежнее значение — ошибка)`,
            meta: {
              before: result.mileageBefore,
              after: result.mileageAfter,
              rentalId: id,
              diff: { mileage: { from: result.mileageBefore, to: result.mileageAfter } },
            },
          });
        } else if (
          d.mileageAtReturn != null &&
          d.mileageAtReturn < result.mileageBefore
        ) {
          // Оператор ввёл меньше текущего — мы не обновили, но залогируем
          // факт попытки чтобы было видно при разборе.
          await logActivity(req, {
            entity: "scooter",
            entityId: result.scooterId,
            action: "mileage_skip",
            summary: `Пробег при возврате аренды #${id} (${d.mileageAtReturn.toLocaleString("ru-RU")} км) меньше текущего (${result.mileageBefore.toLocaleString("ru-RU")} км) — не обновлён`,
            meta: {
              entered: d.mileageAtReturn,
              current: result.mileageBefore,
              rentalId: id,
            },
          });
        }
      }
      return result.rental;
  };
  app.post<{ Params: { id: string } }>("/:id/complete/approval", complete);
  app.post<{ Params: { id: string } }>("/:id/complete", complete);

  /**
   * POST /api/rentals/:id/revert-completion
   *
   * v0.5.1: возврат завершённой аренды обратно в active. На случай если
   * оператор случайно нажал «Завершить» или клиент передумал возвращать.
   *
   * Что делает:
   *  • status='completed' → 'active'
   *  • endActualAt → null
   *  • depositReturned, damageAmount → null
   *  • archivedAt → null (если был выставлен)
   *  • удаляет return_inspections запись
   *  • удаляет refund-платежи если были созданы при /complete
   *  • скутер возвращается в 'rental_pool' (если был в этой аренде)
   *
   * НЕ трогает damage_reports — если оператор создал акт ущерба при
   * завершении, акт остаётся, его можно удалить/изменить отдельно.
   */
  // Возобновление из меню — штатная операция. Кнопка отката в истории доступна только директору.
  const resumeRental = (fromHistory: boolean) => async (
    req: import("fastify").FastifyRequest<{Params:{id:string}}>,
    reply: import("fastify").FastifyReply,
  ) => {
      if (fromHistory ? !assertRentalRollback(req, reply) : !assertFinancialRole(req, reply)) return reply;
      const id = Number(req.params.id);
      if (!Number.isFinite(id))
        return reply.code(400).send({ error: "bad id" });
      const [rental] = await db
        .select()
        .from(rentals)
        .where(eq(rentals.id, id));
      if (!rental) return reply.code(404).send({ error: "not found" });
      if (rental.status !== "completed") {
        return reply
          .code(409)
          .send({ error: "not_completed", current: rental.status });
      }
      const reversal = await db.transaction(async (tx) => {
        const [locked] = await tx.select().from(rentals).where(eq(rentals.id, id)).for("update");
        if (!locked || locked.status !== "completed") return null;
        if (fromHistory) await checkReceipt(tx,req,id,{completed:true});
        const [inspection] = await tx.select().from(returnInspections).where(eq(returnInspections.rentalId, id));
        const [fixed] = await tx.select().from(debtEntries).where(and(eq(debtEntries.rentalId, id),
          eq(debtEntries.kind, "manual_charge"), eq(debtEntries.appliedToEndPlanned, true)));
        if (fixed) {
          const [settled] = await tx.select().from(debtEntries).where(and(eq(debtEntries.rentalId, id),
            eq(debtEntries.kind, "manual_forgive"), sql`${debtEntries.id} > ${fixed.id}`));
          if (settled) return null;
        }
        const [cashReturn] = await tx.select({id:payments.id}).from(payments).where(and(eq(payments.rentalId,id),
          eq(payments.type,"refund"),eq(payments.note,"Возврат за неиспользованные дни аренды")));
        if (cashReturn) paymentConflict("По аренде выданы деньги. Сначала сверьте возврат с директором.");
        const credit = inspection?.earlyCredit ?? 0;
        if (credit > 0 && inspection?.earlyLotId) {
          await reverseSwapCredit(tx,locked.clientId,credit,inspection.earlyLotId,"early");
        } else if (credit > 0) {
          const [debited] = await tx.update(clients)
            .set({ depositBalance: sql`${clients.depositBalance} - ${credit}` })
            .where(and(eq(clients.id, locked.clientId), sql`${clients.depositBalance} >= ${credit}`))
            .returning({ id: clients.id });
          if (!debited) return null;
        }
        if (fixed) await tx.delete(debtEntries).where(eq(debtEntries.id, fixed.id));
        await tx
          .update(rentals)
          .set({
            status: "active",
            endActualAt: null,
            depositReturned: null,
            damageAmount: null,
            archivedAt: null,
            archivedBy: null,
            updatedAt: sql`now()`,
          })
          .where(eq(rentals.id, id));
        await tx
          .delete(returnInspections)
          .where(eq(returnInspections.rentalId, id));
        // Удаляем refund-платёж за возврат залога — он был создан в /complete,
        // теперь не актуален.
        const refunds = await tx
          .delete(payments)
          .where(and(eq(payments.rentalId, id), eq(payments.type, "refund"),
            eq(payments.note, "Залог возвращён клиенту при сдаче"))).returning({id:payments.id,amount:payments.amount,method:payments.method,paidAt:payments.paidAt});
        // Скутер обратно в rental_pool (если ещё назначен этой аренде).
        if (rental.scooterId) {
          await tx
            .update(scooters)
            .set({ baseStatus: "rental_pool", updatedAt: sql`now()` })
            .where(eq(scooters.id, rental.scooterId));
        }
        const [original] = await tx.select({id:activityLog.id, userId:activityLog.userId,
          userName:activityLog.userName, createdAt:activityLog.createdAt}).from(activityLog)
          .where(and(eq(activityLog.entity,"rental"),eq(activityLog.entityId,id),eq(activityLog.action,"completed")))
          .orderBy(desc(activityLog.id)).limit(1);
        const returned = refunds.reduce((sum,p)=>sum+p.amount,0);
        await logActivity(req, {
          entity: "rental", entityId: id, action: "revert_completion",
          summary: (fromHistory ? (quickReceipt(req) ? "Быстрая отмена · " : "Откат из хронологии · ") : "") + `Аренда #${id} возвращена из «завершённых» в активные` +
            (credit ? " · отменено зачисление на депозит "+parkingMoney(credit) : "") +
            (returned ? " · отменена запись о возврате залога "+parkingMoney(returned) : ""),
          meta: {source:fromHistory ? (quickReceipt(req) ? "quick_undo" : "history_rollback") : "resume_rental", original, refunds,
            earlyCredit:credit, fixedCharge:fixed ? {id:fixed.id,amount:fixed.amount} : null,
            endActualAt:locked.endActualAt, depositReturned:locked.depositReturned, damageAmount:locked.damageAmount},
          diff: { status:{label:"Статус",from:"completed",to:"active",kind:"text"} },
        }, tx);
        return credit;
      });
      if (reversal === null) return reply.code(409).send({
        error: "cannot_revert", message: "Аренда уже открыта или на депозите недостаточно средств для отмены.",
      });
      const [updated] = await db
        .select()
        .from(rentals)
        .where(eq(rentals.id, id));
      return updated;
  };
  app.post<{Params:{id:string}}>("/:id/revert-completion", resumeRental(false));
  app.post<{Params:{id:string}}>("/:id/rollback-completion", resumeRental(true));

  /**
   * v0.4.57: legacy /extend перенаправлен на inplace-логику.
   *
   * Раньше /extend создавал child rental с parentRentalId — это плодило
   * дочерние записи на каждое продление, ломало UX (одну реальную аренду
   * клиент видел как несколько разных), усложняло KPI и архивацию.
   *
   * Теперь endpoint существует ТОЛЬКО ради совместимости со старым
   * фронтом (рассылка обновления desktop-клиента ещё не дошла до всех).
   * Внутри он делает то же самое, что /extend-inplace: обновляет ту же
   * запись rentals (endPlannedAt, days, sum), создаёт rent-payment.
   * Возвращает обновлённую аренду (тот же id) — старый фронт ждёт
   * объект rental в ответе, intersection с новой моделью совместима.
   */
  app.post<{ Params: { id: string } }>(
    "/:id/extend",
    async (req, reply) => {
      if (!assertFinancialRole(req, reply)) return reply;
      const id = Number(req.params.id);
      if (!Number.isFinite(id))
        return reply.code(400).send({ error: "bad id" });
      if (!await requireResidence(reply, {rentalId:id})) return reply;
      const schema = z
        .object({
          extraDays: z.number().int().positive(),
          newRate: z.number().int().positive(),
          newTariffPeriod: z.enum(["short", "week", "month"]),
          newRateUnit: z.enum(["day", "week"]).optional(),
          autoMarkPaid: z.literal(true),
        })
        .strict();
      const parsed = schema.safeParse(req.body);
      if (!parsed.success)
        return reply
          .code(400)
          .send({ error: "validation", issues: parsed.error.issues });
      const d = parsed.data;

      const result = await db.transaction(async (tx) => {
        const [old] = await tx
          .select()
          .from(rentals)
          .where(eq(rentals.id, id)).for("update");
        if (!old) throw new Error("not found");

        if (old.status !== "active") {
          throw new Error(`extend_blocked_status:${old.status}`);
        }

        // Правка 3: продление учитывает дневную стоимость платной экипировки.
        const equipmentDaily = (
          (old.equipmentJson ?? []) as Array<{
            price?: number;
            free?: boolean;
          }>
        ).reduce((s, it) => s + (it.free ? 0 : it.price ?? 0), 0);

        const extraSum = extensionCost(d.newRate, (d.newRateUnit ?? old.rateUnit) === "week", d.extraDays, equipmentDaily);
        checkMatches(await lookupReceipts(tx,id,localDay(new Date()),
          {amount:extraSum,days:d.extraDays,extensionAmount:extraSum}));

        const newEndPlanned = new Date(
          old.endPlannedAt.getTime() + d.extraDays * 86_400_000,
        );

        const [updated] = await tx
          .update(rentals)
          .set({
            endPlannedAt: newEndPlanned,
            days: old.days + d.extraDays,
            sum: old.sum + extraSum,
            tariffPeriod: d.newTariffPeriod,
            rate: d.newRate,
            rateUnit: d.newRateUnit ?? old.rateUnit,
            status: "active" as const,
            updatedAt: sql`now()`,
          })
          .where(eq(rentals.id, id))
          .returning();
        if (!updated) throw new Error("update failed");

        if (extraSum > 0) {
          const equipNote =
            equipmentDaily > 0
              ? ` · вкл. экипировку ${equipmentDaily} ₽/сут`
              : "";
          await tx.insert(payments).values({
            rentalId: id,
            type: "rent",
            amount: extraSum,
            method: updated.paymentMethod === "deposit" ? "cash" : updated.paymentMethod,
            paid: true,
            paidAt: new Date(),
            note: `продление на ${d.extraDays} дн (оплачено)${equipNote}`,
            // Снимок пред-состояния — для «отката продления в день действия».
            rollbackSnapshot: {
              kind: "extend",
              extraDays: d.extraDays,
              endPlannedAt: old.endPlannedAt.toISOString(),
              days: old.days,
              sum: old.sum,
              tariffPeriod: old.tariffPeriod,
              rate: old.rate,
              rateUnit: old.rateUnit,
              equipmentJson: old.equipmentJson,
              equipment: old.equipment,
            } as unknown as object,
          });
        }
        return updated;
      });

      const summary = await summaryForRental(id);
      await logActivity(req, {
        entity: "rental",
        entityId: id,
        action: "rental_extended",
        summary: `Продление аренды ${summary} на ${d.extraDays} дн (${result.rate} ₽/${result.rateUnit === "week" ? "нед" : "сут"})`,
        meta: {
          extraDays: d.extraDays,
          newRate: d.newRate,
          newRateUnit: d.newRateUnit ?? "day",
          newEndPlannedAt: result.endPlannedAt,
          legacyAlias: true,
        },
      });
      return reply.code(201).send(result);
    },
  );

  /**
   * v0.4.49: POST /api/rentals/:id/extend-inplace — продление БЕЗ chain.
   *
   * В отличие от старого /extend (который создавал child rental с
   * parentRentalId), здесь обновляется текущая аренда:
   *   endPlannedAt += extraDays
   *   days += extraDays
   *   sum += newRate × extraDays (или × недель для weekly)
   * + одна запись payment(type='rent', paid=autoMarkPaid).
   *
   * По бизнес-правке заказчика: «продление = увеличение срока той же
   * аренды, не отдельная активная сущность». Нет «запланированных»
   * аренд, нет cha. История продлений — через activity_log.
   */
  app.post<{ Params: { id: string } }>(
    "/:id/extend-inplace",
    async (req, reply) => {
      if (!assertFinancialRole(req, reply)) return reply;
      const id = Number(req.params.id);
      if (!Number.isFinite(id))
        return reply.code(400).send({ error: "bad id" });
      if (!await requireResidence(reply, {rentalId:id})) return reply;
      const schema = z
        .object({
          extraDays: z.number().int().positive(),
          newRate: z.number().int().positive(),
          newTariffPeriod: z.enum(["short", "week", "month"]),
          newRateUnit: z.enum(["day", "week"]).optional(),
          autoMarkPaid: z.literal(true),
          // #177: экипировка НА НОВЫЙ ПЕРИОД. Если прислана — это полный
          // набор экипировки для продления (может отличаться от текущего:
          // клиент мог что-то вернуть/добавить). Дневная стоимость платной
          // экипировки из этого набора входит в сумму продления, и набор
          // фиксируется как текущая экипировка аренды. Не прислана —
          // считаем по текущей экипировке (back-compat старого desktop-фронта).
          equipmentJson: z.array(EquipmentJsonItem).optional(),
        })
        .strict();
      const parsed = schema.safeParse(req.body);
      if (!parsed.success)
        return reply
          .code(400)
          .send({ error: "validation", issues: parsed.error.issues });
      const d = parsed.data;

      const result = await db.transaction(async (tx) => {
        const [old] = await tx
          .select()
          .from(rentals)
          .where(eq(rentals.id, id)).for("update");
        if (!old) throw new Error("not found");

        if (old.status !== "active") {
          throw new Error(`extend_blocked_status:${old.status}`);
        }

        // #177: дневная стоимость платной экипировки продления.
        // Источник — присланный набор (extEquipment) если он есть, иначе
        // текущая экипировка аренды. Считается за дни продления (× extraDays
        // ниже), НЕ за остаток текущего периода.
        const extEquip = d.equipmentJson ?? null;
        const equipmentDaily = (
          (extEquip ?? old.equipmentJson ?? []) as Array<{
            price?: number;
            free?: boolean;
          }>
        ).reduce((s, it) => s + (it.free ? 0 : it.price ?? 0), 0);

        const extraSum = extensionCost(d.newRate, (d.newRateUnit ?? old.rateUnit) === "week", d.extraDays, equipmentDaily);
        checkMatches(await lookupReceipts(tx,id,localDay(new Date()),
          {amount:extraSum,days:d.extraDays,extensionAmount:extraSum}));

        const newEndPlanned = new Date(
          old.endPlannedAt.getTime() + d.extraDays * 86_400_000,
        );

        const [updated] = await tx
          .update(rentals)
          .set({
            endPlannedAt: newEndPlanned,
            days: old.days + d.extraDays,
            sum: old.sum + extraSum,
            // tariffPeriod / rate / rateUnit — обновляем на новые значения
            // (если оператор сменил тариф для продления, считаем что
            // продлевается уже по новому до следующего изменения).
            tariffPeriod: d.newTariffPeriod,
            rate: d.newRate,
            rateUnit: d.newRateUnit ?? old.rateUnit,
            // #177: если прислан набор экипировки нового периода — фиксируем
            // его как текущую экипировку (replace) + синхронизируем legacy
            // text-массив имён. Инвариант суммы держим: equipmentDaily из
            // ЭТОГО набора уже учтён в extraSum выше (sum += extraSum) и в
            // rent-платеже ниже. Набор не прислан — экипировку не трогаем.
            ...(extEquip
              ? {
                  equipmentJson: extEquip as unknown as object,
                  equipment: extEquip.map((it) => it.name),
                }
              : {}),
            // v0.5: статус остаётся 'active'.
            status: "active" as const,
            updatedAt: sql`now()`,
          })
          .where(eq(rentals.id, id))
          .returning();
        if (!updated) throw new Error("update failed");

        if (extraSum > 0) {
          const equipNote =
            equipmentDaily > 0
              ? ` · вкл. экипировку ${equipmentDaily} ₽/сут`
              : "";
          await tx.insert(payments).values({
            rentalId: id,
            type: "rent",
            amount: extraSum,
            method: updated.paymentMethod === "deposit" ? "cash" : updated.paymentMethod,
            paid: true,
            paidAt: new Date(),
            note: `продление на ${d.extraDays} дн (оплачено)${equipNote}`,
            // Снимок пред-состояния — для «отката продления в день действия».
            rollbackSnapshot: {
              kind: "extend",
              extraDays: d.extraDays,
              endPlannedAt: old.endPlannedAt.toISOString(),
              days: old.days,
              sum: old.sum,
              tariffPeriod: old.tariffPeriod,
              rate: old.rate,
              rateUnit: old.rateUnit,
              equipmentJson: old.equipmentJson,
              equipment: old.equipment,
            } as unknown as object,
          });
        }
        return { updated, old, extraSum };
      });

      const summary = await summaryForRental(id);
      await logActivity(req, {
        entity: "rental",
        entityId: id,
        action: "rental_extended",
        summary: `Продление аренды ${summary} на ${d.extraDays} дн (${result.updated.rate} ₽/${result.updated.rateUnit === "week" ? "нед" : "сут"})`,
        meta: {
          extraDays: d.extraDays,
          newRate: d.newRate,
          newRateUnit: result.updated.rateUnit,
          composition:{rate:result.updated.rate,rateUnit:result.updated.rateUnit,days:d.extraDays,sum:result.extraSum,
            equipment:result.updated.equipmentJson,scooterId:result.updated.scooterId,tariffPeriod:result.updated.tariffPeriod},
          newEndPlannedAt: result.updated.endPlannedAt,
          // Способ оплаты — только если продление оплатили сразу (не «в долг»).
          method:
            result.extraSum > 0 && d.autoMarkPaid
              ? (result.updated.paymentMethod === "deposit" ? "cash" : result.updated.paymentMethod)
              : undefined,
        },
        diff: {
          endPlannedAt: {
            label: "Возврат",
            from: result.old.endPlannedAt.toISOString(),
            to: result.updated.endPlannedAt.toISOString(),
            kind: "date",
          },
          days: {
            label: "Дней",
            from: result.old.days,
            to: result.updated.days,
            kind: "number",
            suffix: "дн",
          },
          sum: {
            label: "Сумма аренды",
            from: result.old.sum,
            to: result.updated.sum,
            kind: "money",
          },
        },
      });
      return result.updated;
    },
  );

  /** Календарная дата по Москве (YYYY-MM-DD) — граница «сегодня» для откатов. */
  const mskDateStr = (d: Date): string => {
    const m = new Date(
      d.toLocaleString("en-US", { timeZone: "Europe/Moscow" }),
    );
    return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}-${String(m.getDate()).padStart(2, "0")}`;
  };

  /**
   * Действия журнала, которые меняют состояние/деньги аренды. Только они
   * участвуют в проверке «откатываемая операция всё ещё последняя» —
   * заметки/просмотры/связь не мешают откату.
   */
  const ROLLBACK_STATE_ACTIONS = new Set([
    "created",
    "completed",
    "revert_completion",
    "rental_extended",
    "equipment_changed",
    "debt_payment",
    "debt_manual",
    "debt_overdue_days_forgiven",
    "debt_overdue_fine_forgiven",
    "debt_overdue_forgiven",
    "debt_entry_deleted",
    "security_topped_up",
    "scooter_swapped",
    "scooter_swap_deleted",
    "payment_rolled_back",
    "action_rolled_back",
    "updated",
    "archived",
    "unarchived",
    "chain_reset",
    "parking_set",
    "parking_ended",
    "parking_deleted",
    "parking_forgiven",
    "parking_auto_ended",
    "parking_accrued",
    "parking_paid",
    "status_changed",
  ]);

  /**
   * Какую операцию отменяет строка-откат. Нужна для «прозрачности» откатов:
   * пара (откат + отменённая операция) исключается из рассмотрения, и
   * последним действием снова считается то, что было до них — так откаты
   * можно «снимать слоями» (peel): откатил продление → можно откатить
   * предыдущую оплату. Откаты идут строго с конца, поэтому стек (LIFO).
   */
  const rolledBackCancelMatcher = (row: {
    action: string;
    meta: unknown;
  }): ((a: string) => boolean) | null => {
    const m = (row.meta ?? {}) as Record<string, unknown>;
    const kind = typeof m.kind === "string" ? m.kind : null;
    if (row.action === "payment_rolled_back") {
      if (kind === "equipment") return (a) => a === "equipment_changed";
      if (kind === "created") return (a) => a === "created";
      if (kind === "payment") return (a) => a === "debt_payment";
      if (kind === "security") return (a) => a === "security_topped_up";
      if (kind === "parking") return (a) => a === "parking_paid";
      // extend и старые записи без kind — откат продления.
      return (a) => a === "rental_extended";
    }
    if (row.action === "action_rolled_back") {
      if (kind === "manual_debt") return (a) => a === "debt_manual";
      if (kind === "forgive_fine")
        return (a) => a === "debt_overdue_fine_forgiven";
      if (kind === "forgive_days")
        return (a) => a === "debt_overdue_days_forgiven";
      if (kind === "forgive_all") return (a) => a === "debt_overdue_forgiven";
      if (kind === "swap") return (a) => a === "scooter_swapped";
      if (kind === "parking_set") return (a) => a === "parking_set";
      if (kind === "parking_end") return (a) => a === "parking_ended";
      return null;
    }
    // «Перевести в активную» отменяет завершение.
    if (row.action === "revert_completion") return (a) => a === "completed";
    return null;
  };

  /**
   * Последнее «эффективное» действие аренды по журналу: самая свежая
   * state-строка, не считая пар (откат + отменённая операция). Используется
   * как усиленный not_last-guard: откатывать можно только операцию, которая
   * прямо сейчас является последним эффективным действием.
   */
  // Уведомление отменяет ровно свою операцию. Откат не открывает доступ к более ранним.
  async function checkReceipt(tx: RentalTx, req:import("fastify").FastifyRequest, rentalId:number,
    target:{actionId?:number; completed?:boolean; payment?:typeof payments.$inferSelect}) {
    const receipt=quickReceipt(req);
    if (!receipt) return;
    const [latest]=await tx.select({id:activityLog.id,userId:activityLog.userId,action:activityLog.action,
      created:activityLog.createdAt,meta:activityLog.meta,
      fresh:sql<boolean>`${activityLog.createdAt} between clock_timestamp() - interval '10 seconds' and clock_timestamp()`})
      .from(activityLog).where(and(eq(activityLog.entity,"rental"),eq(activityLog.entityId,rentalId),
        inArray(activityLog.action,[...ROLLBACK_STATE_ACTIONS]))).orderBy(desc(activityLog.id)).limit(1);
    const pay=target.payment;
    const linked=(latest?.meta as {paymentId?:number}|null)?.paymentId;
    if (!latest || !latest.fresh || latest.id!==receipt || latest.userId!==req.user?.userId ||
        (target.completed && latest.action!=="completed") || (target.actionId && receipt!==target.actionId) ||
        (pay && ((pay.receivedByUserId!=null && pay.receivedByUserId!==latest.userId) ||
          (linked!=null ? linked!==pay.id : Math.abs(latest.created.getTime()-pay.createdAt.getTime())>2000))))
      paymentConflict("Быстрая отмена доступна 10 секунд только для своей последней операции. Обратитесь к директору.");
  }
  type RentalTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
  const latestEffectiveStateAction = async (
    rentalId: number, tx: RentalTx,
  ): Promise<{ id: number; action: string; createdAt: Date } | null> => {
    const rows = await tx
      .select({
        id: activityLog.id,
        action: activityLog.action,
        meta: activityLog.meta,
        createdAt: activityLog.createdAt,
      })
      .from(activityLog)
      .where(
        and(eq(activityLog.entity, "rental"), eq(activityLog.entityId, rentalId)),
      )
      .orderBy(desc(activityLog.id))
      .limit(80);
    const cancelStack: Array<(a: string) => boolean> = [];
    for (const r of rows) {
      if (!ROLLBACK_STATE_ACTIONS.has(r.action)) continue;
      const matcher = rolledBackCancelMatcher(r);
      if (matcher) {
        cancelStack.push(matcher);
        continue;
      }
      const top = cancelStack[cancelStack.length - 1];
      if (top && top(r.action)) {
        cancelStack.pop();
        continue;
      }
      return { id: r.id, action: r.action, createdAt: r.createdAt };
    }
    return null;
  };

  /** Ожидаемое действие журнала для каждого вида платёжного отката. */
  const EXPECTED_ACTION_BY_KIND: Record<string, (a: string) => boolean> = {
    extend: (a) => a === "rental_extended",
    equipment: (a) => a === "equipment_changed",
    created: (a) => a === "created",
    payment: (a) => a === "debt_payment",
    security: (a) => a === "security_topped_up",
    parking: (a) => a === "parking_paid",
  };

  /**
   * POST /api/rentals/:id/rollback-payment — откат последнего действия
   * «в день совершения» (защита от ошибочных действий: продлил/принял зря →
   * откатил, пока не наступил следующий день).
   *
   * Phase 1: поддержан откат ПРОДЛЕНИЯ — платёж с rollbackSnapshot.kind='extend'.
   * Восстанавливаем аренду из снимка (период/дни/сумма/тариф/ставка/экипировка)
   * и удаляем платёж продления. Разрешено только если:
   *   • роль финансовая (не механик);
   *   • платёж принадлежит этой аренде и это продление (есть снимок);
   *   • создан СЕГОДНЯ по МСК (по createdAt);
   *   • это последнее действие аренды (нет более позднего платежа) — стопка undo;
   *   • аренда не в архиве.
   */
  app.post<{ Params: { id: string } }>(
    "/:id/rollback-payment",
    async (req, reply) => {
      if (!assertRentalRollback(req, reply)) return reply;
      const id = Number(req.params.id);
      if (!Number.isFinite(id))
        return reply.code(400).send({ error: "bad id" });
      const parsed = z
        .object({ paymentId: z.number().int().positive(), quickActivityId:z.number().int().positive().optional() })
        .strict()
        .safeParse(req.body);
      if (!parsed.success)
        return reply
          .code(400)
          .send({ error: "validation", issues: parsed.error.issues });
      const paymentId = parsed.data.paymentId;
      const [credit] = await db.select().from(returnInspections).where(eq(returnInspections.rentalId, id));
      if (credit?.earlyCredit) return reply.code(409).send({
        error: "return_credit", message: "Сначала отмените завершение с зачислением на депозит.",
      });

      // 22.10 (обходы ключа): «Отменить» платёж работал весь день без ключа —
      // так можно было убрать принятые деньги из выручки. Свою свежую ошибку
      // (первые 10 минут) отменяют как раньше, позже — с ключом директора.
      {
        const [p0] = await db
          .select({ createdAt: payments.createdAt, rentalId: payments.rentalId, type: payments.type,
            rollback: payments.rollbackSnapshot })
          .from(payments)
          .where(eq(payments.id, paymentId));
        const snap = p0?.rollback as null | {receiptAmount?: number; allocations?: {amount:number}[]; depositSpent?: number};
        const parkAmount = snap?.allocations?.reduce((sum, item) => sum + item.amount, 0) ?? 0;
        const hasParking = p0?.type === "parking" || parkAmount > 0;
        const late = p0 && Date.now() - p0.createdAt.getTime() > UNDO_FREE_MS;
        const action = hasParking && await keyRequired("parking_rollback", req.user.userId) ? "parking_rollback"
          : late ? "rollback_late" : null;
        if (p0 && p0.rentalId === id && action &&
            !await requireDirectorApproval(app, req, reply, action, () => {
              if (!snap?.receiptAmount) return briefPayment(paymentId, {rollback:true});
              return {
                summary: "Отменить весь платёж " + parkingMoney(snap.receiptAmount),
                facts: [
                  {label: "Аренда", value: "#" + String(id).padStart(4, "0")},
                  {label: "Принято деньгами", value: parkingMoney(snap.receiptAmount - (snap.depositSpent ?? 0))},
                  ...(snap.depositSpent ? [{label: "Вернётся на депозит", value: parkingMoney(snap.depositSpent)}] : []),
                  ...(parkAmount ? [{label: "В том числе паркинг", value: parkingMoney(parkAmount)}] : []),
                ],
              };
            })) return reply;
      }

      // Календарная дата по Москве (как и весь долговой расчёт в этом файле).
      const mskDate = (d: Date): string => {
        const m = new Date(
          d.toLocaleString("en-US", { timeZone: "Europe/Moscow" }),
        );
        return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}-${String(m.getDate()).padStart(2, "0")}`;
      };
      const todayMsk = mskDate(new Date());

      type SourcePayment = {id:number;userId:number|null;userName:string|null;createdAt:Date;paidAt:Date|null;method:string;amount:number};
      let original: SourcePayment | undefined;
      const trace:Record<string,unknown> = {source:quickReceipt(req) ? "quick_undo" : "history_rollback"};
      const overdueSnapshot = async (tx:RentalTx) => {
        const [r]=await tx.select().from(rentals).where(eq(rentals.id,id));
        if(!r) return;
        const b=overdueBill(r,await tx.select().from(debtEntries).where(eq(debtEntries.rentalId,id)),localDay(new Date()));
        return {rent:b.daysCharge, fine:b.fine, days:b.days};
      };
      const undoPayment = async (tx: RentalTx) => {
        // Такой же порядок блокировок, как у постановки и оплаты паркинга.
        await tx.select({ id: rentals.id }).from(rentals).where(eq(rentals.id, id)).for("update");
        const [pay] = await tx
          .select()
          .from(payments)
          .where(eq(payments.id, paymentId)).for("update");
        if (!pay || pay.rentalId !== id)
          return { ok: false as const, error: "payment_not_found" as const };
        if (pay.type === "refund" && (pay.note?.startsWith("Коррекция периода") ||
            pay.note === "Возврат за неиспользованные дни аренды" || pay.note === "Залог возвращён клиенту при сдаче"))
          paymentConflict("Выдачу денег нельзя отменить отдельно от расчёта аренды.");
        await checkReceipt(tx,req,id,{payment:pay});
        if (pay.debtorReceiptId) return {ok:false as const,error:"debtor_receipt" as const};
        const [operator] = pay.receivedByUserId ? await tx.select({name:usersTable.name}).from(usersTable)
          .where(eq(usersTable.id,pay.receivedByUserId)) : [];
        original = {id:pay.id, userId:pay.receivedByUserId, userName:operator?.name ?? null, createdAt:pay.createdAt,
          paidAt:pay.paidAt, method:pay.method, amount:pay.amount};
        if (mskDate(pay.createdAt) !== todayMsk)
          return { ok: false as const, error: "too_late" as const };

        // Это последнее действие аренды? (нет более позднего платежа.)
        // Сравниваем по id (bigserial монотонен с созданием), а НЕ по
        // createdAt: JS Date теряет микросекунды timestamptz, из-за чего
        // gt(createdAt, pay.createdAt) ложно ловил сам же платёж.
        const newer = await tx
          .select({ id: payments.id })
          .from(payments)
          .where(and(eq(payments.rentalId, id), gt(payments.id, paymentId)))
          .limit(1);
        if (newer.length > 0)
          return { ok: false as const, error: "not_last" as const };

        const snap = pay.rollbackSnapshot as null | {
          kind?: string;
          // extend
          extraDays?: number;
          endPlannedAt?: string;
          days?: number;
          sum?: number;
          tariffPeriod?: "short" | "week" | "month";
          rate?: number;
          rateUnit?: string;
          // shared (extend + equipment): прежний набор экипировки
          equipmentJson?: unknown;
          equipment?: string[] | null;
          // equipment: возврат на депозит — нужно списать обратно
          refundToDeposit?: boolean;
          depositRefundAmount?: number;
          clientId?: number;
          // payment (un-pay): откат приёма оплаты долга/просрочки/штрафа
          payKind?: "overdue_days" | "overdue_fine" | "manual";
          debtEntryId?: number;
          residualToDeposit?: number;
          // Пункт 9: id записи «штраф сохранён» (overdue_fine_carry) —
          // удаляется вместе с откатом оплаты дней.
          carryEntryId?: number;
          // security: пополнение залога — прежние суммы залога
          deposit?: number;
          depositOriginal?: number;
          // parking: раскладка оплаты по сессиям (un-pay паркинга)
          allocations?: Array<{ sessionId: number; amount: number; paidBefore?: number }>;
          walletLots?: WalletUse[];
          receiptAmount?: number;
          surplus?: { id?: number; amount: number; destination: "cash" | "deposit" };
          // parking оплачен с депозита клиента — вернуть кошелёк при откате
          depositSpent?: number;
          // 2.1: «смешанно» — парная проводка (наличная часть), снимаем вместе
          pairedPaymentIds?: number[];
          settledEntries?: number[];
          settledPending?: (typeof payments.$inferSelect)[];
        };
        if (
          !snap ||
          (snap.kind !== "extend" &&
            snap.kind !== "equipment" &&
            snap.kind !== "created" &&
            snap.kind !== "payment" &&
            snap.kind !== "security" &&
            snap.kind !== "parking")
        )
          return { ok: false as const, error: "unsupported" as const };

        // Усиленный not_last: операция должна быть последним ЭФФЕКТИВНЫМ
        // действием и по журналу (платежи не видят беденежные операции —
        // прощение/начисление долга/возврат — а они меняют состояние).
        const eff = await latestEffectiveStateAction(id, tx);
        if (eff && !EXPECTED_ACTION_BY_KIND[snap.kind]?.(eff.action))
          return { ok: false as const, error: "not_last" as const };

        if (eff) {
          const [event]=await tx.select().from(activityLog).where(eq(activityLog.id,eff.id));
          const [enriched]=await paymentPeriods([event!],tx);
          const m=enriched?.meta as {backdate?:unknown;paidPeriod?:unknown;paymentId?:number}|null;
          if (m?.paymentId!=null && m.paymentId!==paymentId) paymentConflict();
          trace.activityId=eff.id;
          trace.originalPeriod=m?.paidPeriod;
          trace.originalBackdate=m?.backdate;
          if (original && !original.userId && event) {
            original.userId=event.userId;
            original.userName=event.userName;
          }
          if(m?.backdate) trace.beforeRollback=await overdueSnapshot(tx);
        }
        const [rentalNow] = await tx
          .select()
          .from(rentals)
          .where(eq(rentals.id, id));
        if (!rentalNow) return { ok: false as const, error: "rental_not_found" as const };
        if (rentalNow.archivedAt)
          return { ok: false as const, error: "archived" as const };

        // 2.1: смешанная оплата — две проводки (нал + перевод); «Отменить»
        // снимает обе, сумма отката — целиком.
        const paired = (snap.pairedPaymentIds ?? []).filter((x) => Number.isFinite(x));
        if (paired.length > 0) {
          const gone = await tx
            .delete(payments)
            .where(and(inArray(payments.id, paired), eq(payments.rentalId, id)))
            .returning({ amount: payments.amount });
          if (gone.length !== paired.length) paymentConflict("Не найдены все части платежа. Сверьте историю.");
          pay.amount += gone.reduce((s, g) => s + g.amount, 0);
        }
        if (snap.receiptAmount != null && snap.receiptAmount !== pay.amount)
          paymentConflict("Сумма платежа изменилась. Сверьте все его части.");
        // Паркинг, продление и оплата долгов могут иметь один общий снимок.
        // Любое несовпадение отменяет всю транзакцию, включая удаление парных строк.
        const parkingRefund = snap.allocations?.reduce((sum, item) => sum + item.amount, 0) ?? 0;
        for (const item of snap.allocations ?? []) {
          const [reverted] = await tx.update(parkingSessions)
            .set({ paidAmount: sql`${parkingSessions.paidAmount} - ${item.amount}` })
            .where(and(eq(parkingSessions.id, item.sessionId), eq(parkingSessions.rentalId, id),
              item.paidBefore == null ? sql`${parkingSessions.paidAmount} >= ${item.amount}`
                : eq(parkingSessions.paidAmount, item.paidBefore + item.amount)))
            .returning({id:parkingSessions.id});
          if (!reverted) paymentConflict("Паркинг изменился. Нельзя отменить отдельную часть платежа.");
        }
        if (snap.surplus?.destination === "deposit") {
          if (!snap.surplus.id) paymentConflict("Не найдено зачисление излишка на депозит.");
          const clientId = snap.clientId ?? rentalNow.clientId;
          await reverseSwapCredit(tx, clientId, snap.surplus.amount, snap.surplus.id, "surplus");
          await logActivity(req, {
            entity: "client", entityId: clientId, action: "deposit_adjusted",
            summary: `Откат остатка по аренде #${id} с депозита −${snap.surplus.amount} ₽`,
            meta: { amount: -snap.surplus.amount, source: "surplus", rentalId: id, surplusId: snap.surplus.id, paymentId },
          }, tx);
        }
        if (snap.depositSpent)
          await restoreWalletUse(tx, snap.clientId ?? rentalNow.clientId, snap.depositSpent, snap.walletLots);

        if ((snap.depositSpent || snap.settledEntries || snap.settledPending) && ["created", "payment", "extend", "equipment"].includes(snap.kind)) {
          if (snap.settledEntries?.length) {
            const removed = await tx.delete(debtEntries)
              .where(and(eq(debtEntries.rentalId, id), inArray(debtEntries.id, snap.settledEntries)))
              .returning({id:debtEntries.id});
            if (removed.length !== snap.settledEntries.length) paymentConflict("Связанные начисления изменились.");
          }
          for (const prior of snap.settledPending ?? []) {
            await tx.insert(payments).values({ ...prior, createdAt: new Date(prior.createdAt), paidAt: null })
              .onConflictDoUpdate({ target: payments.id, set: { amount: prior.amount } });
          }
        }

        // ── Откат продления: восстанавливаем период/дни/сумму/тариф/экип. ──
        if (snap.kind === "extend") {
          const [restored] = await tx
            .update(rentals)
            .set({
              endPlannedAt: new Date(snap.endPlannedAt as string),
              days: snap.days as number,
              sum: snap.sum as number,
              tariffPeriod: snap.tariffPeriod as "short" | "week" | "month",
              rate: snap.rate as number,
              rateUnit: snap.rateUnit ?? "day",
              equipmentJson: (snap.equipmentJson ?? []) as unknown as object,
              equipment: snap.equipment ?? [],
              updatedAt: sql`now()`,
            })
            .where(eq(rentals.id, id))
            .returning();
          if (!restored)
            return { ok: false as const, error: "rental_not_found" as const };
          // Удаляем платёж продления (его снимок «увёл» аренду вперёд — теперь
          // вернули назад, платёж больше не нужен).
          await tx.delete(payments).where(eq(payments.id, paymentId));
          await syncCases(tx, id, { reversedPaymentIds: [paymentId, ...paired] });
          return {
            ok: true as const,
            kind: "extend" as const,
            before: rentalNow,
            after: restored,
            extraDays: snap.extraDays ?? null, amount: pay.amount, parkingRefund, surplus: snap.surplus,
          };
        }

        // ── Откат создания аренды: архивируем аренду (status=completed +
        //    archivedReason), освобождаем скутер, удаляем платёж создания.
        //    Статуса 'cancelled' в enum нет — как в «Создано случайно». ──
        if (snap.kind === "created") {
          const [u] = await tx
            .select({ name: usersTable.name })
            .from(usersTable)
            .where(eq(usersTable.id, req.user?.userId ?? -1));
          const archivedByName = u?.name ?? "система";
          const [archived] = await tx
            .update(rentals)
            .set({
              status: "completed",
              archivedAt: sql`now()`,
              archivedBy: archivedByName,
              archivedReason: "Откат создания аренды (в день)",
              updatedAt: sql`now()`,
            })
            .where(eq(rentals.id, id))
            .returning();
          if (!archived)
            return { ok: false as const, error: "rental_not_found" as const };
          if (rentalNow.scooterId) {
            await tx
              .update(scooters)
              .set({ baseStatus: "rental_pool", updatedAt: sql`now()` })
              .where(eq(scooters.id, rentalNow.scooterId));
          }
          // Смешанная оплата при создании — две строки; убираем обе.
          const createdPays = await tx
            .select({ id: payments.id, amount: payments.amount })
            .from(payments)
            .where(
              and(
                eq(payments.rentalId, id),
                sql`${payments.rollbackSnapshot}->>'kind' = 'created'`,
              ),
            );
          const createdIds = [...new Set([paymentId, ...createdPays.map((p) => p.id)])];
          await tx.delete(payments).where(inArray(payments.id, createdIds));
          return {
            ok: true as const,
            kind: "created" as const,
            before: rentalNow,
            after: archived,
            amount: createdPays.length
              ? createdPays.reduce((s2, p) => s2 + p.amount, 0)
              : pay.amount,
          };
        }

        // ── Откат приёма оплаты (un-pay): для выкупа просрочки возвращаем
        //    период/дни/сумму до сдвига и списываем остаток с депозита;
        //    удаляем долговую запись (debtEntries) и сам платёж. Штраф/ручной
        //    долг — только удаление платежа+записи (аренду не двигали). ──
        if (snap.kind === "payment") {
          let restored = rentalNow;
          if (snap.payKind === "overdue_days" && snap.endPlannedAt) {
            const [u] = await tx
              .update(rentals)
              .set({
                endPlannedAt: new Date(snap.endPlannedAt),
                days: snap.days as number,
                sum: snap.sum as number,
                updatedAt: sql`now()`,
              })
              .where(eq(rentals.id, id))
              .returning();
            if (u) restored = u;
            if (
              snap.residualToDeposit &&
              snap.residualToDeposit > 0 &&
              snap.clientId
            ) {
              await tx.execute(sql`
                UPDATE clients SET deposit_balance = deposit_balance - ${snap.residualToDeposit}
                 WHERE id = ${snap.clientId}
              `);
            }
            // Пункт 9: убираем зафиксированный штраф за выкупленные дни —
            // дни возвращаются в просрочку, штраф снова станет computed.
            if (snap.carryEntryId) {
              await tx
                .delete(debtEntries)
                .where(eq(debtEntries.id, snap.carryEntryId));
            }
          }
          if (snap.debtEntryId) {
            await tx
              .delete(debtEntries)
              .where(eq(debtEntries.id, snap.debtEntryId));
          }
          await tx.delete(payments).where(eq(payments.id, paymentId));
          await syncCases(tx, id, { reversedPaymentIds: [paymentId, ...paired] });
          return {
            ok: true as const,
            kind: "payment" as const,
            before: rentalNow,
            after: restored,
            amount: pay.amount,
            payKind: snap.payKind ?? "manual", parkingRefund, surplus: snap.surplus,
          };
        }

        // ── Откат оплаты паркинга: возвращаем paidAmount сессий по снимку
        //    раскладки и удаляем parking-платёж (он был в выручке). ──
        if (snap.kind === "parking") {
          await tx.delete(payments).where(eq(payments.id, paymentId));
          await syncCases(tx, id, { reversedPaymentIds: [paymentId, ...paired] });
          return {
            ok: true as const,
            kind: "parking" as const,
            parkingRefund, surplus: snap.surplus,
            before: rentalNow,
            after: rentalNow,
            amount: pay.amount,
          };
        }

        // ── Откат пополнения залога: возвращаем прежние deposit/depositOriginal
        //    аренды и удаляем deposit-платёж пополнения. Выручку не трогает
        //    (deposit исключён из revenue). ──
        if (snap.kind === "security") {
          const [restored] = await tx
            .update(rentals)
            .set({
              deposit: snap.deposit ?? 0,
              depositOriginal: snap.depositOriginal ?? 0,
              updatedAt: sql`now()`,
            })
            .where(eq(rentals.id, id))
            .returning();
          if (!restored)
            return { ok: false as const, error: "rental_not_found" as const };
          await tx.delete(payments).where(eq(payments.id, paymentId));
          return {
            ok: true as const,
            kind: "security" as const,
            before: rentalNow,
            after: restored,
            amount: pay.amount,
          };
        }

        // ── Откат изменения экипировки: возвращаем прежний набор, удаляем
        //    платёж доплаты/возврата. Для возврата на депозит — списываем
        //    обратно с депозита клиента. rentals.sum экипировка не двигает. ──
        const [restored] = await tx
          .update(rentals)
          .set({
            equipment: snap.equipment ?? [],
            equipmentJson: (snap.equipmentJson ?? []) as unknown as object,
            updatedAt: sql`now()`,
          })
          .where(eq(rentals.id, id))
          .returning();
        if (!restored)
          return { ok: false as const, error: "rental_not_found" as const };
        if (
          snap.refundToDeposit &&
          snap.clientId &&
          typeof snap.depositRefundAmount === "number" &&
          snap.depositRefundAmount > 0
        ) {
          await tx.execute(sql`
            UPDATE clients SET deposit_balance = deposit_balance - ${snap.depositRefundAmount}
             WHERE id = ${snap.clientId}
          `);
        }
        await tx.delete(payments).where(eq(payments.id, paymentId));
        return {
          ok: true as const,
          kind: "equipment" as const,
          before: rentalNow,
          after: restored,
          amount: pay.amount,
          payType: pay.type,
        };
      };

      const summary = await summaryForRental(id);
      const out = await db.transaction(async tx => {
        await tx.execute(sql`select pg_advisory_xact_lock(721004)`);
        const out = await undoPayment(tx);
        if (!out.ok) return out;
        if(trace.beforeRollback) trace.afterRollback=await overdueSnapshot(tx);
        const parkingText = "parkingRefund" in out && out.parkingRefund
          ? " · в том числе паркинг " + parkingMoney(out.parkingRefund) : "";
        if (out.kind === "extend") {
          const returned = out.amount;
          await logActivity(req, {
            entity: "rental",
            entityId: id,
            action: "payment_rolled_back",
            summary: `Откат продления ${summary}${out.extraDays ? ` (−${out.extraDays} дн)` : ""} — снято ${returned.toLocaleString("ru-RU")} ₽${parkingText}`,
            meta: { ...trace, original, paymentId, amount: out.amount, parkingRefund: out.parkingRefund, surplus: out.surplus, kind: "extend", extraDays: out.extraDays },
            diff: {
              endPlannedAt: {
                label: "Возврат",
                from: out.before.endPlannedAt.toISOString(),
                to: out.after.endPlannedAt.toISOString(),
                kind: "date",
              },
              sum: {
                label: "Сумма аренды",
                from: out.before.sum,
                to: out.after.sum,
                kind: "money",
              },
            },
          }, tx);
        } else if (out.kind === "created") {
          await logActivity(req, {
            entity: "rental",
            entityId: id,
            action: "payment_rolled_back",
            summary: `Откат создания аренды ${summary} — отправлена в архив, платёж ${out.amount.toLocaleString("ru-RU")} ₽ удалён`,
            meta: { ...trace, original, paymentId, amount: out.amount, kind: "created" },
            diff: {
              status: {
                label: "Аренда",
                from: "создана",
                to: "в архиве (откат создания)",
                kind: "text",
              },
            },
          }, tx);
        } else if (out.kind === "payment") {
          const label =
            out.payKind === "overdue_days"
              ? "выкупа просрочки"
              : out.payKind === "overdue_fine"
                ? "оплаты штрафа просрочки"
                : "оплаты долга";
          await logActivity(req, {
            entity: "rental",
            entityId: id,
            action: "payment_rolled_back",
            summary: `Откат ${label} ${summary} — снято ${out.amount.toLocaleString("ru-RU")} ₽${parkingText}`,
            meta: { ...trace, original, paymentId, amount: out.amount, parkingRefund: out.parkingRefund, surplus: out.surplus, kind: "payment", payKind: out.payKind },
            diff:
              out.payKind === "overdue_days"
                ? {
                    endPlannedAt: {
                      label: "Возврат",
                      from: out.before.endPlannedAt.toISOString(),
                      to: out.after.endPlannedAt.toISOString(),
                      kind: "date",
                    },
                    sum: {
                      label: "Сумма аренды",
                      from: out.before.sum,
                      to: out.after.sum,
                      kind: "money",
                    },
                  }
                : {
                    payment: {
                      label: "Снято",
                      from: out.amount,
                      to: 0,
                      kind: "money",
                    },
                  },
          }, tx);
        } else if (out.kind === "security") {
          await logActivity(req, {
            entity: "rental",
            entityId: id,
            action: "payment_rolled_back",
            summary: `Откат пополнения залога ${summary} — ${out.amount.toLocaleString("ru-RU")} ₽ возвращено клиенту`,
            meta: { ...trace, original, paymentId, amount: out.amount, kind: "security" },
            diff: {
              deposit: {
                label: "Залог",
                from: out.before.deposit ?? 0,
                to: out.after.deposit ?? 0,
                kind: "money",
              },
            },
          }, tx);
        } else if (out.kind === "parking") {
          await logActivity(req, {
            entity: "rental",
            entityId: id,
            action: "payment_rolled_back",
            summary: `Откат оплаты паркинга ${summary} — снято ${out.amount.toLocaleString("ru-RU")} ₽, долг по паркингу снова открыт`,
            meta: { ...trace, original, paymentId, amount: out.amount, parkingRefund: out.parkingRefund, surplus: out.surplus, kind: "parking" },
            diff: {
              payment: {
                label: "Снято",
                from: out.amount,
                to: 0,
                kind: "money",
              },
            },
          }, tx);
        } else {
          // Откат изменения экипировки: показываем «было (после изм.) → стало
          // (вернули прежнее)» и отменённый платёж доплаты/возврата.
          const names = (jsonVal: unknown): string[] =>
            ((jsonVal ?? []) as Array<{ name?: string }>)
              .map((e) => e.name ?? "")
              .filter((n): n is string => n.length > 0);
          const verb = out.payType === "refund" ? "возврат" : "доплата";
          await logActivity(req, {
            entity: "rental",
            entityId: id,
            action: "payment_rolled_back",
            summary: `Откат изменения экипировки ${summary} — отменён ${verb} ${out.amount.toLocaleString("ru-RU")} ₽`,
            meta: { ...trace, original, paymentId, amount: out.amount, kind: "equipment" },
            diff: {
              items: {
                label: "Экипировка",
                from: names(out.before.equipmentJson),
                to: names(out.after.equipmentJson),
                kind: "list",
              },
            },
          }, tx);
        }
        return out;
      });

      if (!out.ok) {
        const map: Record<string, [number, string]> = {
          payment_not_found: [404, "Платёж не найден или не относится к этой аренде."],
          too_late: [409, "Откатывать можно только в день действия — завтра уже нельзя."],
          not_last: [409, "Откатить можно только последнее действие. Сначала откатите более позднее."],
          unsupported: [422, "Нет данных для полного отката операции."],
          debtor_receipt: [409, "Платёж оформлен в разделе «Должники». Откатывайте всю квитанцию из этого раздела."],
          rental_not_found: [404, "Аренда не найдена."],
          archived: [409, "Аренда в архиве — откат недоступен."],
        };
        const [code, message] = map[out.error] ?? [400, "Не удалось откатить."];
        return reply.code(code).send({ error: out.error, message });
      }

      return out.after;
    },
  );

  /**
   * v0.4.49: POST /api/rentals/:id/security-topup — пополнение залога.
   *
   * Доступно когда rental.deposit < rental.depositOriginal (т.е. ранее
   * было списание из залога за ущерб/просрочку). Если залог — предмет
   * (depositItem != null), пополнение запрещено (нет смысла — это не
   * деньги).
   */
  app.post<{ Params: { id: string } }>(
    "/:id/security-topup",
    async (req, reply) => {
      if (!assertFinancialRole(req, reply)) return reply;
      const id = Number(req.params.id);
      if (!Number.isFinite(id))
        return reply.code(400).send({ error: "bad id" });
      const schema = z
        .object({
          amount: z.number().int().positive(),
          method: z.enum(["cash", "transfer", "mixed"]),
          /** 2.1: при «смешанно» — сколько наличными. */
          cashAmount: z.number().int().min(0).optional(),
        })
        .strict();
      const parsed = schema.safeParse(req.body);
      if (!parsed.success)
        return reply
          .code(400)
          .send({ error: "validation", issues: parsed.error.issues });

      const [rental] = await db
        .select()
        .from(rentals)
        .where(eq(rentals.id, id));
      if (!rental) return reply.code(404).send({ error: "not found" });
      if (rental.depositItem) {
        return reply.code(400).send({
          error: "deposit_is_item",
          message:
            "Залог этой аренды — предмет, а не сумма. Пополнение деньгами невозможно.",
        });
      }

      const result = await db.transaction(async (tx) => {
        await insertSplitPayment(
          tx,
          {
            rentalId: id,
            type: "deposit",
            paid: true,
            paidAt: new Date(),
            receivedByUserId: req.user?.userId ?? null,
            note: "пополнение залога",
          },
          parsed.data.amount,
          parsed.data.method,
          parsed.data.cashAmount,
          // Снимок пред-состояния для отката «в день совершения».
          {
            kind: "security",
            deposit: rental.deposit ?? 0,
            depositOriginal: rental.depositOriginal ?? 0,
          },
        );
        const newDeposit = (rental.deposit ?? 0) + parsed.data.amount;
        const newOriginal = Math.max(
          rental.depositOriginal ?? 0,
          newDeposit,
        );
        const [r] = await tx
          .update(rentals)
          .set({
            deposit: newDeposit,
            depositOriginal: newOriginal,
            updatedAt: sql`now()`,
          })
          .where(eq(rentals.id, id))
          .returning();
        return r;
      });

      const summary = await summaryForRental(id);
      await logActivity(req, {
        entity: "rental",
        entityId: id,
        action: "security_topped_up",
        summary: `Пополнение залога ${summary} на ${parsed.data.amount} ₽ (${splitMethodText(parsed.data.amount, parsed.data.method, parsed.data.cashAmount)})`,
        meta: {
          amount: parsed.data.amount,
          method: parsed.data.method,
          cashAmount: parsed.data.cashAmount,
          newDeposit: result?.deposit,
          newOriginal: result?.depositOriginal,
        },
        diff: {
          deposit: {
            label: "Залог",
            from: rental.deposit ?? 0,
            to: result?.deposit ?? 0,
            kind: "money",
          },
        },
      });
      return result;
    },
  );

  /**
   * v0.4.49: POST /api/rentals/:id/equipment-change — замена/удаление
   * экипировки активной аренды.
   *
   * Body: { newEquipmentJson: EquipmentJsonItem[], payNow: bool, method? }
   *
   * Считаем delta = (Σ новых price.free=false) − (Σ старых price.free=false)
   * × оставшиеся_дни_до_endPlannedAt.
   *
   *   delta > 0 → доплата.
   *     payNow=true  → payment(type='equipment_fee', paid=true)
   *     payNow=false → debt_entry(kind='manual_charge', amount=delta)
   *   delta < 0 → возврат на clients.deposit_balance (charge endpoint
   *     пополняет deposit_balance клиента на |delta|).
   *   delta = 0 → просто обновляем equipmentJson (никаких финансовых
   *     операций, например замена шлема на шлем той же цены).
   *
   * Только active/overdue/returning. На completed нельзя.
   */
  app.post<{ Params: { id: string } }>(
    "/:id/equipment-change",
    async (req, reply) => {
      if (!assertFinancialRole(req, reply)) return reply;
      const id = Number(req.params.id);
      if (!Number.isFinite(id))
        return reply.code(400).send({ error: "bad id" });
      const schema = z
        .object({
          newEquipmentJson: z.array(EquipmentJsonItem),
          previous: z.array(EquipmentJsonItem).optional(),
          addOnly: z.boolean().optional(),
          expectedDelta: z.number().int().optional(),
          clientDeposit: z.number().int().positive().optional(),
          expectedBalance: z.number().int().nonnegative().optional(),
          payNow: z.boolean().default(false),
          method: z.enum(["cash", "transfer", "mixed"]).optional(),
          /** 2.1: при «смешанно» — сколько наличными. */
          cashAmount: z.number().int().min(0).optional(),
          comment: z.string().max(300).optional(),
          // Правка 1: куда возвращать разницу при удешевлении экипировки.
          refundTo: z.enum(["cash", "deposit"]).default("deposit"),
          refundMethod: z.enum(["cash", "transfer"]).optional(),
        })
        .strict();
      const parsed = schema.safeParse(req.body);
      if (!parsed.success)
        return reply
          .code(400)
          .send({ error: "validation", issues: parsed.error.issues });

      const [rental] = await db
        .select()
        .from(rentals)
        .where(eq(rentals.id, id));
      if (!rental) return reply.code(404).send({ error: "not found" });
      // Правка 2: смена экипировки разрешена на любой живой аренде.
      const allowed = ["active", "overdue", "returning"];
      if (!allowed.includes(rental.status) || rental.archivedAt) {
        return reply.code(409).send({
          error: "not_editable",
          message: `Экипировка меняется только на живой аренде. Статус: ${rental.status}.`,
        });
      }

      // ===== Расчёт delta-стоимости в день =====
      const oldItems = (rental.equipmentJson ?? []) as Array<{
        price?: number;
        free?: boolean;
      }>;
      const newItems = parsed.data.newEquipmentJson;
      const { previous, addOnly, expectedDelta, clientDeposit = 0, expectedBalance } = parsed.data;
      if (previous && !sameEquipment(rental, previous)) paymentConflict("Комплект уже изменился. Откройте аренду заново.");
      const additions = newItems.slice(previous?.length ?? 0);
      if (addOnly && (!previous || !additions.length || !sameEquipment(rental, newItems.slice(0, previous.length)))) {
        paymentConflict("Проверьте исходный комплект.");
      }
      const sumPerDay = (
        items: Array<{ price?: number; free?: boolean }>,
      ): number =>
        items.reduce((s, it) => s + (it.free ? 0 : it.price ?? 0), 0);
      const oldDailySum = sumPerDay(oldItems);
      const newDailySum = sumPerDay(newItems);
      const dailyDelta = newDailySum - oldDailySum;

      // #179: «дней до конца аренды» считаем по МОСКОВСКОЙ ДАТЕ (как просрочка
      // и весь остальной долговой расчёт — overdueDaysFor), а НЕ ceil от
      // UTC-таймстампа. Иначе на UTC-сервере (вечер UTC = уже следующий день
      // по МСК) + округление вверх давало на день больше, чем «осталось N дн»
      // в карточке/пикере: пикер обещал +1500, а списывалось 1800. Теперь
      // совпадает: разница календарных дат по МСК.
      const toMsk = (d: Date) =>
        new Date(d.toLocaleString("en-US", { timeZone: "Europe/Moscow" }));
      const nowMsk = toMsk(new Date());
      const endMsk = toMsk(rental.endPlannedAt);
      const todayDate = new Date(
        nowMsk.getFullYear(),
        nowMsk.getMonth(),
        nowMsk.getDate(),
      );
      const endDateOnly = new Date(
        endMsk.getFullYear(),
        endMsk.getMonth(),
        endMsk.getDate(),
      );
      const remainingDays = Math.max(
        0,
        Math.round((endDateOnly.getTime() - todayDate.getTime()) / 86_400_000),
      );
      const totalDelta = dailyDelta * remainingDays;
      if (totalDelta < 0 && parsed.data.refundTo==="cash" &&
          !await requireDirectorApproval(app,req,reply,"equipment_cash",async()=>({
            summary:"Возврат за экипировку · "+await summaryForRental(id),
            facts:[{label:"К возврату",value:parkingMoney(-totalDelta)},{label:"Дней осталось",value:String(remainingDays)}],
          }))) return reply;
      if (expectedDelta != null && expectedDelta !== totalDelta) paymentConflict("Стоимость выдачи изменилась. Проверьте расчёт.");
      if (dailyDelta > 0 && endDateOnly < todayDate) paymentConflict("Сначала продлите аренду, чтобы не начислять стоимость за прошлые дни.");
      if (clientDeposit && (!addOnly || !parsed.data.payNow || clientDeposit > totalDelta || expectedBalance == null)) paymentConflict();
      const collect = totalDelta - clientDeposit;
      if (collect > 0 && parsed.data.payNow && (!parsed.data.method || (parsed.data.method === "mixed"
        && (!parsed.data.cashAmount || parsed.data.cashAmount >= collect)))) paymentConflict("Проверьте способ и сумму доплаты.");

      const userId = req.user?.userId ?? null;
      let userName = "система";
      if (userId) {
        const [u] = await db
          .select({ name: usersTable.name })
          .from(usersTable)
          .where(eq(usersTable.id, userId));
        userName = u?.name ?? "система";
      }

      // Снимок пред-состояния для «отката изменения экипировки в день
      // совершения» — кладём в rollbackSnapshot платежа доплаты/возврата.
      // Откат вернёт прежний набор экипировки и удалит платёж (а для возврата
      // на депозит — спишет обратно с депозита клиента).
      const eqSnapshotBase = {
        kind: "equipment" as const,
        equipment: rental.equipment,
        equipmentJson: rental.equipmentJson,
      };

      const result = await db.transaction(async (tx) => {
        const [locked] = await tx.select().from(rentals).where(eq(rentals.id, id)).for("update");
        if (!locked || locked.archivedAt || locked.status !== "active" || locked.clientId !== rental.clientId ||
            locked.endPlannedAt.getTime() !== rental.endPlannedAt.getTime() ||
            JSON.stringify(locked.equipmentJson) !== JSON.stringify(rental.equipmentJson)) paymentConflict();
        if (addOnly) {
          const ids = additions.map(e => e.itemId ?? 0);
          const items = await tx.select().from(equipmentItems).where(inArray(equipmentItems.id, ids));
          for (const added of additions) {
            const item = items.find(i => i.id === added.itemId);
            if (!item || item.name !== added.name || item.isFree !== added.free || (!item.isFree && item.price !== added.price)) {
              paymentConflict("Каталог изменился. Проверьте стоимость и наличие.");
            }
          }
        }
        // 1. Обновляем equipmentJson + equipment (legacy text array
        //    должен быть синхронизирован, иначе UI карточки рендерит
        //    стейл-данные).
        const newEquipmentNames = newItems.map((it) => it.name);
        const [updated] = await tx
          .update(rentals)
          .set({
            equipmentJson: newItems as unknown as object,
            equipment: newEquipmentNames,
            updatedAt: sql`now()`,
          })
          .where(eq(rentals.id, id))
          .returning();

        // 2. Финансовая часть
        if (totalDelta > 0) {
          // Доплата
          if (clientDeposit) {
            await assertAllowed(tx,"equipment");
            const walletLots = await walletUse(tx, rental.clientId, clientDeposit);
            await spendBalance(tx, rental.clientId, clientDeposit, expectedBalance);
            const cash = parsed.data.method === "mixed" ? parsed.data.cashAmount! : parsed.data.method === "cash" ? collect : 0;
            const parts = allocateFunds({ deposit: clientDeposit, cash, transfer: collect - cash },
              [{ type: "equipment_fee", amount: totalDelta, note: "Доплата за экипировку" }]);
            const pairedPaymentIds: number[] = [];
            for (const [i, part] of parts.entries()) {
              const [paid] = await tx.insert(payments).values({ ...part, rentalId: id, paid: true,
                receivedByUserId: userId, paidAt: new Date(), rollbackSnapshot: i === parts.length - 1
                  ? { ...eqSnapshotBase, clientId: rental.clientId, depositSpent: clientDeposit, walletLots, pairedPaymentIds } : null,
              }).returning({ id: payments.id });
              pairedPaymentIds.push(paid!.id);
            }
          } else if (parsed.data.payNow) {
            if (!parsed.data.method) {
              throw new Error("method required for immediate payment");
            }
            await insertSplitPayment(
              tx,
              {
                rentalId: id,
                type: "equipment_fee",
                paid: true,
                paidAt: new Date(),
                receivedByUserId: userId,
                note: `Доплата за изменение экипировки (${remainingDays} дн × ${dailyDelta} ₽)`,
              },
              totalDelta,
              parsed.data.method,
              parsed.data.cashAmount,
              { ...eqSnapshotBase, refundToDeposit: false },
            );
          } else {
            // Висит как ручной долг — оператор примет позже через PaymentAcceptDialog
            await tx.insert(debtEntries).values({
              rentalId: id,
              kind: "manual_charge",
              amount: totalDelta,
              comment:
                parsed.data.comment ??
                `Изменение экипировки (${remainingDays} дн × ${dailyDelta} ₽)`,
              createdByUserId: userId,
              createdByName: userName,
            });
          }
        } else if (totalDelta < 0) {
          if (parsed.data.refundTo === "cash") {
            // Возврат налом из кассы — НЕ трогаем deposit_balance.
            await tx.insert(payments).values({
              rentalId: id,
              type: "refund",
              amount: -totalDelta,
              method: parsed.data.refundMethod ?? "cash",
              paid: true,
              paidAt: new Date(),
              note: `Возврат за уменьшение экипировки (${remainingDays} дн × ${-dailyDelta} ₽) — выдан клиенту`,
              rollbackSnapshot: {
                ...eqSnapshotBase,
                refundToDeposit: false,
              } as unknown as object,
            });
          } else {
            // refundTo === 'deposit' (default): возврат на депозит клиента.
            await tx.execute(sql`
              UPDATE clients SET deposit_balance = deposit_balance + ${-totalDelta}
               WHERE id = ${rental.clientId}
            `);
            // payment(type='refund') чтобы был учётный след
            await tx.insert(payments).values({
              rentalId: id,
              type: "refund",
              amount: -totalDelta,
              method: "deposit",
              paid: true,
              paidAt: new Date(),
              note: `Возврат за уменьшение экипировки (${remainingDays} дн × ${-dailyDelta} ₽) → депозит клиента`,
              rollbackSnapshot: {
                ...eqSnapshotBase,
                refundToDeposit: true,
                depositRefundAmount: -totalDelta,
                clientId: rental.clientId,
              } as unknown as object,
            });
          }
        }
        return updated;
      });

      const summary = await summaryForRental(id);
      // v0.6.6: для diff собираем список названий экипировки (was/now).
      const oldNames = oldItems.length ? (oldItems as Array<{ name: string }>).map(i => i.name) : rental.equipment ?? [];
      const newNames = newItems.map((i) => i.name);
      await logActivity(req, {
        entity: "rental",
        entityId: id,
        action: "equipment_changed",
        summary: addOnly
          ? `Выдано по аренде ${summary}: ${additions.map(e => e.name).join(", ")} · ${totalDelta ?
            `${remainingDays} дн. × ${dailyDelta} ₽ = ${totalDelta} ₽${parsed.data.payNow ? " оплачено" : " к оплате"}${clientDeposit ? `, с депозита ${clientDeposit} ₽` : ""}` : "без доплаты"}`
          : totalDelta === 0
            ? `Изменена экипировка по аренде ${summary} (без доплаты)`
            : totalDelta > 0
              ? `Изменена экипировка по аренде ${summary} · доплата ${totalDelta} ₽${parsed.data.payNow ? " (оплачено)" : " (в долг)"}`
              : `Изменена экипировка по аренде ${summary} · возврат ${-totalDelta} ₽ ${parsed.data.refundTo === "cash" ? "налом клиенту" : "→ депозит клиента"}`,
        meta: {
          oldItems,
          newItems,
          depositSpent: clientDeposit,
          dailyDelta,
          remainingDays,
          totalDelta,
          payNow: parsed.data.payNow,
          // Способ оплаты доплаты (если оплатили сразу) / куда ушёл возврат.
          method:
            totalDelta > 0 && parsed.data.payNow
              ? (clientDeposit && !collect ? "deposit" : parsed.data.method)
              : undefined,
          cashAmount:
            totalDelta > 0 && parsed.data.payNow && parsed.data.method === "mixed"
              ? parsed.data.cashAmount
              : undefined,
          refundTo: totalDelta < 0 ? parsed.data.refundTo : undefined,
        },
        diff: {
          items: {
            label: "Экипировка",
            from: oldNames,
            to: newNames,
            kind: "list",
          },
          ...(totalDelta !== 0
            ? {
                fee: {
                  label: totalDelta > 0 ? "Доплата" : "Возврат",
                  from: 0,
                  to: Math.abs(totalDelta),
                  kind: "money",
                },
              }
            : {}),
        },
      });
      return result;
    },
  );

  /**
   * POST /api/rentals/:id/swap-scooter — замена скутера на лету.
   * v0.2.75. Создаёт новую связку (parentRentalId = old.id) с другим скутером,
   * старый закрывается и архивируется (как при extend), старый скутер уходит
   * в repair. Срок аренды (endPlannedAt) сохраняется. Привязка к договору —
   * к корневой связке цепочки.
   */
  app.post<{ Params: { id: string } }>(
    "/:id/swap-scooter",
    async (req, reply) => {
      const id = Number(req.params.id);
      if (!Number.isFinite(id))
        return reply.code(400).send({ error: "bad id" });
      const schema = z
        .object({
          newScooterId: z.number().int().positive(),
          repairReady: z.boolean().optional(),
          /**
           * Куда деть старый скутер — любой из 7 baseStatus (см.
           * SCOOTER_BASE_STATUS_OPTIONS на фронте). Чаще всего это
           * 'repair' (на ремонт) или 'rental_pool' (свободен), но
           * допускаем и редкие сценарии: продажа, разборка и т.д.
           */
          oldScooterStatus: z
            .enum([
              "ready",
              "rental_pool",
              "repair",
              "buyout",
              "for_sale",
              "sold",
              "disassembly",
            ])
            .default("repair"),
          /** Опциональный комментарий к причине замены. */
          reason: z.string().max(500).optional(),
          /**
           * #20: структурированная категория причины замены. Заменяет
           * свободный текст как основное «почему». reason остаётся
           * необязательным уточняющим комментарием.
           */
          reasonCategory: z
            .enum(["breakdown", "client_request", "maintenance", "other"])
            .optional(),
          /**
           * 17.10 (заказчик): снятый скутер возвращается в парк — при замене
           * спрашиваем его пробег. Правила те же, что при приёмке (13.10):
           * лишние цифры не принимаем, меньше записанного — только с
           * отметкой «исправление». Необязателен для старых клиентов.
           */
          prevScooterMileage: z
            .number()
            .int()
            .min(0)
            .max(1_000_000, "Пробег больше 1 000 000 км — проверьте, нет ли лишних цифр")
            .optional(),
          prevScooterMileageCorrection: z.boolean().optional(),
          refund: z.object({to:z.enum(["cash","deposit"]), amount:z.number().int().positive()}).strict().optional(),
          expectedScooterId: z.number().int().positive().nullable().optional(),
          /** 22.10: что сломалось (причина «Поломка») — в ремонт скутера. */
          breakdownReason: z.string().trim().max(200).optional(),
        })
        .strict();
      const parsed = schema.safeParse(req.body);
      if (!parsed.success)
        return reply
          .code(400)
          .send({ error: "validation", issues: parsed.error.issues });
      const d = parsed.data;

      // #20: категория причины замены → человекочитаемая метка. reason —
      // необязательный комментарий. reasonText комбинирует их для записи
      // свапа / заметки аренды / акта; категория отдельно уходит в лог.
      const REASON_CAT_LABEL: Record<string, string> = {
        breakdown: "Поломка",
        client_request: "Клиент просит другую модель",
        maintenance: "Плановое ТО",
        other: "Другое",
      };
      const swapCash = d.refund?.to==="cash" && await keyRequired("swap_cash", req.user.userId);
      if (swapCash && !await requireDirectorApproval(app,req,reply,"swap_cash",async()=>({
        summary:"Замена скутера · " + await summaryForRental(id),
        facts:[{label:"Новый скутер",value:"#"+d.newScooterId},{label:"Выдать наличными",value:parkingMoney(d.refund!.amount)},
          {label:"Статус прежнего скутера",value:d.oldScooterStatus ?? "без изменений"}],
      }))) return reply;
      const catLabel = d.reasonCategory
        ? (REASON_CAT_LABEL[d.reasonCategory] ?? null)
        : null;

      // 22.10 (обходы ключа): замена переводила снятый скутер в другую
      // категорию (ремонт, продажа, разборка…) без ключа — тогда как то же
      // самое через карточку скутера ключ требует. Теперь одинаково.
      {
        const [cur] = await db
          .select({ scooterId: rentals.scooterId })
          .from(rentals)
          .where(eq(rentals.id, id));
        if (cur?.scooterId) {
          const [sc] = await db
            .select({ baseStatus: scooters.baseStatus })
            .from(scooters)
            .where(eq(scooters.id, cur.scooterId));
          if (
            !swapCash && sc &&
            sc.baseStatus !== d.oldScooterStatus &&
            !(sc.baseStatus === "rental_pool" && d.oldScooterStatus === "repair" &&
              ["admin", "director", "creator"].includes(req.user.role)) &&
            !(await requireDirectorApproval(app, req, reply, "scooter_status_change", async () => {
              const b = await briefRentalScooterStatus(id, cur.scooterId!, d.oldScooterStatus, "Замена скутера в аренде");
              const [ns] = await db
                .select({ name: scooters.name, slot: scooters.rentalSlot })
                .from(scooters)
                .where(eq(scooters.id, d.newScooterId));
              if (ns) b.facts.push({ label: "Выдаём взамен", value: scooterBriefName(ns.name, ns.slot) });
              if (catLabel || d.reason?.trim())
                b.facts.push({ label: "Причина", value: [catLabel, (d as { breakdownReason?: string }).breakdownReason?.trim(), d.reason?.trim()].filter(Boolean).join(" · ") });
              return b;
            }))
          )
            return reply;
        }
      }
      const comment = d.reason?.trim() ? d.reason.trim() : null;
      const breakdown = d.breakdownReason?.trim() || null;
      const head = catLabel && breakdown ? `${catLabel}: ${breakdown}` : catLabel;
      const reasonText = head
        ? comment
          ? `${head} — ${comment}`
          : head
        : comment;

      class RefundRequired extends Error {
        constructor(readonly amount:number, readonly offset:number) { super("Подтвердите остаток после замены"); }
      }
      const result = await db.transaction(async (tx) => {
        const [old] = await tx.select().from(rentals).where(eq(rentals.id, id)).for("update");
        if (!old) throw new Error("not found");
        if (d.expectedScooterId !== undefined && old.scooterId !== d.expectedScooterId)
          return null;
        // v0.2.91: разрешаем замену скутера и для «Проблемной» аренды —
        // это путь возобновления (resume-damage). После замены аренда
        // автоматически переводится в active (см. ниже).
        if (old.status !== "active") {
          throw new Error("rental not active");
        }
        const wasProblem = false;
        // Проверим, что новый скутер существует и в rental_pool.
        if (d.newScooterId === old.scooterId || old.archivedAt) return null;
        const [newScooter] = await tx.select().from(scooters).where(eq(scooters.id, d.newScooterId)).for("update");
        if (!newScooter || newScooter.archivedAt) return null;
        const fromRepair = newScooter.baseStatus === "repair";
        if (fromRepair ? !d.repairReady || !["admin", "director", "creator"].includes(req.user.role)
                       : newScooter.baseStatus !== "rental_pool") return null;
        const otherOpen = await tx
          .select({ id: rentals.id })
          .from(rentals)
          .where(
            and(
              eq(rentals.scooterId, d.newScooterId),
              sql`${rentals.id} <> ${id}`,
              sql`${rentals.status} = 'active'`,
              isNull(rentals.archivedAt),
            ),
          );
        if (otherOpen.length > 0) {
          return null;
        }

        let completedJobIds: number[] = [];
        if (fromRepair) {
          const jobs = await tx.update(repairJobs)
            .set({ status: "completed", completedAt: new Date(), completedByUserId: req.user.userId, updatedAt: new Date() })
            .where(and(eq(repairJobs.scooterId, newScooter.id), eq(repairJobs.status, "in_progress")))
            .returning({ id: repairJobs.id });
          completedJobIds = jobs.map(j => j.id);
          await tx.update(scooters).set({ baseStatus: "rental_pool", updatedAt: new Date() })
            .where(eq(scooters.id, newScooter.id));
        }
        const now = new Date();
        const prevScooterId = old.scooterId;

        // Снимок пред-состояния для отката свапа «в день совершения»:
        // статус прежнего скутера (свап его поменяет на oldScooterStatus),
        // пробег-на-старте и заметка аренды (свап их перезапишет).
        let prevScooterStatusBefore: string | null = null;
        if (prevScooterId) {
          const [prevSc] = await tx
            .select({ baseStatus: scooters.baseStatus })
            .from(scooters)
            .where(eq(scooters.id, prevScooterId));
          prevScooterStatusBefore = prevSc?.baseStatus ?? null;
        }
        const mileageAtStartBefore = old.mileageAtStart;
        const noteBefore = old.note;

        // === Замена in-place ===
        // Раньше создавали child rental с parentRentalId — но это плодило
        // фантомные «продления» в цепочке после каждого свапа: 9 замен
        // = 9 новых связок, расчёт долга и срока врал. Теперь меняем
        // scooterId прямо в текущей связке. История замен — в отдельной
        // таблице scooter_swaps. Условия аренды (rate, days, sum,
        // endPlannedAt) НЕ трогаем — клиент платит за тот же период.
        await tx
          .update(rentals)
          .set({
            scooterId: d.newScooterId,
            // v0.4.60: при swap обновляем mileageAtStart на пробег
            // нового скутера. Иначе акты выдачи (если оператор перевыпустит
            // после swap) показывали бы пробег старого скутера.
            mileageAtStart: newScooter.mileage ?? null,
            // Если шла замена ИЗ «Проблемной» — переводим в active.
            // Иначе статус не трогаем (active/overdue остаются как были).
            ...(wasProblem ? { status: "active" as const } : {}),
            updatedAt: sql`now()`,
          })
          .where(eq(rentals.id, id));

        // v0.4.36: при resume-damage (swap из 'problem') старый damage_report
        // больше не блокирует аренду. Если по нему всё ещё висит долг —
        // долг остаётся на клиенте (через debt_entries / payments), но
        // damage_report помечается client_agreement='agreed' чтобы
        // PaymentAcceptDialog не считал его «pending». Это формализует
        // то, что оператор уже принял ответственность клиента, заменил
        // скутер и продолжает работу. Предыдущая логика просто меняла
        // статус аренды на active — а pending-акт продолжал блокировать
        // новые операции.
        if (wasProblem) {
          await tx
            .update(damageReports)
            .set({ clientAgreement: "agreed", updatedAt: sql`now()` })
            .where(
              and(
                eq(damageReports.rentalId, id),
                eq(damageReports.clientAgreement, "pending"),
              ),
            );
        }

        // Старый скутер — в выбранный оператором статус (rental_pool/repair).
        // 17.10: и пробег, который ввели при замене (правила — как при
        // приёмке: меньшее значение только с отметкой «исправление»).
        let prevMileageBefore: number | null = null;
        let prevMileageAfter: number | null = null;
        if (prevScooterId) {
          const setVals: Record<string, unknown> = {
            baseStatus: d.oldScooterStatus,
            updatedAt: sql`now()`,
          };
          if (d.prevScooterMileage != null) {
            const [ps] = await tx
              .select({ mileage: scooters.mileage })
              .from(scooters)
              .where(eq(scooters.id, prevScooterId));
            prevMileageBefore = ps?.mileage ?? 0;
            if (
              d.prevScooterMileage >= prevMileageBefore ||
              d.prevScooterMileageCorrection
            ) {
              setVals.mileage = d.prevScooterMileage;
              setVals.mileageNeedsCheck = false;
              prevMileageAfter = d.prevScooterMileage;
            } else {
              prevMileageAfter = prevMileageBefore; // не меняем
            }
          }
          await tx
            .update(scooters)
            .set(setVals)
            .where(eq(scooters.id, prevScooterId));
        }

        // Пересчёт при смене модели. КЛЮЧЕВОЕ: базу берём от ВЫБЫВАЮЩЕГО
        // скутера — фактической ставки, по которой клиент едет ПРЯМО СЕЙЧАС, —
        // а НЕ от rental.rate. rental.rate заморожен на исходной модели и при
        // заменах не меняется; если сравнивать с ним, обратная замена на
        // исходную модель не отыгрывает прежнюю доплату (баг Жукова: Jog→Gear
        // →Jog в тот же период оставлял висящий долг 700 — Jog==rental.rate→0).
        // Ставки берём по тарифной ступени аренды (rateTierForDays(old.days)).
        // Доплату/возврат начисляем на ОСТАТОК дней до endPlannedAt: если день
        // не прошёл — обратная замена обнуляет доплату; если на дорогой модели
        // прошёл день — остаётся доплата ровно за тот день.
        let feeAmount = 0;
        let refundAmount = 0;
        let daysLeft = 1;
        {
          const tier = rateTierForDays(old.days);
          const msLeft = old.endPlannedAt.getTime() - now.getTime();
          daysLeft = Math.max(1, Math.ceil(msLeft / 86_400_000));

          // Ставка ВЫБЫВАЮЩЕГО (текущего) скутера — по его модели.
          let currentRate = old.rate;
          if (prevScooterId != null) {
            const [prevSc] = await tx
              .select({ modelId: scooters.modelId })
              .from(scooters)
              .where(eq(scooters.id, prevScooterId));
            if (prevSc?.modelId != null) {
              const [prevModel] = await tx
                .select()
                .from(scooterModels)
                .where(eq(scooterModels.id, prevSc.modelId));
              const pr = prevModel ? pickRateByPeriod(prevModel, tier) : null;
              if (pr != null) currentRate = pr;
            }
          }

          // Ставка НОВОГО скутера — по его модели, та же тарифная ступень.
          if (newScooter.modelId != null) {
            const [newModel] = await tx
              .select()
              .from(scooterModels)
              .where(eq(scooterModels.id, newScooter.modelId));
            const newRate = newModel ? pickRateByPeriod(newModel, tier) : null;
            if (newRate != null) {
              if (newRate > currentRate) {
                feeAmount = (newRate - currentRate) * daysLeft;
              } else if (newRate < currentRate) {
                refundAmount = (currentRate - newRate) * daysLeft;
              }
            }
          }
        }

        // Запись в журнал замен — нужна шаблону act_swap.
        const [swapRow] = await tx
          .insert(scooterSwaps)
          .values({
            rentalId: id,
            prevScooterId,
            newScooterId: d.newScooterId,
            swapAt: now,
            reason: reasonText,
            feeAmount,
            createdByUserId: req.user.userId,
          })
          .returning();

        // Если разница есть — выставляем доплату как payment 'swap_fee',
        // не paid. Попадает в плашку «Долг» через chainPayments.
        let feePaymentId: number | null = null;
        if (feeAmount > 0) {
          const [feePay] = await tx
            .insert(payments)
            .values({
              rentalId: id,
              type: "swap_fee",
              amount: feeAmount,
              method: old.paymentMethod === "deposit" ? "cash" : old.paymentMethod,
              paid: false,
              note: reasonText
                ? `пересчёт по замене модели на ${daysLeft} дн.: ${reasonText}`
                : `пересчёт по замене модели на ${daysLeft} дн.`,
            })
            .returning();
          feePaymentId = feePay?.id ?? null;
        }

        // Возврат при замене на более дешёвую модель сначала ГАСИТ
        // неоплаченные swap_fee этой аренды (взаимозачёт), и только остаток
        // уходит в депозит. Иначе обратная замена в тот же период
        // (Jog→Gear→Jog) плодила «долг 700 + депозит 700» вместо честного 0.
        let canceledFee = 0;
        let refundToDeposit = 0;
        let surplusId:number|undefined;
        let cashRefundId: number | null = null;
        const reducedFees: {id:number; amount:number; reduced:number; createdAt:Date; method:typeof payments.$inferSelect.method; note:string|null}[] = [];
        if (refundAmount > 0) {
          const unpaidFees = await tx
            .select()
            .from(payments)
            .where(
              and(
                eq(payments.rentalId, id),
                eq(payments.type, "swap_fee"),
                eq(payments.paid, false),
              ),
            )
            .orderBy(desc(payments.createdAt));
          let remaining = refundAmount;
          for (const f of unpaidFees) {
            if (remaining <= 0) break;
            reducedFees.push({id:f.id,amount:f.amount,reduced:Math.min(f.amount,remaining),createdAt:f.createdAt,method:f.method,note:f.note});
            if (f.amount <= remaining) {
              await tx.delete(payments).where(eq(payments.id, f.id));
              remaining -= f.amount;
              canceledFee += f.amount;
            } else {
              await tx
                .update(payments)
                .set({ amount: f.amount - remaining })
                .where(eq(payments.id, f.id));
              canceledFee += remaining;
              remaining = 0;
            }
          }
          if (remaining > 0 && d.refund?.amount !== remaining) throw new RefundRequired(remaining,canceledFee);
          if (d.refund?.to === "cash" && remaining > 0) {
            const [out] = await tx.insert(payments).values({
              rentalId:id,type:"refund",amount:remaining,method:"cash",paid:true,paidAt:now,
              receivedByUserId:req.user.userId,note:"Возврат разницы при замене скутера",
            }).returning({id:payments.id});
            cashRefundId=out!.id;
          } else refundToDeposit = remaining;
          if (refundToDeposit > 0 && old.clientId) {
            await tx
              .update(clients)
              .set({
                depositBalance: sql`${clients.depositBalance} + ${refundToDeposit}`,
              })
              .where(eq(clients.id, old.clientId));
            surplusId=(await registerSurplus(tx,old.clientId,id,refundToDeposit,"swap")).id;
          }
        }

        if (d.refund && d.refund.amount !== refundAmount - canceledFee) throw new RefundRequired(refundAmount - canceledFee,canceledFee);
        // Note аренды — для отображения в карточке.
        await tx
          .update(rentals)
          .set({
            note: reasonText
              ? `замена скутера: ${reasonText}`
              : `замена скутера`,
            updatedAt: sql`now()`,
          })
          .where(eq(rentals.id, id));

        return {
          rentalId: id,
          feeAmount,
          refundAmount,
          canceledFee,
          refundToDeposit, cashRefundId, reducedFees, surplusId,
          prevScooterId,
          swapId: swapRow?.id ?? null,
          feePaymentId,
          prevScooterStatusBefore, fromRepair, completedJobIds,
          mileageAtStartBefore,
          noteBefore,
          clientId: old.clientId,
          prevMileageBefore,
          prevMileageAfter,
        };
      }).catch((e:unknown)=>{
        if (!(e instanceof RefundRequired)) throw e;
        return e;
      });
      if (result instanceof RefundRequired) return reply.code(409).send({
        error:"refund_required",message:result.message,amount:result.amount,offset:result.offset,
      });
      if (!result) return reply.code(409).send({
        error: "scooter_changed", message: "Скутер уже заменён. Откройте аренду заново и проверьте пробег.",
      });
      // v0.6.6: для diff достанем человекочитаемые имена скутеров.
      const swapScooterIds: number[] = [];
      if (result.prevScooterId) swapScooterIds.push(result.prevScooterId);
      swapScooterIds.push(d.newScooterId);
      const swapScootersRows = swapScooterIds.length
        ? await db
            .select({ id: scooters.id, name: scooters.name })
            .from(scooters)
            .where(inArray(scooters.id, swapScooterIds))
        : [];
      const prevScooterName =
        swapScootersRows.find((s) => s.id === result.prevScooterId)?.name ??
        (result.prevScooterId ? `#${result.prevScooterId}` : "—");
      const newScooterName =
        swapScootersRows.find((s) => s.id === d.newScooterId)?.name ??
        `#${d.newScooterId}`;

      await logActivity(req, {
        entity: "rental",
        entityId: id,
        action: "scooter_swapped",
        /**
         * Правка 31.08: в тексте видно, КАКАЯ техника снята и КУДА она
         * ушла. Раньше строка была «Замена скутера · Другое в аренде
         * #0262» — по ней нельзя было понять, что снятый скутер уехал в
         * ремонт и выбыл из парка аренды. Именно так у заказчика «пропала»
         * единица из 62.
         */
        summary: `Замена скутера в аренде #${String(id).padStart(4, "0")}: ${prevScooterName} → ${newScooterName}${result.fromRepair ? " · ремонт завершён, возвращён в аренду" : ""}${head ? ` · причина: ${head}` : ""}${d.oldScooterStatus ? ` · снятый переведён в «${scooterStatusLabel(d.oldScooterStatus)}»` : ""}${result.prevMileageAfter != null ? ` · пробег снятого ${result.prevMileageAfter.toLocaleString("ru-RU")} км` : ""}${result.feeAmount > 0 ? ` · доплата ${result.feeAmount} ₽` : ""}${result.canceledFee > 0 ? ` · погашен долг по замене ${result.canceledFee} ₽` : ""}${result.cashRefundId ? ` · выдано клиенту ${result.refundAmount-result.canceledFee} ₽ наличными` : ""}${result.refundToDeposit > 0 ? ` · возврат ${result.refundToDeposit} ₽ в депозит` : ""}`,
        // v0.8.14: «ревизорские» поля — кто на кого заменён, причина и куда
        // ушёл старый скутер (в ремонт / обратно в парк) на момент замены.
        meta: {
          newScooterId: d.newScooterId,
          prevScooterId: result.prevScooterId,
          prevScooterName,
          newScooterName,
          feeAmount: result.feeAmount,
          refundAmount: result.refundAmount,
          canceledFee: result.canceledFee,
          refundToDeposit: result.refundToDeposit, surplusId:result.surplusId,
          cashRefundId: result.cashRefundId,
          reducedFees: result.reducedFees,
          reason: comment,
          reasonCategory: d.reasonCategory ?? null,
          reasonLabel: catLabel,
          breakdownReason: breakdown,
          oldScooterDestination: d.oldScooterStatus,
          // Снимок для отката свапа «в день совершения» (rollback-action).
          swapId: result.swapId,
          feePaymentId: result.feePaymentId,
          prevScooterStatusBefore: result.prevScooterStatusBefore,
          fromRepair: result.fromRepair, completedJobIds: result.completedJobIds,
          mileageAtStartBefore: result.mileageAtStartBefore,
          noteBefore: result.noteBefore,
          clientId: result.clientId,
          // 17.10: пробег снятого скутера — для хронологии и отката.
          prevMileageBefore: result.prevMileageBefore,
          prevMileageAfter: result.prevMileageAfter,
        },
        diff: {
          scooter: {
            label: "Скутер",
            from: prevScooterName,
            to: newScooterName,
            kind: "text",
          },
          ...(result.prevMileageBefore != null && result.prevMileageAfter != null
            ? {
                prevMileage: {
                  label: "Пробег снятого скутера",
                  from: result.prevMileageBefore,
                  to: result.prevMileageAfter,
                  kind: "number",
                  suffix: "км",
                },
              }
            : {}),
          ...(result.feeAmount > 0
            ? {
                fee: {
                  label: "Доплата",
                  from: 0,
                  to: result.feeAmount,
                  kind: "money",
                },
              }
            : {}),
          ...(result.canceledFee > 0
            ? {
                canceledFee: {
                  label: "Погашен долг по замене",
                  from: 0,
                  to: result.canceledFee,
                  kind: "money",
                },
              }
            : {}),
          ...(result.refundToDeposit > 0
            ? {
                refund: {
                  label: "Возврат в депозит",
                  from: 0,
                  to: result.refundToDeposit,
                  kind: "money",
                },
              }
            : {}),
        },
      });

      // 22.10: снятый скутер ушёл в ремонт — открываем ремонт с причиной
      // поломки, он виден в карточке скутера («Ремонты») и в «Ремонтах».
      if (result.prevScooterId && d.oldScooterStatus === "repair") {
        try {
          await ensureRepairJobForScooter({
            scooterId: result.prevScooterId,
            rentalId: id,
            createdByUserId: req.user?.userId ?? null,
            breakdownReason: breakdown ?? (catLabel === "Поломка" ? comment : null),
          });
        } catch (e) {
          req.log?.warn?.({ err: e }, "ensureRepairJobForScooter (swap) failed");
        }
      }

      // 17.10: пробег снятого скутера — в его хронологию (как при возврате).
      if (
        result.prevScooterId &&
        result.prevMileageBefore != null &&
        result.prevMileageAfter != null
      ) {
        const rentalNo = String(id).padStart(4, "0");
        if (result.prevMileageAfter > result.prevMileageBefore) {
          await logActivity(req, {
            entity: "scooter",
            entityId: result.prevScooterId,
            action: "mileage_updated",
            summary: `Пробег: ${result.prevMileageBefore.toLocaleString("ru-RU")} → ${result.prevMileageAfter.toLocaleString("ru-RU")} км (+${(result.prevMileageAfter - result.prevMileageBefore).toLocaleString("ru-RU")}, снят при замене в аренде #${rentalNo})`,
            meta: {
              before: result.prevMileageBefore,
              after: result.prevMileageAfter,
              delta: result.prevMileageAfter - result.prevMileageBefore,
              rentalId: id,
            },
          });
        } else if (result.prevMileageAfter < result.prevMileageBefore) {
          await logActivity(req, {
            entity: "scooter",
            entityId: result.prevScooterId,
            action: "mileage_corrected",
            summary: `Пробег исправлен при замене в аренде #${rentalNo}: ${result.prevMileageBefore.toLocaleString("ru-RU")} → ${result.prevMileageAfter.toLocaleString("ru-RU")} км (прежнее значение — ошибка)`,
            meta: {
              before: result.prevMileageBefore,
              after: result.prevMileageAfter,
              rentalId: id,
              diff: { mileage: { from: result.prevMileageBefore, to: result.prevMileageAfter } },
            },
          });
        } else if (
          d.prevScooterMileage != null &&
          d.prevScooterMileage < result.prevMileageBefore
        ) {
          await logActivity(req, {
            entity: "scooter",
            entityId: result.prevScooterId,
            action: "mileage_skip",
            summary: `Пробег при замене в аренде #${rentalNo} (${d.prevScooterMileage.toLocaleString("ru-RU")} км) меньше текущего (${result.prevMileageBefore.toLocaleString("ru-RU")} км) — не обновлён`,
            meta: {
              entered: d.prevScooterMileage,
              current: result.prevMileageBefore,
              rentalId: id,
            },
          });
        }
      }

      // Возвращаем актуальную аренду — фронту удобно показать обновлённый
      // scooterId без отдельного refetch.
      const [updated] = await db
        .select()
        .from(rentals)
        .where(eq(rentals.id, id));
      return reply.code(200).send(updated);
    },
  );

  /* ============================================================
   *  v0.3.8 — учёт долгов (просрочка / ущерб / ручной)
   *
   *  - GET    /api/rentals/:id/debt          — сводка + история событий
   *  - POST   /api/rentals/:id/debt/manual   — начислить ручной долг
   *  - POST   /api/rentals/:id/debt/forgive-overdue — сбросить просрочку
   *
   *  Долг по ущербу = сумма damage_reports.debt по аренде (не дублируем).
   *  Общий расчёт просрочки для аренды и дела — services/overdueBill.ts.
   * ============================================================ */

  /**
   * v0.4.51: GET /api/rentals/debt-aggregate
   *
   * Возвращает агрегированный долг по ВСЕМ live-арендам одним
   * запросом. Используется на дашборде и в clientStore — раньше
   * фронт вычислял долг локально по формуле «1.5 × rate × overdueDays»
   * без учёта debt_entries (forgive/payment) → KPI «С долгом» и
   * OverdueTable показывали устаревшие суммы после оплаты просрочки.
   *
   * Формат ответа:
   *   { items: [{
   *       rentalId, clientId, status,
   *       overdueDays, overdueDaysCharge, overdueDaysBalance,
   *       overdueFineCharge, overdueFineBalance,
   *       damageBalance, manualBalance, pendingRent, totalDebt
   *     }] }
   *
   * Идентичен формуле /:id/debt но для всех live-аренд сразу.
   */
  app.get("/debt-aggregate", async () => {
    const liveRentals = await db
      .select({
        id: rentals.id,
        clientId: rentals.clientId,
        status: rentals.status,
        rate: rentals.rate,
        rateUnit: rentals.rateUnit,
        endPlannedAt: rentals.endPlannedAt,
        equipmentJson: rentals.equipmentJson,
      })
      .from(rentals)
      .where(
        and(
          isNull(rentals.archivedAt),
          sql`${rentals.status} = 'active'`,
        ),
      );

    if (liveRentals.length === 0) {
      return { items: [] };
    }

    const rentalIds = liveRentals.map((r) => r.id);
    const idsList = sql.join(
      rentalIds.map((x) => sql`${x}`),
      sql`, `,
    );

    // Все debt_entries по live-арендам
    const entries = await db
      .select()
      .from(debtEntries)
      .where(sql`${debtEntries.rentalId} IN (${idsList})`);

    // Все damage_reports по live-арендам
    const damageRows = await db
      .select({
        id: damageReports.id,
        rentalId: damageReports.rentalId,
        total: damageReports.total,
        depositCovered: damageReports.depositCovered,
      })
      .from(damageReports)
      .where(sql`${damageReports.rentalId} IN (${idsList})`);

    // Все damage payments
    const damagePays = await db
      .select({
        rentalId: payments.rentalId,
        amount: payments.amount,
        damageReportId: payments.damageReportId,
      })
      .from(payments)
      .where(
        sql`${payments.rentalId} IN (${idsList}) AND ${payments.type} = 'damage' AND ${payments.paid} = true`,
      );

    // Все unpaid rent payments
    const unpaidRent = await db
      .select({
        type: payments.type,
        rentalId: payments.rentalId,
        amount: payments.amount,
      })
      .from(payments)
      .where(
        sql`${payments.rentalId} IN (${idsList}) AND ${payments.type} IN ('rent','swap_fee') AND ${payments.paid} = false AND ${collectiblePayment}`,
      );

    // Паркинг: неоплаченный остаток (amount − paid_amount) → в долг.
    const parkingRows = await db
      .select({
        rentalId: parkingSessions.rentalId,
        amount: parkingSessions.amount,
        paidAmount: parkingSessions.paidAmount,
      })
      .from(parkingSessions)
      .where(sql`${parkingSessions.rentalId} IN (${idsList})`);

    const today = localDay(new Date());
    const items = liveRentals.map((r) => {
      const myEntries = entries.filter((e) => e.rentalId === r.id);
      const { days:overdueDays,daysCharge,charge:fineCharge,fine:fineBalance } = overdueBill(r,myEntries,today);
      const daysBalance = daysCharge;
      const manualBalance = Math.max(0,myEntries.reduce((sum,e)=>sum+
        (e.kind==="manual_charge" ? e.amount : e.kind==="manual_forgive" ? -e.amount : 0),0));

      // Damage по report'ам
      const myDamageRows = damageRows.filter((d) => d.rentalId === r.id);
      const paidByReport = new Map<number, number>();
      let unassignedPaid = 0;
      for (const p of damagePays.filter((p) => p.rentalId === r.id)) {
        if (p.damageReportId != null) {
          paidByReport.set(
            p.damageReportId,
            (paidByReport.get(p.damageReportId) ?? 0) + (p.amount ?? 0),
          );
        } else {
          unassignedPaid += p.amount ?? 0;
        }
      }
      if (unassignedPaid > 0) {
        for (const dr of myDamageRows) {
          if (unassignedPaid <= 0) break;
          const reportDebt = Math.max(
            0,
            (dr.total ?? 0) -
              (dr.depositCovered ?? 0) -
              (paidByReport.get(dr.id) ?? 0),
          );
          const take = Math.min(unassignedPaid, reportDebt);
          paidByReport.set(dr.id, (paidByReport.get(dr.id) ?? 0) + take);
          unassignedPaid -= take;
        }
      }
      const damageBalance = myDamageRows.reduce(
        (s, dr) =>
          s +
          Math.max(
            0,
            (dr.total ?? 0) -
              (dr.depositCovered ?? 0) -
              (paidByReport.get(dr.id) ?? 0),
          ),
        0,
      );

      // Pending rent (paid=false)
      const pending = (type: "rent" | "swap_fee") => unpaidRent
        .filter((p) => p.rentalId === r.id && p.type === type)
        .reduce((s, p) => s + (p.amount ?? 0), 0);
      const pendingRent = pending("rent");
      const pendingSwap = pending("swap_fee");

      // Паркинг: неоплаченный остаток.
      const parkingBalance = parkingRows
        .filter((p) => p.rentalId === r.id)
        .reduce(
          (s, p) => s + Math.max(0, (p.amount ?? 0) - (p.paidAmount ?? 0)),
          0,
        );

      const overdueBalance = daysBalance + fineBalance;
      const totalDebt =
        overdueBalance +
        damageBalance +
        manualBalance +
        pendingRent + pendingSwap +
        parkingBalance;

      return {
        rentalId: r.id,
        clientId: r.clientId,
        status: r.status,
        overdueDays,
        overdueDaysCharge: daysCharge,
        overdueDaysBalance: daysBalance,
        overdueFineCharge: fineCharge,
        overdueFineBalance: fineBalance,
        overdueBalance,
        damageBalance,
        manualBalance,
        pendingRent, pendingSwap,
        parkingBalance,
        totalDebt,
      };
    });

    return { items };
  });

  app.get<{ Params: { id: string } }>("/:id/debt", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const [rental] = await db
      .select()
      .from(rentals)
      .where(eq(rentals.id, id));
    if (!rental) return reply.code(404).send({ error: "not found" });

    // === Просрочка ===
    const events = await db
      .select()
      .from(debtEntries)
      .where(eq(debtEntries.rentalId, id))
      .orderBy(desc(debtEntries.createdAt));

    const bill = overdueBill(rental,events);
    const {days:overdueDays, daysCharge, charge:fineCharge, fine:fineBalance, total:overdueBalance}=bill;
    const daysBalance = daysCharge;
    const totalCharge = daysCharge+fineCharge+bill.carried;
    const sumKinds = (...kinds:string[]) => events.reduce((n,e)=>n+(kinds.includes(e.kind)?e.amount:0),0);
    const overdueForgiven = sumKinds("overdue_days_forgive","overdue_fine_forgive","overdue_forgive");
    const overduePaid = sumKinds("overdue_days_payment","overdue_fine_payment","overdue_payment");
    const manualBalance = Math.max(0,sumKinds("manual_charge")-sumKinds("manual_forgive"));

    // === Ущерб — берём из damage_reports (не дублируем здесь) ===
    const damageRows = await db
      .select({
        id: damageReports.id,
        total: damageReports.total,
        depositCovered: damageReports.depositCovered,
        clientAgreement: damageReports.clientAgreement,
        createdAt: damageReports.createdAt,
      })
      .from(damageReports)
      .where(eq(damageReports.rentalId, id));
    // v0.4.6: возвращаем все платежи по аренде (paid=true), чтобы UI
    // мог отображать их как события «Оплата» в истории долгов. Раньше
    // оплаты вообще не светились в ленте — только начисления и списания.
    const allPayments = await db
      .select()
      .from(payments)
      .where(eq(payments.rentalId, id))
      .orderBy(desc(payments.id));

    // Долг по акту = total − depositCovered − Σ(payments.type=damage, paid=true)
    const damagePayments = allPayments.filter((p) => p.type === "damage");
    const paidByReport = new Map<number, number>();
    for (const p of damagePayments) {
      if (!p.paid || p.damageReportId == null) continue;
      paidByReport.set(
        p.damageReportId,
        (paidByReport.get(p.damageReportId) ?? 0) + p.amount,
      );
    }
    let damageBalance = 0;
    for (const r of damageRows) {
      const debt = Math.max(
        0,
        r.total - r.depositCovered - (paidByReport.get(r.id) ?? 0),
      );
      damageBalance += debt;
    }

    // v0.4.27: автоматическая «реабилитация» зависших аренд.
    // Корень проблемы: статус 'problem' / 'completed_damage' выставлялся
    // из-за неоплаченного УЩЕРБА. Когда ущерб погашен (damageBalance=0),
    // статус должен вернуться в нормальный. Раньше я ошибочно требовал
    // ещё и manualBalance===0 — но ручной долг это отдельная сущность,
    // не связанная с тем что вызвало 'problem'. Если оператор начислил
    // 100 ₽ ручного долга, это не повод держать аренду в «проблемной».
    //
    // Также оборачиваем в try/catch — если update падает (например
    // по race condition), endpoint не должен возвращать 500: лучше
    // отдать debt-данные клиенту, чем сломать всю карточку.
    // v0.5: автонормализация статуса убрана — модель статусов плоская
    // (active/completed), просрочка и проблемность — computed на фронте.

    // === Паркинг — неоплаченный остаток (amount − paid_amount) ===
    const parkingRows = await db
      .select({
        amount: parkingSessions.amount,
        paidAmount: parkingSessions.paidAmount,
      })
      .from(parkingSessions)
      .where(eq(parkingSessions.rentalId, id));
    const parkingBalance = parkingRows.reduce(
      (s, p) => s + Math.max(0, (p.amount ?? 0) - (p.paidAmount ?? 0)),
      0,
    );

    const extensionReview = allPayments.filter(needsExtensionReview)
      .map(({id,amount,createdAt})=>({id,amount,createdAt}));
    const postedOrCollectible = allPayments.filter(p=>!needsExtensionReview(p));
    const pendingRent = postedOrCollectible.reduce((sum,p)=>sum+(!p.paid && p.type==="rent" ? p.amount : 0),0);
    const pendingSwap = allPayments.reduce((sum,p)=>sum+(!p.paid && p.type==="swap_fee" ? p.amount : 0),0);
    return {
      pendingRent, pendingSwap,
      overdueDays,
      overdueRate: bill.daily,
      fineDetail: bill,
      // v0.4.3: разбивка просрочки на компоненты для UI/Истории долгов
      overdueDaysCharge: daysCharge,
      overdueFineCharge: fineCharge,
      overdueDaysBalance: daysBalance,
      overdueFineBalance: fineBalance,
      // Совместимость со старым клиентом — сумма обоих компонентов
      overdueCharge: totalCharge,
      overdueForgiven,
      overduePaid,
      overdueBalance,
      manualBalance,
      damageBalance,
      parkingBalance,
      total: pendingRent + pendingSwap + overdueBalance + manualBalance + damageBalance + parkingBalance,
      events,
      damageReports: damageRows,
      payments: postedOrCollectible, extensionReview,
    };
  });

  /**
   * v0.4.26: запись «оплаты» по компонентам долга. Используется
   * PaymentAcceptDialog при распределении принятых средств:
   *   • overdue_days_payment / overdue_fine_payment — гасит просрочку
   *   • manual_payment — гасит ручной долг (alias для manual_forgive
   *     с тегом «оплата от клиента»)
   * Damage и rent имеют свои потоки через /api/payments.
   */
  app.post<{
    Params: { id: string };
    Body: {
      kind: "overdue_days_payment" | "overdue_fine_payment" | "manual_payment";
      amount: number;
      comment?: string;
      method?: "cash" | "card" | "transfer" | "deposit";
      paidAt?: string;
    };
  }>("/:id/debt/payment", async (req, reply) => {
    if (!assertFinancialRole(req, reply)) return reply;
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const Body = z.object({
      kind: z.enum([
        "overdue_days_payment",
        "overdue_fine_payment",
        "manual_payment",
      ]),
      amount: z.number().int().positive(),
      comment: z.string().max(500).optional(),
      // v0.9.1: способ оплаты — для корректной статистики нал/безнал
      // (раньше эти платежи жёстко писались cash). Дата поступления —
      // чтобы выручка датировалась реальным днём оплаты, а не днём фиксации.
      method: z.enum(["cash", "card", "transfer", "deposit"]).optional(),
      paidAt: z.string().datetime().optional(),
      parts: z.array(z.object({
        amount: z.number().int().positive(),
        method: z.enum(["cash", "card", "transfer", "deposit"]),
      })).min(2).max(4).optional(),
    });
    const parsed = Body.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "validation", issues: parsed.error.issues });
    }
    const userId = req.user?.userId ?? null;
    let userName = "система";
    if (userId) {
      const [u] = await db
        .select({ name: usersTable.name })
        .from(usersTable)
        .where(eq(usersTable.id, userId));
      userName = u?.name ?? "система";
    }
    // v0.9.1: способ оплаты и дата поступления (по умолчанию — наличные/сейчас).
    const payMethod = parsed.data.method ?? "cash";
    const payPaidAt = parsed.data.paidAt
      ? new Date(parsed.data.paidAt)
      : new Date();
    if (localDay(payPaidAt)>localDay(new Date())) return reply.code(400).send({error:"future_date"});
    const input = parsed.data;
    return db.transaction(async tx=>{
      const [locked] = await tx.select().from(rentals).where(eq(rentals.id,id)).for("update");
      if (!locked || locked.archivedAt || (locked.status !== "active" && input.kind !== "manual_payment")) paymentConflict();

      const before = await tx.select().from(debtEntries).where(eq(debtEntries.rentalId,id));
      const bill = overdueBill(locked,before,localDay(payPaidAt));
      const manual = before.reduce((s,e) => s + (e.kind === "manual_charge" ? e.amount : e.kind === "manual_forgive" ? -e.amount : 0), 0);
      if (input.kind === "manual_payment" && input.amount > manual ||
          input.kind === "overdue_fine_payment" && input.amount>bill.fine ||
          input.kind === "overdue_days_payment" && (!bill.days || input.amount>bill.daysCharge))
        paymentConflict("Сумма превышает задолженность на дату платежа. Обновите расчёт.");
      if (input.parts && (input.kind !== "overdue_days_payment" ||
        input.parts.reduce((n,p) => n+p.amount,0) !== input.amount)) paymentConflict("Проверьте части оплаты.");
      const dbKind =
        input.kind === "manual_payment"
          ? "manual_forgive"
          : input.kind;
      const [row] = await tx
        .insert(debtEntries)
        .values({
          rentalId: id,
          kind: dbKind,
          fineBasis: dbKind==="overdue_fine_payment" ? {asOf:localDay(payPaidAt)}
            : dbKind==="overdue_days_payment" ? {
              dayDelta: input.amount - Math.floor((bill.dayCredit + input.amount) / bill.daily) * bill.daily,
            } : null,
          amount: input.amount,
          comment: input.comment ?? "Оплата клиента",
          createdByUserId: userId,
          createdByName: userName,
          // v0.4.56: запись считается применённой к endPlanned сразу,
          // если это компонент дней просрочки (бэк ниже сделает сдвиг
          // и нормализацию статуса в той же транзакции).
          appliedToEndPlanned: input.kind === "overdue_days_payment",
        })
        .returning();

      // v0.4.55: оплата просроченных дней СДВИГАЕТ end_planned_at — клиент
      // фактически «купил» эти дни задним числом, аренда продлевается на
      // них. daysAdded = floor(amount / dailyRate), не больше текущих
      // overdueDays. Штраф (overdue_fine_payment) — только финансовый, на
      // время не влияет. manual_payment — тоже не сдвигает.
      let endPlannedShift = 0;
      let newStatus: string | null = null;
      const residualToDeposit = 0;
      if (input.kind === "overdue_days_payment") {
        const r=locked;
        {
          const dailyRate = bill.daily;
          if (dailyRate > 0) {
            const daysAdded = Math.floor((bill.dayCredit + input.amount) / dailyRate);
            // День, оплаченный двумя способами, сдвигает срок один раз.
            // Для кассы сохраняем части отдельно, с единым откатом по назначению.
            const postParts = async (type:"rent"|"fine", start:number, amount:number, note:string, snapshot:object) => {
              let cursor = 0;
              const ids:number[] = [];
              for (const part of input.parts ?? [{amount:input.amount,method:payMethod}]) {
                const end = cursor + part.amount;
                const portion = Math.min(end,start+amount) - Math.max(start,cursor);
                cursor = end;
                if (portion <= 0) continue;
                const [paid] = await tx.insert(payments).values({
                  rentalId:id, type, amount:portion, method:part.method, paid:true, paidAt:payPaidAt,
                  receivedByUserId:userId, note,
                  rollbackSnapshot:end >= start+amount ? {...snapshot, pairedPaymentIds:ids} : null,
                }).returning({id:payments.id});
                ids.push(paid!.id);
              }
            };

            // ═══ Пункт 9 (Волков/Свидзинский): штраф за выкупленные дни НЕ
            // должен исчезать. Сдвиг endPlanned уменьшает overdueDays, и
            // fineCharge (= fineDaily × overdueDays) пересчитывался вниз —
            // штраф за оплаченные дни молча списывался (клиент получал
            // скидку). Фиксируем его отдельной записью-начислением
            // 'overdue_fine_carry': /debt прибавляет её к fineCharge, и
            // штраф остаётся долгом до оплаты или явного прощения. ═══
            const fineDaily = Math.round(dailyRate * 0.5);
            let carryEntryId: number | null = null;
            const fineCarryAmount = daysAdded*fineDaily;
            if (fineCarryAmount > 0) {
              const [carryRow] = await tx
                .insert(debtEntries)
                .values({
                  rentalId: id,
                  kind: "overdue_fine_carry",
                  amount: fineCarryAmount,
                  fineBasis:{end:bill.end,days:daysAdded,perDay:fineDaily},
                  comment: `Штраф 50% за ${daysAdded} дн просрочки — дни оплачены, штраф сохранён`,
                  createdByUserId: userId,
                  createdByName: userName,
                  appliedToEndPlanned: true,
                })
                .returning();
              carryEntryId = carryRow?.id ?? null;
            }

            if (daysAdded > 0) {
              endPlannedShift = daysAdded;
              const newEnd = new Date(
                r.endPlannedAt.getTime() + daysAdded * 86_400_000,
              );
              const todayMsk = new Date(
                new Date().toLocaleString("en-US", {
                  timeZone: "Europe/Moscow",
                }),
              );
              todayMsk.setHours(0, 0, 0, 0);
              // v0.5: status всегда 'active' для live-аренд — overdue
              // computed на фронте.
              void todayMsk;
              // v0.4.81: при сдвиге endPlanned обновляем также days и sum —
              // фактически клиент «купил» эти дни задним числом, и стоимость
              // этих дней входит в сумму аренды.
              await tx
                .update(rentals)
                .set({
                  endPlannedAt: newEnd,
                  days: r.days + daysAdded,
                  sum: r.sum + daysAdded * dailyRate,
                  updatedAt: sql`now()`,
                })
                .where(eq(rentals.id, id));
            }
            const partial = bill.dayCredit + input.amount - daysAdded*dailyRate;
            const note = daysAdded ? `Оплата ${daysAdded} дн просрочки` : "Частичная оплата дня просрочки";
            await postParts("rent",0,input.amount, note + (partial ? ` · за следующие сутки внесено ${partial} ₽` : ""), {
              kind:"payment",payKind:"overdue_days",debtEntryId:row?.id,
              endPlannedAt:r.endPlannedAt.toISOString(),days:r.days,sum:r.sum,
              residualToDeposit,clientId:r.clientId,carryEntryId,
            });
          }
        }
      } else if (input.kind === "overdue_fine_payment") {
        // v0.4.89: оплата штрафа просрочки = выручка. Создаём
        // payment(type='fine') чтобы попало в paidIn.
        await tx.insert(payments).values({
          rentalId: id,
          type: "fine",
          amount: input.amount,
          method: payMethod,
          paid: true,
          paidAt: payPaidAt,
          note: "Оплата штрафа просрочки",
          rollbackSnapshot: {
            kind: "payment",
            payKind: "overdue_fine",
            debtEntryId: row?.id,
          } as unknown as object,
        });
      } else if (input.kind === "manual_payment") {
        // v0.5.1: оплата ручного долга = выручка по аренде. Раньше
        // создавался только debt_entry(kind='manual_forgive'), но
        // payment row не было — KPI «За всё время аренды» не рос,
        // в выручке деньги не отражались. Теперь пишем payment(type='rent')
        // чтобы доход попал в paidIn и в общую выручку.
        await tx.insert(payments).values({
          rentalId: id,
          type: "rent",
          amount: input.amount,
          method: payMethod,
          paid: true,
          paidAt: payPaidAt,
          note: `Оплата ручного долга${input.comment ? ": " + input.comment : ""}`,
          rollbackSnapshot: {
            kind: "payment",
            payKind: "manual",
            debtEntryId: row?.id,
          } as unknown as object,
        });
      }

      const enteredOn=localDay(new Date());
      const paidOn=localDay(payPaidAt);
      const backdate=paidOn<enteredOn ? backdateAudit(enteredOn,paidOn,overdueBill(locked,before,enteredOn),
        overdueBill({...locked,endPlannedAt:new Date(locked.endPlannedAt.getTime()+endPlannedShift*86_400_000)},
          await tx.select().from(debtEntries).where(eq(debtEntries.rentalId,id)),enteredOn),
        input.kind==="overdue_days_payment" ? input.amount : 0,input.kind==="overdue_fine_payment" ? input.amount : 0) : undefined;
      const paidPeriod = input.kind === "overdue_days_payment" ? {
        endBefore: bill.end, days: endPlannedShift, amount: input.amount,
        openFine: Math.max(0,endPlannedShift*bill.perDay - (bill.charge-bill.current)),
        paidOn: localDay(payPaidAt), partial: bill.dayCredit + input.amount - endPlannedShift * bill.daily,
      } : undefined;
      await logActivity(req, {
        entity: "rental",
        entityId: id,
        action: "debt_payment",
        summary: (backdate ? "Задним числом · поступление "+parkingDate(paidOn)+" · " : "") + (
          endPlannedShift > 0
            ? `Оплата ${input.amount} ₽ по аренде #${id} (${input.kind}) — срок сдвинут на ${endPlannedShift} дн${newStatus ? ", статус → active" : ""}${residualToDeposit > 0 ? `, остаток ${residualToDeposit} ₽ → депозит клиента` : ""}`
            : `Оплата ${input.amount} ₽ по аренде #${id} (${input.kind})`),
        // v0.8.25 (F9): фиксируем НАЗНАЧЕНИЕ платежа (за что) + комментарий +
        // сдвиг/депозит — чтобы в ленте было понятно, что оплачивалось.
        meta: {
          endPlannedShift,
          newStatus,
          residualToDeposit,
          kind: input.kind,
          comment: input.comment ?? null,
          amount: input.amount,
          method: payMethod,
          parts: input.parts,
          paidPeriod, backdate,
          paidAt: payPaidAt.toISOString(), paidOn: localDay(payPaidAt),
        },
        diff: {
          payment: {
            label: "Принято",
            from: 0,
            to: input.amount,
            kind: "money",
          },
        },
      }, tx);
      return { ...row, endPlannedShift };
    });
  });

  app.post<{
    Params: { id: string };
    Body: { amount: number; comment: string };
  }>("/:id/debt/manual", async (req, reply) => {
    if (!assertFinancialRole(req, reply)) return reply;
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const Body = z.object({
      amount: z.number().int().positive(),
      comment: z.string().min(1).max(500),
    });
    const parsed = Body.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "validation", issues: parsed.error.issues });
    }
    const [rental] = await db
      .select({ id: rentals.id })
      .from(rentals)
      .where(eq(rentals.id, id));
    if (!rental) return reply.code(404).send({ error: "not found" });
    const userId = req.user?.userId ?? null;
    let userName = "система";
    if (userId) {
      const [u] = await db
        .select({ name: usersTable.name })
        .from(usersTable)
        .where(eq(usersTable.id, userId));
      userName = u?.name ?? "система";
    }
    const [row] = await db
      .insert(debtEntries)
      .values({
        rentalId: id,
        kind: "manual_charge",
        amount: parsed.data.amount,
        comment: parsed.data.comment,
        createdByUserId: userId,
        createdByName: userName,
      })
      .returning();
    await logActivity(req, {
      entity: "rental",
      entityId: id,
      action: "debt_manual",
      summary: `Начислен долг ${parsed.data.amount} ₽ по аренде #${id}: ${parsed.data.comment}`,
      // entryId/amount — для отката начисления «в день совершения»
      // (rollback-action удаляет именно эту запись долга).
      // comment — «за что» начислен долг: показываем в хронологии (структурно,
      // а не только хвостом summary), чтобы всегда было видно причину.
      meta: {
        entryId: row?.id ?? null,
        amount: parsed.data.amount,
        comment: parsed.data.comment,
      },
      diff: {
        debt: {
          label: "Долг",
          from: 0,
          to: parsed.data.amount,
          kind: "money",
        },
      },
    });
    // «Все комментарии — в заметки»: причина начисления оседает заметкой, чтобы
    // была видна в разделе «Заметки» аренды (не только в хронологии).
    await db.insert(noteStickers).values({
      entity: "rental",
      entityId: id,
      kind: "note",
      text: `Долг +${parsed.data.amount} ₽: ${parsed.data.comment}`,
      color: "red",
      createdByUserId: userId,
      createdByName: userName,
    });
    return row;
  });

  /**
   * Удержать сумму из ЗАЛОГА (rental.deposit) в доход — «списать залог» за
   * провинность/повреждение/любую причину. Это:
   *  • уменьшает возвратный залог (rental.deposit −= take);
   *  • фиксирует take как ВЫРУЧКУ (payment type='deposit_forfeit' — залог
   *    перестал быть возвратным, стал доходом, как зачёт залога в ущерб);
   *  • пишет причину в хронологию (было→стало по залогу) + создаёт ЗАМЕТКУ,
   *    чтобы «за что» было видно везде.
   * Доступно директору/создателю (финансовая операция). Откат — через снятие
   * платежа (rollbackSnapshot восстанавливает прежний залог).
   */
  app.post<{
    Params: { id: string };
    Body: { amount: number; comment: string };
  }>("/:id/deposit/withhold", async (req, reply) => {
    if (!assertFinancialRole(req, reply)) return reply;
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const Body = z.object({
      paidAt: z.string().datetime().optional(),
      amount: z.number().int().positive(),
      comment: z.string().trim().min(1).max(500),
    });
    const parsed = Body.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "validation", issues: parsed.error.issues });
    }
    const paidAt = parsed.data.paidAt ? new Date(parsed.data.paidAt) : new Date();
    if (localDay(paidAt) > localDay(new Date())) return reply.code(400).send({error:"future_date"});
    return db.transaction(async tx => {
      const [r] = await tx
        .select({ deposit: rentals.deposit })
        .from(rentals)
        .where(eq(rentals.id, id)).for("update");
      if (!r) return reply.code(404).send({ error: "not found" });
      const available = r.deposit ?? 0;
      if (available <= 0) {
        return reply
          .code(400)
          .send({ error: "no_deposit", message: "Залог пуст — удерживать нечего." });
      }
      const take = parsed.data.amount;
      if (take > available) paymentConflict("Сумма залога изменилась. Обновите расчёт.");
      const newDeposit = available - take;
      const userId = req.user?.userId ?? null;
      let userName = "система";
      if (userId) {
        const [u] = await tx
          .select({ name: usersTable.name })
          .from(usersTable)
          .where(eq(usersTable.id, userId));
        userName = u?.name ?? "система";
      }
      await tx
        .update(rentals)
        .set({ deposit: newDeposit, updatedAt: new Date() })
        .where(eq(rentals.id, id));
      await tx.insert(payments).values({
        rentalId: id,
        type: "deposit_forfeit",
        amount: take,
        method: "deposit",
        paid: true,
        paidAt,
        note: `Удержание из залога: ${parsed.data.comment}`,
        receivedByUserId: userId,
        rollbackSnapshot: {
          kind: "deposit_withhold",
          prevDeposit: available,
        } as unknown as object,
      });
      await logActivity(req, {
        entity: "rental",
        entityId: id,
        action: "deposit_withheld",
        summary: `Удержано из залога ${take} ₽ по аренде #${id}: ${parsed.data.comment}`,
        meta: { paidOn: localDay(paidAt), amount: take, comment: parsed.data.comment, method: "deposit" },
        diff: {
          deposit: {
            label: "Залог",
            from: available,
            to: newDeposit,
            kind: "money",
          },
        },
      }, tx);
      await tx.insert(noteStickers).values({
        entity: "rental",
        entityId: id,
        kind: "note",
        text: `Удержано из залога ${take} ₽: ${parsed.data.comment}`,
        color: "amber",
        createdByUserId: userId,
        createdByName: userName,
      });
      return { ok: true, deposit: newDeposit, withheld: take };
    });
  });

  /**
   * v0.4.3 / v0.4.4: списание просрочки с возможностью выбрать что списываем.
   *  body.target:
   *   • 'days' — только «неоплаченные дни» (rate × days), штраф остаётся
   *   • 'fine' — только штраф 50%, дни остаются
   *   • 'all'  — и дни, и штраф
   *   • undefined — обратная совместимость, считаем как 'all'
   */
  app.post<{
    Params: { id: string };
    Body: {
      comment?: string;
      target?: "all" | "fine" | "days";
      daysCount?: number;
    };
  }>("/:id/debt/forgive-overdue", async (req, reply) => {
    if (!assertFinancialRole(req, reply)) return reply;
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const Body = z.object({
      comment: z.string().max(500).optional(),
      asOf: z.string().date().optional(),
      target: z.enum(["all", "fine", "days"]).optional(),
      // v0.4.55: частичное прощение дней. Если задан — прощается ровно
      // N дней (по сумме N × dailyRate). Применяется только при
      // target='days'. Если undefined — прощается всё (старое поведение).
      daysCount: z.number().int().positive().optional(),
    });
    const parsed = Body.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "validation", issues: parsed.error.issues });
    }
    const target = parsed.data.target ?? "all";
    return db.transaction(async (tx) => {
    const [rental] = await tx
      .select()
      .from(rentals)
      .where(eq(rentals.id, id)).for("update");
    if (!rental) return reply.code(404).send({ error: "not found" });
    if (rental.status !== "active") return reply.code(409).send({ error: "rental_closed" });
    const events = await tx.select().from(debtEntries).where(eq(debtEntries.rentalId,id));
    const asOf = parsed.data.asOf ?? localDay(new Date());
    if(asOf>localDay(new Date())) return reply.code(400).send({error:"future_date"});
    const bill = overdueBill(rental,events,asOf);
    const {days:overdueDays,daysCharge:daysRemaining,fine:fineRemaining,daily:dailyRate}=bill;
    const userId = req.user?.userId ?? null;
    let userName = "система";
    if (userId) {
      const [u] = await tx
        .select({ name: usersTable.name })
        .from(usersTable)
        .where(eq(usersTable.id, userId));
      userName = u?.name ?? "система";
    }

    // v0.4.55/v0.4.68: helper — сдвинуть endPlannedAt на N дней +
    // нормализовать status (overdue → active если новый endPlanned >=
    // сегодня). Возвращает {shift, newStatus} для лога.
    const shiftEndPlanned = async (
      daysToAdd: number,
    ): Promise<{ shift: number; newStatus: string | null }> => {
      if (daysToAdd <= 0) return { shift: 0, newStatus: null };
      const newEnd = new Date(
        rental.endPlannedAt.getTime() + daysToAdd * 86_400_000,
      );
      await tx
        .update(rentals)
        .set({
          endPlannedAt: newEnd,
          updatedAt: sql`now()`,
        })
        .where(eq(rentals.id, id));
      return { shift: daysToAdd, newStatus: null };
    };
    const normalizeIfFullyResolved = async (
      _newDaysRemaining: number,
      _newFineRemaining: number,
    ): Promise<{ shift: number; newStatus: string | null }> => {
      void _newDaysRemaining;
      void _newFineRemaining;
      return { shift: 0, newStatus: null };
    };

    const approve = (days: number, fine: number) => requireDirectorApproval(app, req, reply,
      target === "fine" || !days ? "fine_forgive" : "debt_forgive", () => ({
        summary: "Списание по аренде №" + id + " на " + (days + fine).toLocaleString("ru-RU") + " ₽",
        facts: [
          { label: "Аренда", value: "№" + id },
          { label: "Расчёт на", value: asOf.split("-").reverse().join(".") },
          { label: "Долг за дни", from: daysRemaining + " ₽", to: (daysRemaining - days) + " ₽" },
          { label: "Штраф", from: fineRemaining + " ₽", to: (fineRemaining - fine) + " ₽" },
          { label: "Причина", value: parsed.data.comment || "Не указана" },
        ],
      }));
    if (target === "fine") {
      if (fineRemaining <= 0) {
        return reply.code(400).send({
          error: "already_zero",
          message: "Штраф просрочки уже списан/оплачен.",
        });
      }
      // v0.6.13: частичное прощение штрафа — daysCount × fineDailyRate.
      // Если daysCount задан → прощаем только эту часть. Иначе — весь
      // остаток (старое поведение). endPlanned НЕ сдвигаем (дни остаются
      // в долге, мы прощаем только их штраф).
      const fineDailyRateLocal = Math.round(dailyRate * 0.5);
      const fineAmount =
        parsed.data.daysCount && parsed.data.daysCount > 0
          ? Math.min(
              fineRemaining,
              parsed.data.daysCount * Math.max(1, fineDailyRateLocal),
            )
          : fineRemaining;
      if (!await approve(0, fineAmount)) return reply;
      const [row] = await tx
        .insert(debtEntries)
        .values({
          rentalId: id,
          kind: "overdue_fine_forgive",
          fineBasis:{asOf},
          amount: fineAmount,
          comment: parsed.data.comment ?? null,
          createdByUserId: userId,
          createdByName: userName,
        })
        .returning();
      // v0.4.68: после прощения штрафа — нормализуем status, если
      // суммарная просрочка обнулилась.
      const fineLeftAfter = Math.max(0, fineRemaining - fineAmount);
      const norm = await normalizeIfFullyResolved(daysRemaining, fineLeftAfter);
      await logActivity(req, {
        entity: "rental",
        entityId: id,
        action: "debt_overdue_fine_forgiven",
        summary: `Списан штраф просрочки ${fineAmount} ₽${parsed.data.daysCount ? ` (за ${parsed.data.daysCount} дн)` : ""} по аренде #${id}${parsed.data.comment ? `: ${parsed.data.comment}` : ""}${norm.newStatus ? " · статус → active" : ""}`,
        meta: {
          asOf,
          daysShift: norm.shift,
          newStatus: norm.newStatus,
          daysCount: parsed.data.daysCount ?? null,
          // Для отката прощения «в день совершения»: какую запись удалять.
          // Штраф-прощение endPlanned не сдвигает — восстановление не нужно.
          entryId: row?.id ?? null,
          amount: fineAmount,
        },
        diff: {
          fine: {
            label: "Штраф",
            from: fineRemaining,
            to: fineLeftAfter,
            kind: "money",
          },
        },
      }, tx);
      return {
        row,
        mode: "fine",
        amount: fineAmount,
        daysShift: norm.shift,
        newStatus: norm.newStatus,
      };
    }

    if (target === "days") {
      if (daysRemaining <= 0) {
        return reply.code(400).send({
          error: "already_zero",
          message: "Долг по неоплаченным дням уже списан/оплачен.",
        });
      }
      // v0.4.55: частичное прощение. Если daysCount задан, прощаем
      // ровно N дней (capped до фактического остатка). Иначе — всё.
      const requestedAmount =
        parsed.data.daysCount && parsed.data.daysCount > 0
          ? Math.min(
              daysRemaining,
              parsed.data.daysCount * Math.max(1, dailyRate) - bill.dayCredit,
            )
          : daysRemaining;
      const daysToShift = Math.floor((requestedAmount + bill.dayCredit) / Math.max(1, dailyRate));
      // v0.4.73: при прощении дней автоматически прощаем штраф за эти
      // же дни. Бизнес-логика: «снять день» = «этот день не считать»,
      // включая и штраф. Иначе абсурд: оператор «снял 1 день», а в долге
      // остаётся штраф 250₽ за этот день — оператор ожидал что день
      // полностью убран. fineToForgive = K дней × 0.5 × dailyRate, но
      // не больше реального остатка fine.
      const fineDailyRate = Math.round(dailyRate * 0.5);
      const fineToForgive = Math.min(
        bill.current,
        daysToShift * fineDailyRate,
      );
      if (!await approve(requestedAmount, fineToForgive)) return reply;
      const [row] = await tx
        .insert(debtEntries)
        .values({
          rentalId: id,
          kind: "overdue_days_forgive",
          fineBasis:{dayDelta:-bill.dayCredit},
          amount: requestedAmount,
          comment: parsed.data.comment ?? null,
          createdByUserId: userId,
          createdByName: userName,
          appliedToEndPlanned: true, // v0.4.56: применяем сразу
        })
        .returning();
      // Сдвигаем endPlanned пропорционально прощённой части.
      let autoFineRow: { id: number } | undefined;
      if (fineToForgive > 0) {
        const [r2] = await tx
          .insert(debtEntries)
          .values({
            rentalId: id,
            kind: "overdue_fine_forgive",
            amount: fineToForgive,
            comment: `Авто-списание штрафа за прощённые ${daysToShift} дн`,
            createdByUserId: userId,
            createdByName: userName,
            appliedToEndPlanned: true,
          })
          .returning();
        autoFineRow = r2;
      }
      const shiftRes = await shiftEndPlanned(daysToShift);
      // v0.4.68: страховка — если status всё ещё overdue (например shift=0
      // из-за дробной суммы или legacy-payment частично разобрал дни),
      // но просрочка по дням+штрафу обнулилась → нормализуем.
      const remainAfter = Math.max(0, daysRemaining - requestedAmount);
      const fineAfter = Math.max(0, fineRemaining - fineToForgive);
      const norm =
        shiftRes.newStatus == null
          ? await normalizeIfFullyResolved(remainAfter, fineAfter)
          : { shift: 0, newStatus: null };
      const finalShift = shiftRes.shift + norm.shift;
      const finalStatus = shiftRes.newStatus ?? norm.newStatus;
      await logActivity(req, {
        entity: "rental",
        entityId: id,
        action: "debt_overdue_days_forgiven",
        summary: `Списан долг по дням просрочки ${requestedAmount} ₽ (${daysToShift} дн) по аренде #${id}${parsed.data.comment ? `: ${parsed.data.comment}` : ""}${finalStatus ? " · статус → active" : ""}`,
        meta: {
          asOf,
          daysToShift,
          newStatus: finalStatus,
          // Для отката прощения: какие записи удалить (дни + авто-штраф)
          // и куда вернуть endPlannedAt (абсолютный снимок до сдвига).
          entryIds: [row?.id, autoFineRow?.id].filter(
            (n): n is number => typeof n === "number",
          ),
          endPlannedBefore: rental.endPlannedAt.toISOString(),
          amount: requestedAmount,
          fineAmount: fineToForgive,
        },
        diff: {
          debt: {
            label: "Долг по дням",
            from: daysRemaining,
            to: remainAfter,
            kind: "money",
          },
          fine: { label: "Штраф", from: fineRemaining, to: fineAfter, kind: "money" },
          overdueDays: {
            label: "Дней просрочки",
            from: overdueDays,
            to: Math.max(0, overdueDays - daysToShift),
            kind: "number",
            suffix: "дн",
          },
        },
      }, tx);
      return {
        row,
        mode: "days",
        amount: requestedAmount,
        daysShift: finalShift,
        newStatus: finalStatus,
      };
    }

    // target === 'all' — списываем и дни, и штраф двумя записями.
    if (daysRemaining <= 0 && fineRemaining <= 0) {
      return reply
        .code(400)
        .send({ error: "already_zero", message: "Долг по просрочке уже 0." });
    }
    if (!await approve(daysRemaining, fineRemaining)) return reply;
    const inserted: typeof events = [];
    if (daysRemaining > 0) {
      const [row] = await tx
        .insert(debtEntries)
        .values({
          rentalId: id,
          kind: "overdue_days_forgive",
          fineBasis:{dayDelta:-bill.dayCredit},
          amount: daysRemaining,
          comment: parsed.data.comment ?? null,
          createdByUserId: userId,
          createdByName: userName,
          appliedToEndPlanned: true, // v0.4.56
        })
        .returning();
      if (row) inserted.push(row);
    }
    if (fineRemaining > 0) {
      const [row] = await tx
        .insert(debtEntries)
        .values({
          rentalId: id,
          kind: "overdue_fine_forgive",
          fineBasis:{asOf,clear:true},
          amount: fineRemaining,
          comment: parsed.data.comment ?? null,
          createdByUserId: userId,
          createdByName: userName,
          appliedToEndPlanned: true, // v0.4.56
        })
        .returning();
      if (row) inserted.push(row);
    }
    // v0.4.55: при target='all' сдвигаем endPlanned на дни-часть.
    const daysToShiftAll = bill.days;
    const shiftResAll = await shiftEndPlanned(daysToShiftAll);
    // v0.4.68: после всех списаний остатки = 0 (мы только что списали
    // daysRemaining + fineRemaining). Если shift не сбросил status
    // (было shift=0 из-за нулевого daysRemaining перед операцией) —
    // принудительно нормализуем status и подвинем endPlanned до today.
    const norm =
      shiftResAll.newStatus == null
        ? await normalizeIfFullyResolved(0, 0)
        : { shift: 0, newStatus: null };
    const finalShiftAll = shiftResAll.shift + norm.shift;
    const finalStatusAll = shiftResAll.newStatus ?? norm.newStatus;
    const total = daysRemaining + fineRemaining;
    await logActivity(req, {
      entity: "rental",
      entityId: id,
      action: "debt_overdue_forgiven",
      summary: `Списан долг за просрочку ${total} ₽ (дни ${daysRemaining} + штраф ${fineRemaining}) по аренде #${id}${parsed.data.comment ? `: ${parsed.data.comment}` : ""}${finalShiftAll > 0 ? ` · срок продлён на ${finalShiftAll} дн` : ""}${finalStatusAll ? ", статус → active" : ""}`,
      meta: {
        asOf,
        daysShift: finalShiftAll,
        newStatus: finalStatusAll,
        // Для отката прощения: записи (дни и/или штраф) + снимок endPlanned.
        entryIds: inserted.map((r) => r.id),
        endPlannedBefore: rental.endPlannedAt.toISOString(),
        amountDays: daysRemaining,
        amountFine: fineRemaining,
      },
      diff: {
        debt: {
          label: "Просрочка",
          from: total,
          to: 0,
          kind: "money",
        },
      },
    }, tx);
    return {
      entries: inserted,
      mode: "all",
      amount: total,
      daysShift: finalShiftAll,
      newStatus: finalStatusAll,
    };
    });
  });

  /** Удаление события долга — для случаев когда оператор ошибся
   *  при ручном начислении. Доступно только директору / создателю. */
  app.delete<{
    Params: { id: string; entryId: string };
  }>("/:id/debt/:entryId", async (req, reply) => {
    const id = Number(req.params.id);
    const entryId = Number(req.params.entryId);
    if (!Number.isFinite(id) || !Number.isFinite(entryId))
      return reply.code(400).send({ error: "bad id" });
    if (req.user?.role !== "director" && req.user?.role !== "creator") {
      return reply.code(403).send({ error: "forbidden" });
    }
    const deleted = await db.transaction(async tx => {
      await tx.select({id: rentals.id}).from(rentals).where(eq(rentals.id, id)).for("update");
      const [row] = await tx.select().from(debtEntries)
        .where(and(eq(debtEntries.id, entryId), eq(debtEntries.rentalId, id))).for("update");
      if (!row) return false;
      if (row.kind !== "manual_charge" || row.appliedToEndPlanned)
        paymentConflict("Удалить можно только ручное начисление. Связанные платежи отменяются целиком.");
      const [settled] = await tx.select({id: debtEntries.id}).from(debtEntries)
        .where(and(eq(debtEntries.rentalId, id), eq(debtEntries.kind, "manual_forgive"),
          gt(debtEntries.id, row.id))).limit(1);
      if (settled) paymentConflict("После начисления уже было погашение. Сначала сверьте оплату.");
      await tx.delete(debtEntries).where(eq(debtEntries.id, row.id));
      await logActivity(req, {
        entity: "rental", entityId: id, action: "debt_entry_deleted",
        summary: `Удалено ручное начисление #${entryId} по аренде #${id} (${row.amount} ₽)`,
        meta: { entryId, amount: row.amount, comment: row.comment },
      }, tx);
      return true;
    });
    if (!deleted) return reply.code(404).send({ error: "not found" });
    return { ok: true };
  });

  /**
   * POST /api/rentals/:id/rollback-action — откат БЕЗДЕНЕЖНОЙ операции
   * «в день совершения». Якорь — строка журнала (activityId), а не платёж:
   * эти операции платежей не создают.
   *
   * Поддержано:
   *   • debt_manual                 — начисление ручного долга (удалить запись);
   *   • debt_overdue_fine_forgiven  — прощение штрафа (удалить запись);
   *   • debt_overdue_days_forgiven  — прощение дней (удалить записи дни+авто-
   *                                   штраф, вернуть endPlannedAt из снимка);
   *   • debt_overdue_forgiven       — сброс всей просрочки (аналогично).
   *
   * Условия — зеркало rollback-payment: директор; событие этой аренды
   * и за СЕГОДНЯ по МСК; операция — последнее эффективное действие (по
   * журналу, с учётом «прозрачности» пар откат+операция); аренда не в архиве;
   * в meta есть entryId/entryIds (старые записи без них откату не подлежат).
   */
  app.post<{ Params: { id: string } }>(
    "/:id/rollback-action",
    async (req, reply) => {
      if (!assertRentalRollback(req, reply)) return reply;
      const id = Number(req.params.id);
      if (!Number.isFinite(id))
        return reply.code(400).send({ error: "bad id" });
      const parsed = z
        .object({ activityId: z.number().int().positive(), quickActivityId:z.number().int().positive().optional() })
        .strict()
        .safeParse(req.body);
      if (!parsed.success)
        return reply
          .code(400)
          .send({ error: "validation", issues: parsed.error.issues });
      const activityId = parsed.data.activityId;

      // 22.10 (обходы ключа): откат создания аренды / замены / начислений
      // весь день без ключа = удаление аренды и денег мимо ключа. Первые
      // 10 минут — как раньше, позже — с ключом.
      {
        const [a0] = await db
          .select({ createdAt: activityLog.createdAt, action: activityLog.action })
          .from(activityLog)
          .where(eq(activityLog.id, activityId));
        if (
          a0 &&
          (a0.action.startsWith("parking_") || Date.now() - a0.createdAt.getTime() > UNDO_FREE_MS) &&
          !(await requireDirectorApproval(app, req, reply, a0.action.startsWith("parking_") ? "parking_rollback" : "rollback_late", () =>
            briefRollbackAction(activityId),
          ))
        )
          return reply;
      }

      const SUPPORTED = new Set([
        "debt_manual",
        "debt_overdue_fine_forgiven",
        "debt_overdue_days_forgiven",
        "debt_overdue_forgiven",
        "scooter_swapped",
        "parking_set",
        "parking_ended",
      ]);

      const undoAction = async (tx: RentalTx) => {
        // Такой же порядок блокировок, как у постановки и оплаты паркинга.
        await tx.select({ id: rentals.id }).from(rentals).where(eq(rentals.id, id)).for("update");
        await checkReceipt(tx,req,id,{actionId:activityId});
        const [act] = await tx
          .select()
          .from(activityLog)
          .where(eq(activityLog.id, activityId));
        if (!act || act.entity !== "rental" || act.entityId !== id)
          return { ok: false as const, error: "activity_not_found" as const };
        if (!SUPPORTED.has(act.action))
          return { ok: false as const, error: "unsupported" as const };
        if (mskDateStr(act.createdAt) !== mskDateStr(new Date()))
          return { ok: false as const, error: "too_late" as const };

        const eff = await latestEffectiveStateAction(id, tx);
        if (!eff || eff.id !== activityId)
          return { ok: false as const, error: "not_last" as const };

        const [rentalNow] = await tx
          .select()
          .from(rentals)
          .where(eq(rentals.id, id));
        if (!rentalNow)
          return { ok: false as const, error: "rental_not_found" as const };
        if (rentalNow.archivedAt)
          return { ok: false as const, error: "archived" as const };

        const meta = (act.meta ?? {}) as {
          entryId?: number | null;
          entryIds?: number[];
          endPlannedBefore?: string;
          amount?: number;
          fineAmount?: number;
          amountDays?: number;
          amountFine?: number;
          // swap
          swapId?: number | null;
          feeAmount?: number;
          feePaymentId?: number | null;
          prevScooterId?: number | null;
          newScooterId?: number;
          prevScooterStatusBefore?: string | null;
          fromRepair?: boolean; completedJobIds?: number[];
          mileageAtStartBefore?: number | null;
          noteBefore?: string | null;
          refundAmount?: number;
          refundToDeposit?: number; surplusId?:number;
          cashRefundId?: number;
          reducedFees?: {id:number; amount:number; reduced:number; createdAt:string; method:typeof payments.$inferSelect.method; note:string|null}[];
          clientId?: number | null;
          prevMileageBefore?: number | null;
          prevMileageAfter?: number | null;
          // parking
          sessionId?: number | null;
          before?: {
            endDate?: string;
            days?: number;
            amount?: number;
            paidAmount?: number;
          };
          delta?: number;
          // parking ранний возврат: излишек, вернувшийся на депозит
          refund?: number;
        };

        // ── Откат замены скутера: вернуть прежний скутер на аренду,
        //    статусы скутеров и пробег/заметку как до свапа, удалить запись
        //    замены, неоплаченную доплату и возврат разницы из депозита. ──
        if (act.action === "scooter_swapped") {
          if (typeof meta.swapId !== "number")
            return { ok: false as const, error: "legacy_no_meta" as const };
          const [swapRow] = await tx
            .select()
            .from(scooterSwaps)
            .where(eq(scooterSwaps.id, meta.swapId));
          if (!swapRow)
            return { ok: false as const, error: "already_undone" as const };
          // Состояние разъехалось (свап поверх свапа ловится not_last, но
          // подстрахуемся): текущий скутер аренды должен быть «новым».
          if (rentalNow.scooterId !== swapRow.newScooterId)
            return { ok: false as const, error: "state_changed" as const };
          // Доплата уже принята? Тогда сначала откатывают её приём.
          if (typeof meta.feePaymentId === "number") {
            const [feePay] = await tx
              .select({ id: payments.id, paid: payments.paid })
              .from(payments)
              .where(eq(payments.id, meta.feePaymentId));
            if (feePay?.paid)
              return { ok: false as const, error: "fee_paid" as const };
            if (feePay)
              await tx.delete(payments).where(eq(payments.id, feePay.id));
          }
          await tx
            .update(rentals)
            .set({
              scooterId: swapRow.prevScooterId,
              mileageAtStart: meta.mileageAtStartBefore ?? null,
              note: meta.noteBefore ?? null,
              updatedAt: sql`now()`,
            })
            .where(eq(rentals.id, id));
          // Новый скутер — обратно в парк; прежний — в статус до свапа.
          await tx
            .update(scooters)
            .set({ baseStatus: meta.fromRepair ? "repair" : "rental_pool", updatedAt: sql`now()` })
            .where(eq(scooters.id, swapRow.newScooterId));
          if (meta.completedJobIds?.length) {
            await tx.update(repairJobs).set({ status: "in_progress", completedAt: null, completedByUserId: null, updatedAt: new Date() })
              .where(and(inArray(repairJobs.id, meta.completedJobIds), eq(repairJobs.scooterId, swapRow.newScooterId)));
          }
          if (swapRow.prevScooterId != null) {
            await tx
              .update(scooters)
              .set({
                baseStatus: (meta.prevScooterStatusBefore ??
                  "rental_pool") as typeof scooters.$inferSelect.baseStatus,
                updatedAt: sql`now()`,
              })
              .where(eq(scooters.id, swapRow.prevScooterId));
            // 17.10: пробег, введённый при замене, — обратно, если после
            // замены его никто не менял.
            if (
              typeof meta.prevMileageBefore === "number" &&
              typeof meta.prevMileageAfter === "number" &&
              meta.prevMileageAfter !== meta.prevMileageBefore
            ) {
              await tx
                .update(scooters)
                .set({ mileage: meta.prevMileageBefore, mileageNeedsCheck: true, updatedAt: sql`now()` })
                .where(
                  and(
                    eq(scooters.id, swapRow.prevScooterId),
                    eq(scooters.mileage, meta.prevMileageAfter),
                  ),
                );
            }
          }
          const credit=meta.refundToDeposit ?? meta.refundAmount ?? 0;
          if (credit && meta.clientId) {
            if(meta.surplusId) await reverseSwapCredit(tx,meta.clientId,credit,meta.surplusId);
            else await spendBalance(tx,meta.clientId,credit);
          }
          if (meta.cashRefundId) {
            const gone = await tx.delete(payments).where(and(eq(payments.rentalId,id),eq(payments.id,meta.cashRefundId),
              eq(payments.type,"refund"))).returning({id:payments.id});
            if (!gone.length) paymentConflict("Возврат уже изменён. Проверьте кассу.");
          }
          for (const fee of meta.reducedFees ?? []) {
            if(fee.amount===fee.reduced){
              await tx.insert(payments).values({id:fee.id,rentalId:id,amount:fee.amount,createdAt:new Date(fee.createdAt),
                type:"swap_fee",paid:false,method:fee.method,note:fee.note});
            } else {
              const restored=await tx.update(payments).set({amount:fee.amount}).where(and(eq(payments.id,fee.id),
                eq(payments.rentalId,id),eq(payments.paid,false),eq(payments.amount,fee.amount-fee.reduced))).returning({id:payments.id});
              if(!restored.length) paymentConflict("Доплата уже изменена.");
            }
          }
          await tx.delete(scooterSwaps).where(eq(scooterSwaps.id, swapRow.id));
          return {
            ok: true as const,
            action: act.action,
            restoredTotal: meta.feeAmount ?? 0,
            endBefore: null,
            endAfter: null,
            swapInfo: {
              prevScooterId: swapRow.prevScooterId,
              newScooterId: swapRow.newScooterId,
              refundAmount: credit, cashRefundId:meta.cashRefundId,
            },
            parkingInfo: undefined,
          };
        }

        // ── Откат постановки на паркинг: удалить сессию, вернуть сдвиг
        //    возврата (как в DELETE сессии), убрать сегодняшний стикер. ──
        if (act.action === "parking_set") {
          if (typeof meta.sessionId !== "number")
            return { ok: false as const, error: "legacy_no_meta" as const };
          const [sess] = await tx
            .select()
            .from(parkingSessions)
            .where(
              and(
                eq(parkingSessions.id, meta.sessionId),
                eq(parkingSessions.rentalId, id),
              ),
            );
          if (!sess)
            return { ok: false as const, error: "already_undone" as const };
          if ((sess.paidAmount ?? 0) > 0)
            return { ok: false as const, error: "parking_paid" as const };
          await tx
            .delete(parkingSessions)
            .where(eq(parkingSessions.id, sess.id));
          if (sess.days > 0) {
            await tx
              .update(rentals)
              .set({
                endPlannedAt: new Date(
                  rentalNow.endPlannedAt.getTime() -
                    sess.days * 86_400_000,
                ),
                updatedAt: sql`now()`,
              })
              .where(eq(rentals.id, id));
          }
          if (sess.stickerId) await tx.delete(noteStickers).where(and(
            eq(noteStickers.id, sess.stickerId), eq(noteStickers.entityId, id), eq(noteStickers.kind, "parking"),
          ));
          return {
            ok: true as const,
            action: act.action,
            restoredTotal: sess.amount,
            endBefore: null,
            endAfter: null,
            swapInfo: undefined,
            parkingInfo: {
              startDate: sess.startDate,
              endDate: sess.endDate,
              days: sess.days,
            },
          };
        }

        // ── Откат снятия с паркинга: сессия снова active с прежними
        //    датами/суммой, сдвиг возврата от снятия отменяется. ──
        if (act.action === "parking_ended") {
          if (typeof meta.sessionId !== "number" || !meta.before)
            return { ok: false as const, error: "legacy_no_meta" as const };
          const [sess] = await tx
            .select()
            .from(parkingSessions)
            .where(
              and(
                eq(parkingSessions.id, meta.sessionId),
                eq(parkingSessions.rentalId, id),
              ),
            );
          if (!sess || sess.status !== "ended")
            return { ok: false as const, error: "already_undone" as const };
          const refundBack = meta.refund ?? 0;
          if (refundBack > 0) {
            if (!meta.clientId || meta.clientId !== rentalNow.clientId)
              return { ok: false as const, error: "state_changed" as const };
            if(meta.surplusId) await reverseSwapCredit(tx,meta.clientId,refundBack,meta.surplusId,"parking");
            else {
            const [ok] = await tx.update(clients)
              .set({ depositBalance: sql`${clients.depositBalance} - ${refundBack}` })
              .where(and(eq(clients.id, meta.clientId), sql`${clients.depositBalance} >= ${refundBack}`))
              .returning({ id: clients.id });
            if (!ok) return { ok: false as const, error: "deposit_spent" as const };
            }
          }
          await tx
            .update(parkingSessions)
            .set({
              endDate: meta.before.endDate ?? sess.endDate,
              days: meta.before.days ?? sess.days,
              amount: meta.before.amount ?? sess.amount,
              // v3.3: ранний возврат менял paidAmount — восстанавливаем.
              paidAmount: meta.before.paidAmount ?? sess.paidAmount,
              status: "active",
              endedAt: null,
            })
            .where(eq(parkingSessions.id, sess.id));
          const delta = typeof meta.delta === "number" ? meta.delta : 0;
          if (delta !== 0) {
            await tx
              .update(rentals)
              .set({
                endPlannedAt: new Date(
                  rentalNow.endPlannedAt.getTime() - delta * 86_400_000,
                ),
                updatedAt: sql`now()`,
              })
              .where(eq(rentals.id, id));
          }
          return {
            ok: true as const,
            action: act.action,
            restoredTotal: meta.before.amount ?? 0,
            endBefore: null,
            endAfter: null,
            swapInfo: undefined,
            parkingInfo: {
              startDate: sess.startDate,
              endDate: meta.before.endDate ?? sess.endDate,
              days: meta.before.days ?? sess.days,
            },
          };
        }

        // Какие записи долга удалить. Для дней/всего — массив, для
        // штрафа/ручного — одна. Старые события (до этого релиза) meta не
        // имеют — откат недоступен, честно говорим.
        const entryIds =
          act.action === "debt_overdue_days_forgiven" ||
          act.action === "debt_overdue_forgiven"
            ? meta.entryIds ?? []
            : typeof meta.entryId === "number"
              ? [meta.entryId]
              : [];
        if (entryIds.length === 0)
          return { ok: false as const, error: "legacy_no_meta" as const };

        const deleted = await tx
          .delete(debtEntries)
          .where(
            and(
              inArray(debtEntries.id, entryIds),
              eq(debtEntries.rentalId, id),
            ),
          )
          .returning({ id: debtEntries.id, amount: debtEntries.amount });
        if (deleted.length === 0)
          return { ok: false as const, error: "already_undone" as const };

        // Прощение дней / всего сдвигало endPlannedAt — возвращаем из снимка.
        let endBefore: Date | null = null;
        let endAfter: Date | null = null;
        if (
          (act.action === "debt_overdue_days_forgiven" ||
            act.action === "debt_overdue_forgiven") &&
          meta.endPlannedBefore
        ) {
          endBefore = rentalNow.endPlannedAt;
          endAfter = new Date(meta.endPlannedBefore);
          await tx
            .update(rentals)
            .set({ endPlannedAt: endAfter, updatedAt: sql`now()` })
            .where(eq(rentals.id, id));
        }

        const restoredTotal = deleted.reduce((s, r) => s + (r.amount ?? 0), 0);
        return {
          ok: true as const,
          action: act.action,
          restoredTotal,
          endBefore,
          endAfter,
          swapInfo: undefined,
          parkingInfo: undefined,
        };
      };

      const out = await db.transaction(async tx => {
        const out = await undoAction(tx);
        if (!out.ok) return out;
        const summary = await summaryForRental(id, tx);
        const [original] = await tx.select({id:activityLog.id, userId:activityLog.userId, userName:activityLog.userName,
          createdAt:activityLog.createdAt}).from(activityLog).where(eq(activityLog.id,activityId));
        const KIND_BY_ACTION: Record<string, string> = {
          debt_manual: "manual_debt",
          debt_overdue_fine_forgiven: "forgive_fine",
          debt_overdue_days_forgiven: "forgive_days",
          debt_overdue_forgiven: "forgive_all",
          scooter_swapped: "swap",
          parking_set: "parking_set",
          parking_ended: "parking_end",
        };
        const TITLE_BY_ACTION: Record<string, string> = {
          debt_manual: "начисления долга",
          debt_overdue_fine_forgiven: "прощения штрафа",
          debt_overdue_days_forgiven: "прощения дней просрочки",
          debt_overdue_forgiven: "прощения просрочки",
          scooter_swapped: "замены скутера",
          parking_set: "постановки на паркинг",
          parking_ended: "снятия с паркинга",
        };

        // Сводка и diff — по виду операции.
        let logSummary: string;
        let logDiff: DiffPayload;
        if (out.action === "scooter_swapped") {
          const ids = [
            out.swapInfo?.prevScooterId,
            out.swapInfo?.newScooterId,
          ].filter((n): n is number => typeof n === "number");
          const named = ids.length
            ? await tx
                .select({ id: scooters.id, name: scooters.name })
                .from(scooters)
                .where(inArray(scooters.id, ids))
            : [];
          const nameOf = (sid: number | null | undefined) =>
            named.find((s) => s.id === sid)?.name ?? (sid ? `#${sid}` : "—");
          logSummary = `Откат замены скутера ${summary} — вернулся ${nameOf(out.swapInfo?.prevScooterId)}${out.swapInfo?.cashRefundId ? ", отменён возврат наличными" : ""}${(out.swapInfo?.refundAmount ?? 0) > 0 ? `, возврат ${out.swapInfo!.refundAmount.toLocaleString("ru-RU")} ₽ снят с депозита` : ""}${out.restoredTotal > 0 ? `, доплата ${out.restoredTotal.toLocaleString("ru-RU")} ₽ отменена` : ""}`;
          logDiff = {
            scooter: {
              label: "Скутер",
              from: nameOf(out.swapInfo?.newScooterId),
              to: nameOf(out.swapInfo?.prevScooterId),
              kind: "text",
            },
          };
        } else if (out.action === "parking_set") {
          logSummary = `Откат постановки на паркинг ${summary} — сессия ${out.parkingInfo?.startDate ?? ""} удалена${(out.parkingInfo?.days ?? 0) > 0 ? `, возврат сдвинут назад на ${out.parkingInfo!.days} дн` : ""}`;
          logDiff = {
            parking: {
              label: "Паркинг",
              from: "поставлен",
              to: "отменён",
              kind: "text",
            },
          };
        } else if (out.action === "parking_ended") {
          logSummary = `Откат снятия с паркинга ${summary} — сессия снова открыта (${out.parkingInfo?.startDate ?? ""}–)`;
          logDiff = {
            parking: {
              label: "Паркинг",
              from: "снят",
              to: "снова идёт",
              kind: "text",
            },
          };
        } else {
          logSummary = `Откат ${TITLE_BY_ACTION[out.action] ?? "операции"} ${summary} — ${out.restoredTotal.toLocaleString("ru-RU")} ₽ ${out.action === "debt_manual" ? "снято с долга" : "вернулось в долг"}`;
          logDiff = {
            debt: {
              label: out.action === "debt_manual" ? "Начисление" : "Прощение",
              from: out.restoredTotal,
              to: 0,
              kind: "money",
            },
            ...(out.endBefore && out.endAfter
              ? {
                  endPlannedAt: {
                    label: "Возврат",
                    from: out.endBefore.toISOString(),
                    to: out.endAfter.toISOString(),
                    kind: "date",
                  },
                }
              : {}),
          };
        }
        await logActivity(req, {
          entity: "rental",
          entityId: id,
          action: "action_rolled_back",
          summary: logSummary,
          meta: { source:quickReceipt(req) ? "quick_undo" : "history_rollback", original, activityId, amount: out.restoredTotal, kind: KIND_BY_ACTION[out.action] ?? null },
          diff: logDiff,
        }, tx);
        return out;
      });
      if (!out.ok) {
        const map: Record<string, [number, string]> = {
          activity_not_found: [404, "Событие не найдено или не относится к этой аренде."],
          too_late: [409, "Откатывать можно только в день действия — завтра уже нельзя."],
          not_last: [409, "Откатить можно только последнее действие. Сначала откатите более позднее."],
          unsupported: [422, "Откат этого типа события не поддерживается."],
          legacy_no_meta: [422, "Событие создано до обновления — откат для него недоступен."],
          already_undone: [409, "Откатывать нечего — записи уже удалены/изменены."],
          rental_not_found: [404, "Аренда не найдена."],
          archived: [409, "Аренда в архиве — откат недоступен."],
          state_changed: [409, "Состояние аренды уже изменилось — откат невозможен."],
          fee_paid: [409, "Доплата за замену уже принята — сначала откатите её приём."],
          deposit_spent: [409, "Не хватает средств на депозите для отмены досрочного снятия."],
          parking_paid: [409, "По паркингу уже принята оплата — сначала откатите её."],
        };
        const [code, message] = map[out.error] ?? [400, "Не удалось откатить."];
        return reply.code(code).send({ error: out.error, message });
      }

      return { ok: true };
    },
  );
}
