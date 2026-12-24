import sharp from "sharp";
import {makeFileKey,putObject,removeObject} from "../storage/index.js";
import { correctionInput, CorrectionConflict } from "../services/buyoutCorrection.js";
import { applyBuyoutCorrection } from "../services/applyBuyoutCorrection.js";
import { debit, walletSchema, walletPart, depositNote, type Wallet, conflict } from "../services/clientWallet.js";
import { agreedSettlement, moscowDay, payoffStart, payoffQuote, settlementChanges, type Settlement } from "../services/buyoutSettlement.js";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { activeRentalIds, activeRentalConflict } from "../services/rentalGuard.js";
import {
  appSettings,
  buyoutDeals,
  buyoutRevisions,
  buyoutPayments,
  buyoutSchedule,
  clients,
  debtorStageEvents,
  debtors,
  saleManagers,
  scooterModels,
  scooters,
  users,
} from "../db/schema.js";
import { logActivity } from "../services/activityLog.js";
import { requireRole } from "../auth/plugin.js";
import { requireDirectorApproval } from "./approvals.js";
import { scooterLabel } from "./scooters.js";
import {
  applyPayment,
  buildSchedule,
  computeDiscipline,
  computeProgress,
  computeTerms,
  DEFAULT_MARKUPS,
  type BuyoutPeriod,
} from "../services/buyoutMath.js";

/**
 * «Аренда с выкупом» (задание 01.09).
 *
 * Сделка ведётся по шагам: клиент → проверка по чёрным спискам → техника →
 * условия (взнос, срок, периодичность) → договор → подписание. Подписание
 * строит график платежей и переводит технику в статус «Выкуп».
 *
 * Дальше живёт график: приём платежа гасит ближайшие непогашенные строки,
 * переплата уходит в досрочное погашение. Полное досрочное закрывает
 * сделку. Просрочка считается по графику, а не хранится флагом — иначе она
 * «протухает» при любой правке.
 *
 * Наценка за срок — справочник в app_settings, правится с ключом директора.
 */

const MARKUPS_KEY = "buyout_markups";
const directorOnly:ReturnType<typeof requireRole> = async(req,reply)=>{
  await requireRole("director")(req,reply);
  if(!reply.sent&&req.user.role!=="director")reply.code(403).send({error:"only_director"});
};

async function loadMarkups(): Promise<Record<number, number>> {
  const [row] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, MARKUPS_KEY));
  if (!row?.value) return DEFAULT_MARKUPS;
  try {
    const parsed = JSON.parse(row.value) as Record<string, number>;
    const out: Record<number, number> = { ...DEFAULT_MARKUPS };
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(k);
      if (Number.isFinite(n) && Number.isFinite(v)) out[n] = Math.round(v);
    }
    return out;
  } catch {
    return DEFAULT_MARKUPS;
  }
}

const DealBody = z
  .object({
    clientId: z.number().int().positive().optional().nullable(),
    scooterId: z.number().int().positive().optional().nullable(),
    managerId: z.number().int().positive().optional().nullable(),
    scooterPrice: z.number().int().min(0).optional(),
    customTariff: z.boolean().optional(),
    termMonths: z.number().int().min(1).max(24).optional(),
    downPayment: z.number().int().min(0).optional(),
    period: z.enum(["month", "week"]).optional(),
    startDate: z.string().date().optional().nullable(),
    blacklistChecked: z.boolean().optional(),
    airtagConfirmed: z.boolean().optional(),
    comment: z.string().max(1000).optional().nullable(),
    /**
     * 06.09 (п.15): свой график — даты и суммы вручную; paidAt у строки
     * означает «уже оплачено» (сделка задним числом). null — автоматически.
     */
    customSchedule: z
      .array(
        z.object({
          dueDate: z.string().date(),
          amount: z.number().int().min(1),
          paidAt: z.string().date().nullable().optional(),
        }),
      )
      .max(120)
      .optional()
      .nullable(),
  })
  .strict();

type CustomRow = { dueDate: string; amount: number; paidAt?: string | null };
type ScheduleRowLike = { seq: number; dueDate: string; amount: number };

const fmtMoney = (n: number) => n.toLocaleString("ru-RU");

function dealLabel(d: { id: number; scooterName: string | null }) {
  return `аренда с выкупом #${String(d.id).padStart(4, "0")}${d.scooterName ? ` · ${d.scooterName}` : ""}`;
}

async function checkTariff(app: FastifyInstance, req: Parameters<typeof requireDirectorApproval>[1],
  reply: Parameters<typeof requireDirectorApproval>[2], values: Record<string, unknown>, before: typeof buyoutDeals.$inferSelect | null) {
  const months = Number(values.termMonths);
  const rows = (values.customSchedule ?? []) as CustomRow[];
  const normal = (list: CustomRow[] | null) => JSON.stringify((list ?? []).map(r => [r.dueDate, r.amount, r.paidAt || null]));
  if (rows.some(r => r.paidAt && !validPaymentDate(r.paidAt)) ||
      (rows.length && rows.reduce((sum,r) => sum + r.amount,0) !== values.financed)) {
    reply.code(400).send({error:"invalid_schedule", message:"Проверьте даты оплат и сумму графика"});
    return false;
  }
  if (values.financed && !rows.length && Number(values.financed) < months * (values.period === "week" ? 4 : 1)) {
    reply.code(400).send({error:"invalid_schedule", message:"Остаток меньше числа платежей. Сократите срок или задайте свой график"});
    return false;
  }
  if (!values.customTariff) {
    if (months <= 6 || (before?.termMonths === months && !before.customTariff)) return true;
    reply.code(400).send({ error: "custom_required", message: "Выберите произвольный тариф" });
    return false;
  }
  const total = Number(values.total);
  if (!total || total > 1000000000 || Number(values.downPayment) >= total) {
    reply.code(400).send({ error: "invalid_tariff" });
    return false;
  }
  if (before?.customTariff && before.total === total && before.termMonths === months &&
      before.period === values.period && before.downPayment === values.downPayment &&
      before.startDate === values.startDate && normal(before.customSchedule as CustomRow[] | null) === normal(rows) &&
      (values.scooterId === undefined || before.scooterId === values.scooterId) &&
      (values.clientId === undefined || before.clientId === values.clientId)) return true;
  return requireDirectorApproval(app, req, reply, "buyout_custom", () => ({
    summary: "Аренда с выкупом · произвольный тариф",
    facts: [
      { label: "Техника", value: String(values.scooterName ?? before?.scooterName ?? "Не выбрана") },
      { label: "Клиент", value: "№" + (values.clientId ?? before?.clientId ?? "—") },
      { label: "Срок", value: months + " мес." },
      { label: "Итого", value: fmtMoney(total) + " ₽" },
      { label: "Взнос", value: fmtMoney(Number(values.downPayment)) + " ₽" },
      { label: "Остаток", value: fmtMoney(Number(values.financed)) + " ₽" },
      { label: "Первый платёж", value: String(values.startDate ?? "—").split("-").reverse().join(".") },
      ...(rows.length ? [{label:"Свой график", value:rows.length<=12
        ? rows.map(r => r.dueDate.split("-").reverse().join(".") + " · " + fmtMoney(r.amount) + " ₽" + (r.paidAt ? " (оплачено " + r.paidAt + ")" : "")).join(", ")
        : rows.length+" пл. до "+rows.at(-1)!.dueDate.split("-").reverse().join(".")+
          " · от "+fmtMoney(Math.min(...rows.map(r=>r.amount)))+" до "+fmtMoney(Math.max(...rows.map(r=>r.amount)))+
          " ₽ · внесено ранее "+fmtMoney(rows.reduce((n,r)=>n+(r.paidAt?r.amount:0),0))+" ₽"}]
        : [{label: values.period === "week" ? "Еженедельно" : "Ежемесячно", value: values.paymentsCount + " пл. · первый " + fmtMoney(Number(values.paymentAmount)) + " ₽"}]),
    ],
  }));
}

export async function buyoutRoutes(app: FastifyInstance) {
  /* ==================== СПРАВОЧНИК НАЦЕНОК ==================== */

  const layout=z.object({
    priority:z.enum(["due","balance","history"]),
    compensation:z.enum(["separate","next"]),
    scheduleOrder:z.enum(["nearest","chronological"]).default("nearest"),
  }).strict();
  app.get("/layout",async req=>{
    const key="buyout-layout:"+req.user.userId;
    const [row]=await db.select({value:appSettings.value}).from(appSettings).where(eq(appSettings.key,key));
    const stored=layout.safeParse(row?.value?JSON.parse(row.value):null);
    return stored.success?stored.data:{priority:"due",compensation:"separate",scheduleOrder:"nearest"};
  });
  app.put("/layout",async(req,reply)=>{
    const parsed=layout.safeParse(req.body);
    if(!parsed.success)return reply.code(400).send({message:"Проверьте вид выкупа."});
    const userId=req.user.userId;
    const data={value:JSON.stringify(parsed.data),updatedByUserId:userId,updatedAt:new Date()};
    await db.insert(appSettings).values({key:"buyout-layout:"+userId,...data}).onConflictDoUpdate({target:appSettings.key,set:data});
    return parsed.data;
  });

  app.post<{ Params: { id: string } }>("/deals/:id/correction", { preHandler: directorOnly,bodyLimit:4*1024*1024 }, async (req,reply)=>{
    const id=Number(req.params.id);
    const data=correctionInput.safeParse(req.body);
    if(!Number.isSafeInteger(id) || id<1 || !data.success)
      return reply.code(400).send({message:"Проверьте даты, суммы взносов и причину исправления."});
    const keys:string[]=[];
    const photos=data.data.photos??[];
    if(photos.length&&data.data.entry?.kind!=="damage")
      return reply.code(400).send({message:"Фото можно добавить только к акту ущерба."});
    try {
      if(data.data.confirm)for(const photo of photos){
        const body=Buffer.from(photo.split(",")[1]!,"base64");
        if(body[0]!==255||body[1]!==216)throw new CorrectionConflict("Повреждённое фото. Выберите другой файл.");
        const image=await sharp(body,{limitInputPixels:8000000}).rotate().resize(1800,1800,{fit:"inside",withoutEnlargement:true})
          .jpeg({quality:90}).toBuffer().catch(()=>{throw new CorrectionConflict("Не удалось прочитать фото. Выберите другой файл.")});
        const key=makeFileKey("buyout-damage/"+id,"photo.jpg");
        await putObject(key,image,"image/jpeg");
        keys.push(key);
      }
      return await db.transaction(tx=>applyBuyoutCorrection(tx,req,id,data.data,keys));
    } catch (error) {
      if(keys.length)await Promise.allSettled(keys.map(key=>removeObject(key)));
      if(error instanceof CorrectionConflict) return reply.code(409).send({message:error.message});
      throw error;
    }
  });

  app.get<{Params:{id:string}}>("/deals/:id/revisions",{preHandler:directorOnly},async(req,reply)=>{
    const id=Number(req.params.id);
    if(!Number.isSafeInteger(id)||id<1)return reply.code(400).send({error:"invalid_id"});
    const revisions=await db.select({record:buyoutRevisions,author:users.name}).from(buyoutRevisions)
      .leftJoin(users,eq(users.id,buyoutRevisions.userId)).where(eq(buyoutRevisions.dealId,id)).orderBy(desc(buyoutRevisions.id));
    return {items:revisions.map(({record:r,author})=>({
      id:r.id,author,createdAt:r.createdAt,entry:r.entry,reason:r.reason,reversedAt:r.reversedAt,reversalReason:r.reversalReason,
      before:r.before.terms,after:r.after.terms,dates:r.after.receipts.flatMap(p=>{
        const old=r.before.receipts.find(v=>v.id===p.id);
        return old&&old.paidAt!==p.paidAt?[{id:p.id,from:old.paidAt,to:p.paidAt}]:[];
      }),
    }))};
  });

  app.get("/markups", async () => ({ markups: await loadMarkups() }));

  app.put("/markups", async (req, reply) => {
    const Body = z.object({ markups: z.record(z.string(), z.number().int().min(0)) });
    const parsed = Body.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "bad body" });
    // Наценка — деньги компании: правка только с ключом директора.
    if (!(await requireDirectorApproval(app, req, reply, "buyout_markups"))) return;
    const before = await loadMarkups();
    const value = JSON.stringify(parsed.data.markups);
    const [existing] = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, MARKUPS_KEY));
    if (existing) {
      await db
        .update(appSettings)
        .set({ value })
        .where(eq(appSettings.key, MARKUPS_KEY));
    } else {
      await db.insert(appSettings).values({ key: MARKUPS_KEY, value });
    }
    const changes = Object.entries(parsed.data.markups)
      .filter(([k, v]) => before[Number(k)] !== v)
      .map(([k, v]) => `${k} мес: ${fmtMoney(before[Number(k)] ?? 0)} → ${fmtMoney(v)} ₽`);
    await logActivity(req, {
      entity: "settings",
      action: "buyout_markups_changed",
      summary: `Наценка за срок выкупа изменена${changes.length ? `: ${changes.join(" · ")}` : ""}`,
      meta: { before, after: parsed.data.markups },
    });
    return { markups: parsed.data.markups };
  });

  /* ==================== СДЕЛКИ ==================== */

  app.get("/deals", async () => {
    const rows = await db
      .select({
        deal: buyoutDeals,
        clientName: clients.name,
        clientPhone: clients.phone,
        purchasePrice: scooters.purchasePrice,
        blacklisted: clients.blacklisted,
        managerName: saleManagers.name,
        managerColor: saleManagers.avatarColor,
        createdBy: users.name,
      })
      .from(buyoutDeals)
      .leftJoin(clients, eq(clients.id, buyoutDeals.clientId))
      .leftJoin(scooters, eq(scooters.id, buyoutDeals.scooterId))
      .leftJoin(saleManagers, eq(saleManagers.id, buyoutDeals.managerId))
      .leftJoin(users, eq(users.id, buyoutDeals.createdByUserId))
      .orderBy(desc(buyoutDeals.createdAt))
      .limit(1000);

    const ids = rows.map((r) => r.deal.id);
    const schedule = ids.length
      ? await db
          .select()
          .from(buyoutSchedule)
          .where(inArray(buyoutSchedule.dealId, ids))
          .orderBy(asc(buyoutSchedule.seq))
      : [];
    const charges=new Map<number,{id:number;kind:string;dueDate:string;amount:number}[]>();
    const investments=new Map<number,{id:number;date:string;cost:number}[]>();
    if(ids.length){
      const records=await db.select({dealId:buyoutRevisions.dealId,id:buyoutRevisions.id,entry:buyoutRevisions.entry})
        .from(buyoutRevisions).where(and(inArray(buyoutRevisions.dealId,ids),sql`${buyoutRevisions.reversedAt} IS NULL`));
      for(const row of records)if(row.entry?.charge&&row.entry.dueDate){
        const list=charges.get(row.dealId)??[];
        const credit=records.reduce((s,v)=>s+(v.entry?.credit?.basis===row.id?v.entry.credit.amount:0),0);
        list.push({id:row.id,kind:row.entry.kind,dueDate:row.entry.dueDate,amount:row.entry.charge-credit});
        charges.set(row.dealId,list);
      }
      for(const row of records)if(row.entry?.cost){
        const list=investments.get(row.dealId)??[];
        list.push({id:row.id,date:row.entry.date,cost:row.entry.cost});
        investments.set(row.dealId,list);
      }
    }
    const byDeal = new Map<number, typeof schedule>();
    for (const r of schedule) {
      const list = byDeal.get(r.dealId) ?? [];
      list.push(r);
      byDeal.set(r.dealId, list);
    }
    // 23.10: открытое дело в «Должниках» по сделке — для кнопки «Открыть дело».
    const openCases = ids.length
      ? await db
          .select({ id: debtors.id, caseNumber: debtors.caseNumber, dealId: debtors.buyoutDealId })
          .from(debtors)
          .where(
            and(
              inArray(debtors.buyoutDealId, ids),
              sql`${debtors.stage}::text NOT LIKE 'closed_%'`,
            ),
          )
      : [];

    return {
      items: rows.map((r) => {
        const rows2 = byDeal.get(r.deal.id) ?? [];
        const dc = openCases.find((c) => c.dealId === r.deal.id);
        return {
          ...r.deal,
          purchasePrice: r.purchasePrice,
          charges:charges.get(r.deal.id)??[],
          investments: investments.get(r.deal.id)??[],
          debtorCase: dc ? { id: dc.id, caseNumber: dc.caseNumber } : null,
          clientName: r.clientName,
          clientPhone: r.clientPhone,
          clientBlacklisted: r.blacklisted ?? false,
          managerName: r.managerName,
          managerColor: r.managerColor,
          createdBy: r.createdBy,
          schedule: rows2,
          progress: computeProgress(r.deal, rows2),
        };
      }),
    };
  });

  /**
   * Все платежи по выкупам одним списком (01.09).
   *
   * Нужен для «Динамики платежей» в обзоре: график и цифры должны быть
   * привязаны к календарю, как в «Продажах». Тянуть их по одной сделке
   * значило бы делать N запросов ради одной кривой.
   */
  app.get("/payments", async () => {
    const rows = await db
      .select({
        id: buyoutPayments.id,
        dealId: buyoutPayments.dealId,
        amount: buyoutPayments.amount,
        depositSpent: buyoutPayments.depositSpent,
        kind: buyoutPayments.kind,
        method: buyoutPayments.method,
        paidAt: buyoutPayments.paidAt,
        clientName: clients.name,
      })
      .from(buyoutPayments)
      .leftJoin(buyoutDeals, eq(buyoutDeals.id, buyoutPayments.dealId))
      .leftJoin(clients, eq(clients.id, buyoutDeals.clientId))
      .orderBy(desc(buyoutPayments.paidAt));
    return { items: rows };
  });

  app.post("/deals", async (req, reply) => {
    const parsed = DealBody.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "bad body", details: parsed.error.issues });
    }
    // Техника в живой аренде в выкуп не идёт — правило заказчика (04.09).
    if (parsed.data.scooterId != null) {
      const busy = await activeRentalIds(parsed.data.scooterId);
      if (busy.length) return reply.code(409).send(activeRentalConflict(busy));
    }
    const values = await buildValues(parsed.data, null);
    if (!await checkTariff(app, req, reply, values, null)) return;
    const [row] = await db
      .insert(buyoutDeals)
      .values({ ...values, createdByUserId: req.user?.userId ?? null })
      .returning();
    await logActivity(req, {
      entity: "buyout",
      entityId: row!.id,
      action: "created",
      summary: `Создан ${dealLabel(row!)}`,
    });
    return reply.code(201).send(row);
  });

  app.patch<{ Params: { id: string } }>("/deals/:id", async (req, reply) => {
    const id = Number(req.params.id);
    const parsed = DealBody.safeParse(req.body);
    if (!Number.isFinite(id) || !parsed.success) {
      return reply.code(400).send({ error: "bad request" });
    }
    const [before] = await db
      .select()
      .from(buyoutDeals)
      .where(eq(buyoutDeals.id, id));
    if (!before) return reply.code(404).send({ error: "not found" });
    if (!["draft", "contract"].includes(before.status)) {
      // Условия подписанной сделки не редактируем: график уже построен.
      return reply.code(409).send({ error: "deal_started" });
    }
    if (
      parsed.data.scooterId != null &&
      parsed.data.scooterId !== before.scooterId
    ) {
      const busy = await activeRentalIds(parsed.data.scooterId);
      if (busy.length) return reply.code(409).send(activeRentalConflict(busy));
    }
    const values = await buildValues(parsed.data, before);
    if (!await checkTariff(app, req, reply, values, before)) return;
    const [row] = await db
      .update(buyoutDeals)
      .set({ ...values, status: "draft", contractAt: null, updatedAt: new Date() })
      .where(and(eq(buyoutDeals.id, id), inArray(buyoutDeals.status, ["draft", "contract"]),
        sql`date_trunc('milliseconds', ${buyoutDeals.updatedAt}) = ${before.updatedAt.toISOString()}::timestamptz`))
      .returning();
    if (!row) return reply.code(409).send({ error:"deal_changed", message:"Договор уже изменён. Обновите данные" });
    await logActivity(req, {
      entity: "buyout",
      entityId: id,
      action: "updated",
      summary: `${dealLabel(row!)}: ${row.customTariff ? "произвольный тариф" : "обычный тариф"} · ${fmtMoney(row.total)} ₽ · ${row.termMonths} мес · взнос ${fmtMoney(row.downPayment)} ₽ · платежей ${row.paymentsCount} · остаток ${fmtMoney(row.financed)} ₽`,
    });
    return row;
  });

  /** Договор сформирован. */
  app.post<{ Params: { id: string } }>(
    "/deals/:id/contract",
    async (req, reply) => {
      const id = Number(req.params.id);
    return db.transaction(async (tx) => {
      const [deal] = await tx
        .select()
        .from(buyoutDeals)
        .where(eq(buyoutDeals.id, id)).for("update");
      if (!deal) return reply.code(404).send({ error: "not found" });
      if (!deal.clientId || !deal.scooterId || deal.total <= 0) {
        return reply.code(409).send({ error: "deal_incomplete" });
      }
      if (!["draft", "contract"].includes(deal.status)) return reply.code(409).send({error:"deal_started"});
      const [vehicle] = await tx.select().from(scooters).where(eq(scooters.id, deal.scooterId)).for("update");
      const [reservation] = await tx.select({id:buyoutDeals.id}).from(buyoutDeals).where(and(
        eq(buyoutDeals.scooterId,deal.scooterId), inArray(buyoutDeals.status, ["active","contract"]),
        sql`${buyoutDeals.id} <> ${id}`));
      if (!vehicle || vehicle.archivedAt || vehicle.isPartner || vehicle.baseStatus !== "buyout" || reservation) {
        return reply.code(409).send({error:"unavailable",message:"Скутер уже занят или выбыл. Выберите другую технику"});
      }
      const [row] = await tx
        .update(buyoutDeals)
        .set({
          status: deal.status === "draft" ? "contract" : deal.status,
          contractAt: deal.contractAt ?? new Date(),
          updatedAt: new Date(),
        })
        .where(eq(buyoutDeals.id, id))
        .returning();
      await logActivity(req, {
        entity: "buyout",
        entityId: id,
        action: "contract_generated",
        summary: `Сформирован договор аренды с выкупом · ${dealLabel(row!)} · ${fmtMoney(row!.total)} ₽ за ${row!.termMonths} мес`,
      },tx);
      return row;
    });
    },
  );

  /**
   * Подписание: строим график, фиксируем первоначальный взнос платежом,
   * технику переводим в «Выкуп».
   */
  app.post<{ Params: { id: string } }>("/deals/:id/sign", async (req, reply) => {
    const id = Number(req.params.id);
    return db.transaction(async (tx) => {
    const [deal] = await tx
      .select()
      .from(buyoutDeals)
      .where(eq(buyoutDeals.id, id)).for("update");
    if (!deal) return reply.code(404).send({ error: "not found" });
    if (!["draft","contract"].includes(deal.status)) {
      return reply.code(409).send({ error: "already_active" });
    }
    if (!deal.clientId || !deal.scooterId || deal.total <= 0) {
      return reply.code(409).send({ error: "deal_incomplete" });
    }
    if (!deal.blacklistChecked) return reply.code(409).send({error:"verification_required",message:"Подтвердите проверку клиента"});
    if (!deal.airtagConfirmed) {
      return reply.code(409).send({ error: "airtag_required" });
    }
    // Аренду могли открыть уже после выбора техники в черновике —
    // проверяем ещё раз в момент, когда техника реально меняет статус.
    {
      const [vehicle] = await tx.select().from(scooters).where(eq(scooters.id, deal.scooterId)).for("update");
      const [reservation] = await tx.select({id:buyoutDeals.id}).from(buyoutDeals).where(and(
        eq(buyoutDeals.scooterId,deal.scooterId), inArray(buyoutDeals.status, ["active","contract"]),
        sql`${buyoutDeals.id} <> ${id}`));
      if (!vehicle || vehicle.archivedAt || vehicle.isPartner || vehicle.baseStatus !== "buyout" || reservation) {
        return reply.code(409).send({error:"unavailable",message:"Скутер уже занят или выбыл. Выберите другую технику"});
      }
      const busy = await activeRentalIds(deal.scooterId);
      if (busy.length) return reply.code(409).send(activeRentalConflict(busy));
    }
    const now = new Date();
    // 06.09 (п.15): свой график — строки как задал оператор; сумма строк
    // обязана сойтись с остатком по договору, иначе договор врёт.
    const custom = ((deal.customSchedule as CustomRow[] | null) ?? [])
      .slice()
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const useCustom = custom.length > 0;
    // Подписываем условия, которые видел клиент. Изменение справочника
    // наценок между печатью и выдачей не должно менять сумму.
    const terms = { ...deal, period: deal.period as BuyoutPeriod };
    if (!terms.financed || custom.some(r => r.paidAt && !validPaymentDate(r.paidAt))) {
      return reply.code(409).send({error: "invalid_schedule", message: "Проверьте остаток и даты платежей"});
    }
    if (useCustom && deal.startDate && custom[0]!.dueDate !== deal.startDate) {
      return reply.code(409).send({error:"schedule_mismatch",message:"Дата первого платежа отличается от графика. Проверьте условия перед подписанием."});
    }
    if (useCustom) {
      const sum = custom.reduce((s, r) => s + r.amount, 0);
      if (sum !== terms.financed) {
        return reply.code(409).send({
          error: "schedule_mismatch",
          message: `Сумма строк графика ${fmtMoney(sum)} ₽ не равна остатку по договору ${fmtMoney(terms.financed)} ₽.`,
        });
      }
    }
    const start =
      deal.startDate ??
      (useCustom
        ? custom[0]!.dueDate
        : moscowDay(new Date(now.getTime() + 86_400_000)));
    const rows: (ScheduleRowLike & { paidAt: string | null })[] = useCustom
      ? custom.map((r, i) => ({ seq: i + 1, dueDate: r.dueDate, amount: r.amount, paidAt: r.paidAt ?? null }))
      : buildSchedule(terms, start).map((r) => ({ ...r, paidAt: null }));

    await tx.delete(buyoutSchedule).where(eq(buyoutSchedule.dealId, id));
    if (rows.length) {
      await tx.insert(buyoutSchedule).values(
        rows.map((r) => ({
          dealId: id,
          seq: r.seq,
          dueDate: r.dueDate,
          amount: r.amount,
          paidAmount: r.paidAt ? r.amount : 0,
          paidAt: r.paidAt ? new Date(`${r.paidAt}T12:00:00+03:00`) : null,
        })),
      );
    }
    // Уже оплаченные строки — поступления на их даты (сделка задним числом).
    const prepaid = rows.filter((r) => r.paidAt);
    for (const r of prepaid) {
      await tx.insert(buyoutPayments).values({
        dealId: id,
        amount: r.amount,
        directReceipt: true,
        cashAmount: r.amount,
        transferAmount: 0,
        method: "cash",
        kind: "regular",
        paidAt: new Date(`${r.paidAt}T12:00:00+03:00`),
        userId: req.user?.userId ?? null,
        note: `Оплачено ранее (${r.paidAt}) — внесено при оформлении`,
      });
    }
    const down=z.object({wallet:walletSchema.optional(),method:z.enum(["cash","transfer","mixed"]).optional(),cashAmount:z.number().int().min(0).optional()}).parse(req.body??{});
    const depositSpent=await debit(tx,"buyout",deal.clientId,deal.downPayment,down.wallet);
    let downCash = 0;
    if (deal.downPayment > 0) {
      const due=deal.downPayment-depositSpent;
      const cash=down.method==="transfer"?0:down.method==="mixed"?down.cashAmount??0:due;
      if(down.method==="mixed"&&(cash<=0||cash>=due)) conflict("Проверьте разбивку взноса.");
      downCash = cash;
      // Сделка задним числом (06.09): взнос был в день первого платежа.
      const todayIso = moscowDay(now);
      await tx.insert(buyoutPayments).values({
        dealId: id,
        amount: deal.downPayment,
        directReceipt: true,
        cashAmount: cash,transferAmount:due-cash,depositSpent,method:due?(down.method??"cash"):"deposit",
        paidAt: start < todayIso ? new Date(`${start}T12:00:00+03:00`) : now,
        kind: "down_payment",
        userId: req.user?.userId ?? null,
        note: "Первоначальный взнос",
      });
    }
    const complete = prepaid.length === rows.length && rows.length > 0;
    const [row] = await tx
      .update(buyoutDeals)
      .set({
        status: complete ? "closed" : "active",
        closedAt: complete ? now : null,
        signedAt: now,
        startDate: start,
        paymentsCount: rows.length,
        updatedAt: now,
      })
      .where(eq(buyoutDeals.id, id))
      .returning();

    if (complete) {
      await tx.update(scooters).set({baseStatus:"sold"}).where(eq(scooters.id,deal.scooterId));
      await logActivity(req,{entity:"scooter",entityId:deal.scooterId,action:"status_changed",
        summary: `Скутер продан · ${dealLabel(deal)} · график полностью оплачен`,meta:{buyoutId:id}},tx);
    }
    await logActivity(req, {
      entity: "buyout",
      entityId: id,
      action: "signed",
      summary:
        `${complete ? "ВЫКУП ЗАКРЫТ" : "ВЫКУП НАЧАТ"}: ${dealLabel(row!)}${deal.customTariff ? " · произвольный тариф" : ""} · стоимость ${fmtMoney(row!.total)} ₽ ` +
        `(техника ${fmtMoney(row!.scooterPrice)} ₽ + наценка ${fmtMoney(row!.markup)} ₽) · ` +
        `взнос ${fmtMoney(row!.downPayment)} ₽${depositNote(depositSpent)} · ` +
        (useCustom
          ? `${rows.length} платежей по своему графику с ${start}${prepaid.length ? ` · ${prepaid.length} уже оплачено на ${fmtMoney(prepaid.reduce((s, r) => s + r.amount, 0))} ₽` : ""}`
          : `${rows.length} пл. · первый ${fmtMoney(rows[0]!.amount)} ₽ · последний ${fmtMoney(rows.at(-1)!.amount)} ₽ (${row!.period === "week" ? "еженедельно" : "ежемесячно"}) с ${start}`),
      meta: { depositSpent, downPayment: row!.downPayment, cash: downCash,
        transfer: deal.downPayment - depositSpent - downCash, clientId: deal.clientId, total: row!.total, payments: rows.length, custom: useCustom, prepaid: prepaid.length },
    },tx);
    return row;
    });
  });

  /* ==================== ПЛАТЕЖИ ==================== */

  app.get<{ Params: { id: string }; Querystring: { date?: string } }>(
    "/deals/:id/payoff", async (req, reply) => {
      const id = Number(req.params.id);
      const date = req.query.date ?? moscowDay();
      if (!Number.isSafeInteger(id) || !validPaymentDate(date)) {
        return reply.code(400).send({ error: "bad_date" });
      }
      const [deal] = await db.select().from(buyoutDeals).where(eq(buyoutDeals.id, id));
      if (!deal || deal.status !== "active") return reply.code(409).send({ error: "deal_not_active" });
      const rows = await db.select().from(buyoutSchedule).where(eq(buyoutSchedule.dealId, id));
      const [last] = await db.select({at: buyoutPayments.paidAt}).from(buyoutPayments)
        .where(eq(buyoutPayments.dealId, id)).orderBy(desc(buyoutPayments.paidAt)).limit(1);
      const earliest = [payoffStart(deal) ?? "", last ? moscowDay(last.at) : ""].sort()[1]!;
      return { ...payoffQuote(deal, rows, date), earliest, agreementKey:false, canReduce:req.user.role==="director" };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/deals/:id/payments",
    async (req, reply) => {
      const Body = z.object({
        amount: z.number().int().min(0).max(1_000_000_000),
        reduction: z.number().int().positive().optional(),
        agreement: z.object({ reason: z.string().trim().min(1).max(240) }).strict().optional(),
        /** Наличные, перевод или смешанно (правка 01.09). */
        method: z.enum(["cash", "transfer", "mixed"]).optional(),
        wallet:walletSchema.optional(),
        /** Доли смешанной оплаты — нужны для сведения с кассой. */
        cashAmount: z.number().int().min(0).optional(),
        transferAmount: z.number().int().min(0).optional(),
        note: z.string().max(500).optional().nullable(),
        /** Полное досрочное погашение — гасим весь остаток. */
        payoff: z.boolean().optional(),
        /** 06.09 (п.15): дата платежа задним числом (YYYY-MM-DD или ISO). */
        paidAt: z.string().min(10).max(30).optional(),
      });
      const parsed = Body.safeParse(req.body);
      const id = Number(req.params.id);
      if (!parsed.success || !Number.isFinite(id)) {
        return reply.code(400).send({ error: "bad request" });
      }
      const data = parsed.data;
      if((data.reduction||data.agreement)&&req.user.role!=="director")
        return reply.code(403).send({error:"only_director",message:"Снижать сумму выкупа может только директор."});
      if (data.agreement && (!data.reduction || !data.amount || !data.method)) {
        return reply.code(400).send({ error: "invalid_agreement" });
      }
      if (data.reduction && (!data.payoff || !data.paidAt || !validPaymentDate(data.paidAt))) {
        return reply.code(400).send({ error: "invalid_payoff" });
      }
      const r = await db.transaction(tx => recordBuyoutPayment(req, id, data, tx, async () =>
        req.user.role==="director"
      ));
      if (reply.sent) return reply;
      if (r.status !== 200) return reply.code(r.status).send(r.body);
      return r.body;
    },
  );

  // ---------- POST /deals/:id/to-debtors (партия 23.10) ----------
  // «Передать в «Должники»»: дело по выкупу. Долг — просроченные платежи
  // графика (у сорванной сделки — весь остаток). Комментарий обязателен.
  app.post<{ Params: { id: string } }>("/deals/:id/to-debtors", async (req, reply) => {
    const Body = z.object({ comment: z.string().min(3).max(2000) });
    const parsed = Body.safeParse(req.body);
    const id = Number(req.params.id);
    if (!parsed.success || !Number.isFinite(id))
      return reply.code(400).send({
        error: "comment_required",
        message: "Добавьте комментарий: что случилось и о чём договорились",
      });
    return db.transaction(async tx=>{
    const [deal] = await tx.select().from(buyoutDeals).where(eq(buyoutDeals.id, id)).for("update");
    if (!deal) return reply.code(404).send({ error: "not found" });
    const [open] = await tx
      .select()
      .from(debtors)
      .where(
        and(eq(debtors.buyoutDealId, id), sql`${debtors.stage}::text NOT LIKE 'closed_%'`),
      );
    if (open) return { debtor: open, existed: true };
    const rows = await tx
      .select()
      .from(buyoutSchedule)
      .where(eq(buyoutSchedule.dealId, id))
      .orderBy(asc(buyoutSchedule.seq));
    const pr = computeProgress(deal, rows);
    const debt =
      deal.status === "defaulted" ? pr.left : deal.status === "active" ? pr.overdueAmount : 0;
    if (debt <= 0)
      return reply.code(409).send({
        error: "no_debt",
        message: "По графику выкупа сейчас нет просрочки — передавать нечего",
      });
    const [mx] = await tx
      .select({
        n: sql<number>`COALESCE(MAX(CAST(SUBSTRING(case_number FROM 3) AS INTEGER)), 0)`,
      })
      .from(debtors);
    const caseNumber = `D-${String(Number(mx?.n ?? 0) + 1).padStart(3, "0")}`;
    const userId = req.user?.userId ?? null;
    const [row] = await tx
      .insert(debtors)
      .values({
        caseNumber,
        clientId: deal.clientId,
        type: "buyout_overdue",
        stage: "created",
        totalAmount: debt,
        buyoutDealId: id,
        comment: parsed.data.comment,
        createdByUserId: userId,
      })
      .returning();
    if (!row) return reply.code(500).send({ error: "insert failed" });
    await tx.insert(debtorStageEvents).values({
      debtorId: row.id,
      fromStage: null,
      toStage: "created",
      reason: `передано из выкупа #${String(id).padStart(4, "0")}`,
      userId,
    });
    const what =
      deal.status === "defaulted"
        ? `сделка сорвана, весь остаток ${fmtMoney(debt)} ₽`
        : `просрочено ${pr.overdueCount} плат. на ${fmtMoney(debt)} ₽ (${pr.overdueDays} дн)`;
    await logActivity(req, {
      entity: "buyout",
      entityId: id,
      action: "to_debtors",
      summary: `Выкуп ${dealLabel(deal)} передан в «Должники» — дело ${caseNumber}: ${what}`,
      meta: { debtorId: row.id, debt },
    },tx);
    await logActivity(req, {
      entity: "debtor",
      entityId: row.id,
      action: "created",
      summary: `Заведено дело ${caseNumber} · Долг по аренде с выкупом · ${fmtMoney(debt)} ₽ — из выкупа #${String(id).padStart(4, "0")}`,
    },tx);
    return { debtor: row, existed: false };
    });
  });

  app.post<{ Params: { id: string }; Body: { reason?: string; status?: string } }>(
    "/deals/:id/cancel",
    async (req, reply) => {
      const id = Number(req.params.id);
      const [deal] = await db
        .select()
        .from(buyoutDeals)
        .where(eq(buyoutDeals.id, id));
      if (!deal) return reply.code(404).send({ error: "not found" });
      if(deal.status==="active"&&req.user.role!=="director")return reply.code(403).send({error:"only_director"});
      if(deal.status==="active"&&(typeof req.body?.reason!=="string"||!req.body.reason.trim()))return reply.code(400).send({message:"Укажите причину завершения договора."});
      if (!["draft","contract","active"].includes(deal.status)) return reply.code(409).send({error:"already_finished"});
      const reason = (req.body?.reason ?? "").slice(0, 500) || null;
      const status = req.body?.status === "defaulted" ? "defaulted" : "cancelled";
      const [row] = await db
        .update(buyoutDeals)
        .set({ status, cancelReason: reason, updatedAt: new Date() })
        .where(and(eq(buyoutDeals.id, id), eq(buyoutDeals.status,deal.status)))
        .returning();
      if (!row) return reply.code(409).send({error:"deal_changed"});
      // Техника возвращается в парк — она физически у нас.
      if (deal.scooterId && deal.status === "active") {
        await db
          .update(scooters)
          .set({ baseStatus: "ready" })
          .where(eq(scooters.id, deal.scooterId));
      }
      await logActivity(req, {
        entity: "buyout",
        entityId: id,
        action: status === "defaulted" ? "defaulted" : "cancelled",
        summary:
          (status === "defaulted"
            ? `ВЫКУП СОРВАН: ${dealLabel(row!)}`
            : `Отменён ${dealLabel(row!)}`) + (reason ? ` · причина: ${reason}` : ""),
      });
      return row;
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/deals/:id",
    { preHandler: directorOnly },
    async (req, reply) => {
      const id = Number(req.params.id);
      const [deal] = await db
        .select()
        .from(buyoutDeals)
        .where(eq(buyoutDeals.id, id));
      if (!deal) return reply.code(404).send({ error: "not found" });
      await db.transaction(async tx=>{
        await tx.select({id:buyoutDeals.id}).from(buyoutDeals).where(eq(buyoutDeals.id,id)).for("update");
        const [revision]=await tx.select({id:buyoutRevisions.id}).from(buyoutRevisions).where(eq(buyoutRevisions.dealId,id)).limit(1);
        if(revision)conflict("Выкуп с историей изменений нельзя удалить.");
        const [spent]=await tx.select({id:buyoutPayments.id}).from(buyoutPayments)
          .where(sql`${buyoutPayments.dealId}=${id} AND ${buyoutPayments.depositSpent}>0`).limit(1);
        if(spent)conflict("Выкуп с оплатой из депозита нельзя удалить вместе с историей расчётов.");
        await tx.delete(buyoutDeals).where(eq(buyoutDeals.id, id));
      });
      await logActivity(req, {
        entity: "buyout",
        entityId: id,
        action: "deleted",
        summary: `Удалён ${dealLabel(deal)} · статус «${deal.status}» · сумма ${fmtMoney(deal.total)} ₽ · восстановить нельзя`,
        meta: { snapshot: deal },
      });
      return { ok: true };
    },
  );

  /** История платежей и дисциплина по сделке. */
  app.get<{ Params: { id: string } }>("/deals/:id/payments", async (req, reply) => {
    const id = Number(req.params.id);
    const [deal] = await db
      .select()
      .from(buyoutDeals)
      .where(eq(buyoutDeals.id, id));
    if (!deal) return reply.code(404).send({ error: "not found" });
    const payments = await db
      .select()
      .from(buyoutPayments)
      .where(eq(buyoutPayments.dealId, id))
      .orderBy(desc(buyoutPayments.paidAt));
    const rows = await db
      .select()
      .from(buyoutSchedule)
      .where(eq(buyoutSchedule.dealId, id))
      .orderBy(asc(buyoutSchedule.seq));
    return {
      payments,
      schedule: rows,
      progress: computeProgress(deal, rows),
      discipline: computeDiscipline(
        rows.map((r) => ({
          dueDate: r.dueDate,
          amount: r.amount,
          paidAmount: r.paidAmount,
          paidAt: r.paidAt,
        })),
      ),
    };
  });

  /* ==================== ДОГОВОР ==================== */

  app.get<{ Params: { id: string }; Querystring: { format?: string } }>(
    "/deals/:id/document",
    async (req, reply) => {
      const id = Number(req.params.id);
      const { loadBuyoutBundle, renderBuyoutHtml, renderBuyoutHtmlForWord } =
        await import("../documents/buyout-document.js");
      const bundle = await loadBuyoutBundle(id);
      if (!bundle) return reply.code(404).send({ error: "not found" });
      if (req.query.format === "docx") {
        const wordHtml = await renderBuyoutHtmlForWord(bundle);
        const filename = `Договор аренды с выкупом ${String(id).padStart(4, "0")}.doc`;
        await logActivity(req, {
          entity: "buyout",
          entityId: id,
          action: "document_downloaded",
          summary: `Скачан договор аренды с выкупом (Word) по сделке #${id}`,
        });
        return reply
          .header("Content-Type", "application/msword; charset=utf-8")
          .header(
            "Content-Disposition",
            `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
          )
          .send(wordHtml);
      }
      const html = await renderBuyoutHtml(bundle);
      return reply
        .header("Content-Type", "text/html; charset=utf-8")
        .header("Cache-Control", "no-store")
        .removeHeader("X-Frame-Options")
        .header(
          "Content-Security-Policy",
          "frame-ancestors 'self' https://crm.hulkbike.ru https://crm-preview.104-128-128-96.sslip.io https://crm.104-128-128-96.sslip.io",
        )
        .send(html);
    },
  );
}

/** Собирает поля сделки: снимок техники + пересчёт условий. */
async function buildValues(
  input: z.infer<typeof DealBody>,
  before: typeof buyoutDeals.$inferSelect | null,
) {
  const values: Record<string, unknown> = {};
  if (input.clientId !== undefined) {
    values.clientId = input.clientId;
    if (before?.clientId !== input.clientId) values.blacklistChecked = false;
  }
  if (input.scooterId !== undefined && before?.scooterId !== input.scooterId) values.airtagConfirmed = false;
  if (input.managerId !== undefined) values.managerId = input.managerId;
  if (input.comment !== undefined) values.comment = input.comment;
  if (input.startDate !== undefined) values.startDate = input.startDate;
  if (input.customSchedule !== undefined) {
    values.customSchedule =
      input.customSchedule && input.customSchedule.length > 0
        ? [...input.customSchedule].sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        : null;
  }
  if (input.blacklistChecked !== undefined) {
    values.blacklistChecked = input.blacklistChecked;
  }
  if (input.airtagConfirmed !== undefined) {
    values.airtagConfirmed = input.airtagConfirmed;
  }

  let scooterPrice = input.scooterPrice ?? before?.scooterPrice ?? 0;
  if (input.scooterId !== undefined) {
    values.scooterId = input.scooterId;
    if (input.scooterId) {
      const [sc] = await db
        .select()
        .from(scooters)
        .where(eq(scooters.id, input.scooterId));
      if (sc) {
        const [model] = sc.modelId
          ? await db
              .select()
              .from(scooterModels)
              .where(eq(scooterModels.id, sc.modelId))
          : [];
        values.scooterName = scooterLabel(sc.name, sc.rentalSlot);
        values.modelName = model?.name ?? null;
        values.vin = sc.vin;
        values.engineNo = sc.engineNo;
        values.frameNumber = sc.frameNumber;
        values.mileage = sc.mileage;
        // Базовая цена — из карточки: цена продажи, иначе рыночная.
        if (input.scooterPrice === undefined && before?.scooterId !== input.scooterId) {
          scooterPrice = sc.salePrice ?? sc.marketValue ?? sc.purchasePrice ?? 0;
        }
      }
    }
  }

  const customTariff = input.customTariff ?? before?.customTariff ?? false;
  values.customTariff = customTariff;
  const terms = computeTerms({
    scooterPrice,
    termMonths: input.termMonths ?? before?.termMonths ?? 1,
    downPayment: input.downPayment ?? before?.downPayment ?? 0,
    period: (input.period ?? before?.period ?? "month") as BuyoutPeriod,
    markups: customTariff ? {} : before && input.termMonths === undefined && input.scooterPrice === undefined && !before.customTariff ? { [before.termMonths]: before.markup } : await loadMarkups(),
  });
  values.scooterPrice = terms.scooterPrice;
  values.termMonths = terms.termMonths;
  values.markup = terms.markup;
  values.total = terms.total;
  values.downPayment = terms.downPayment;
  values.financed = terms.financed;
  values.period = terms.period;
  const schedule = (input.customSchedule === undefined ? before?.customSchedule : values.customSchedule) as CustomRow[] | null;
  values.customSchedule = schedule ?? null;
  values.startDate = schedule?.[0]?.dueDate ?? (input.startDate === undefined ? before?.startDate : input.startDate)
    ?? (customTariff ? moscowDay(new Date(Date.now()+86400000)) : null);
  values.paymentAmount = schedule?.[0]?.amount ?? terms.paymentAmount;
  values.paymentsCount = schedule?.length || terms.paymentsCount;
  return values;
}

function validPaymentDate(day: string) {
  const d = new Date(day + "T00:00:00Z");
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(d.getTime())
    && d.toISOString().slice(0, 10) === day && day <= moscowDay();
}

export type BuyoutPayInput = {
  source?: "debtors";
  wallet?:Wallet;
  appliedDeposit?:number;
  agreement?: { reason: string };
  reduction?: number;
  amount: number;
  method?: "cash" | "transfer" | "mixed";
  cashAmount?: number;
  transferAmount?: number;
  note?: string | null;
  payoff?: boolean;
  paidAt?: string;
};

/**
 * Платёж по выкупу — гасит ближайшие строки графика. Общий для карточки
 * сделки и для «Должников» (партия 23.10: дело «выкуп» принимает деньги
 * тем же путём, чтобы график и дело сходились).
 */
export async function recordBuyoutPayment(
  req: FastifyRequest,
  id: number,
  data: BuyoutPayInput,
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  approve?: (deal: typeof buyoutDeals.$inferSelect, quote: Settlement) => Promise<boolean>,
): Promise<{ status: number; body: unknown }> {
  const [deal] = await tx
    .select()
    .from(buyoutDeals)
    .where(eq(buyoutDeals.id, id)).for("update");
  if (!deal) return { status: 404, body: { error: "not found" } };
  if (deal.status !== "active") {
    return { status: 409, body: { error: "deal_not_active" } };
  }

  const rows = await tx
    .select()
    .from(buyoutSchedule)
    .where(eq(buyoutSchedule.dealId, id))
    .orderBy(asc(buyoutSchedule.seq));
  const progress = computeProgress(deal, rows);
  const invalid = (message: string) => ({ status: 409, body: { error: "invalid_payment", message } });
  const calendarDay = data.paidAt?.length === 10;
  if (calendarDay && !validPaymentDate(data.paidAt!)) return invalid("Проверьте дату платежа");
  const now = data.paidAt
    ? calendarDay && data.paidAt === moscowDay() ? new Date()
      : new Date(calendarDay ? data.paidAt + "T12:00:00+03:00" : data.paidAt)
    : new Date();
  if (!Number.isFinite(now.getTime()) || moscowDay(now) > moscowDay()) return invalid("Проверьте дату платежа");

  const date = moscowDay(now);
  const amount = data.amount;
  const reduction = data.reduction ?? 0;
  if (!progress.left || amount < 0 || (!amount && !reduction) || amount > progress.left ||
      (data.payoff && amount + reduction !== progress.left)) {
    return invalid("Остаток изменился. Откройте платёж заново");
  }
  const depositSpent=data.source==="debtors"?data.appliedDeposit??0:walletPart(amount,data.wallet,deal.clientId);
  const due=amount-depositSpent;
  if (data.method === "mixed" && (data.cashAmount == null || data.transferAmount == null ||
      data.cashAmount + data.transferAmount !== due || data.cashAmount <= 0 || data.transferAmount <= 0)) {
    return invalid("Проверьте разбивку наличных и перевода");
  }
  if (data.payoff || amount === progress.left) {
    const [last] = await tx.select({at: buyoutPayments.paidAt}).from(buyoutPayments)
      .where(eq(buyoutPayments.dealId, id)).orderBy(desc(buyoutPayments.paidAt)).limit(1);
    if ((last && date < moscowDay(last.at)) || (date < (payoffStart(deal) ?? ""))) {
      return invalid("Закрытие не может быть раньше начала сделки или последнего платежа");
    }
  }

  let settlement: Settlement | null = null;
  if (data.agreement && !reduction) return invalid("Проверьте согласованную сумму");
  if (reduction) {
    const quote = payoffQuote(deal, rows, date);
    if (!data.payoff || !approve || quote.left + progress.paid + deal.downPayment !== deal.total) {
      return invalid("Условия изменились. Проверьте сумму закрытия");
    }
    if (data.agreement) {
      settlement = agreedSettlement(quote, rows, amount, reduction, data.agreement.reason);
      if (!settlement) return invalid("Проверьте согласованную сумму и причину скидки");
    } else {
      if (reduction !== quote.reduction || amount !== quote.payable) {
        return invalid("Условия изменились. Проверьте сумму перерасчёта");
      }
      settlement = { ...quote, changes: settlementChanges(rows, reduction) };
    }
    if (!await approve(deal, settlement)) return {status: 428, body: {error: "director_key_required"}};
    for (const change of settlement.changes) {
      const row = rows.find(r => r.id === change.id)!;
      row.amount = change.amount;
      await tx.update(buyoutSchedule).set({ amount: row.amount })
        .where(eq(buyoutSchedule.id, row.id));
    }
  }
  const { updates, rest } = applyPayment(rows, amount);
  if (rest !== 0) throw new Error("Сумма превышает остаток по графику");
  for (const u of updates) {
    await tx
      .update(buyoutSchedule)
      .set({ paidAmount: u.paidAmount, paidAt: u.closed ? now : null })
      .where(eq(buyoutSchedule.id, u.id));
  }

  const kind = data.payoff
    ? "early_full"
    : updates.length > 1
      ? "early_partial"
      : "regular";
  // Доли считаем здесь: при «наличными» всё в кассу, при «переводом» —
  // всё на счёт, при смешанной берём указанное и добираем остаток.
  if(data.wallet)await debit(tx,"buyout",deal.clientId,amount,data.wallet);
  const method = !due&&depositSpent?"deposit":data.method ?? "cash";
  const cashPart = method==="cash"?due:method==="mixed"?data.cashAmount!:0;
  const transferPart = due - cashPart;
  if (amount > 0) await tx.insert(buyoutPayments).values({
    dealId: id,
    amount,
    depositSpent, directReceipt: data.source !== "debtors",
    method,
    cashAmount: cashPart,
    transferAmount: transferPart,
    kind,
    paidAt: now,
    userId: req.user?.userId ?? null,
    note: settlement?.agreement?.reason ?? data.note ?? null,
  });

  const after = await tx
    .select()
    .from(buyoutSchedule)
    .where(eq(buyoutSchedule.dealId, id))
    .orderBy(asc(buyoutSchedule.seq));
  const p2 = computeProgress({ ...deal, earlySettlement: settlement }, after);
  if (data.payoff && p2.left !== 0) throw new Error("Остаток не закрыт");
  // Встречный путь через «Должников» закрывает дело сам. Прямой приём
  // денег должен убрать дело сразу, даже если у договора есть будущие взносы.
  if (data.source !== "debtors" && !p2.overdueAmount) {
    const linked = await tx.select({id:debtors.id,stage:debtors.stage})
      .from(debtors).where(and(eq(debtors.buyoutDealId,id),
        sql`${debtors.stage}::text NOT LIKE 'closed_%'`))
      .orderBy(debtors.id).for("update");
    for (const item of linked) {
      await tx.update(debtors).set({
        stage:"closed_paid",clientStatus:"closed",stageEnteredAt:sql`now()`,
        closedAt:sql`now()`,updatedAt:sql`now()`,closedReason:"Просрочка по выкупу погашена",
      }).where(eq(debtors.id,item.id));
      await tx.insert(debtorStageEvents).values({
        debtorId:item.id,fromStage:item.stage,toStage:"closed_paid",userId:req.user?.userId ?? null,
        reason:`Нет просрочки по договору №${id}. Будущие платежи — ${fmtMoney(p2.left)} ₽`,
      });
      await logActivity(req,{entity:"debtor",entityId:item.id,action:"closed",
        summary:`Погашена просрочка по аренде с выкупом №${id} · дело закрыто · остаток графика ${fmtMoney(p2.left)} ₽`,
        meta:{buyoutId:id,remaining:p2.left}},tx);
    }
  }
  let closed = false;
  if (p2.left <= 0) {
    closed = true;
    await tx
      .update(buyoutDeals)
      .set({ status: "closed", earlySettlement: settlement, closedAt: now, updatedAt: new Date() })
      .where(eq(buyoutDeals.id, id));
    // Техника окончательно уходит клиенту.
    if (deal.scooterId) {
      const [sc] = await tx
        .select()
        .from(scooters)
        .where(eq(scooters.id, deal.scooterId));
      if (sc) {
        await tx
          .update(scooters)
          .set({ baseStatus: "sold" })
          .where(eq(scooters.id, deal.scooterId));
        await logActivity(req, {
          entity: "scooter",
          entityId: deal.scooterId,
          action: "status_changed",
          summary: `Статус ${scooterLabel(sc.name, sc.rentalSlot)}: «Аренда с выкупом» → «Продан» · аренда с выкупом #${String(id).padStart(4, "0")} закрыт, техника перешла клиенту`,
          meta: { statusFrom: sc.baseStatus, statusTo: "sold", buyoutId: id },
        }, tx);
      }
    }
  }

  await logActivity(req, {
    entity: "buyout",
    entityId: id,
    action: closed ? "closed" : "payment",
    summary: (settlement?.agreement
      ? `Выкуп №${String(id).padStart(4, "0")} закрыт по договорённости · ${settlement.date} · по договору ${fmtMoney(deal.total)} ₽ · внесено ранее ${fmtMoney(settlement.paid)} ₽ · скидка ${fmtMoney(reduction)} ₽ · принято ${fmtMoney(amount)} ₽ (наличными ${fmtMoney(cashPart)} ₽, переводом ${fmtMoney(transferPart)} ₽) · итог ${fmtMoney(settlement.finalTotal)} ₽ · остаток 0 ₽ · ${settlement.agreement.approval ? "согласование — " + settlement.agreement.approval.name : "согласование отключено в настройках"} · причина — ${settlement.agreement.reason}`
      : settlement
      ? `Досрочный выкуп №${id} · ${settlement.date} · ${settlement.elapsed} из ${settlement.span} дн. · по договору ${fmtMoney(deal.total)} ₽ · снижение на ${fmtMoney(reduction)} ₽ · итог ${fmtMoney(settlement.finalTotal)} ₽ · ранее внесено ${fmtMoney(settlement.paid)} ₽ · принято ${fmtMoney(amount)} ₽ (наличными ${fmtMoney(cashPart)} ₽, переводом ${fmtMoney(transferPart)} ₽) · остаток 0 ₽`
      : closed
      ? `ВЫКУП ЗАКРЫТ: ${dealLabel(deal)} · последний платёж ${fmtMoney(amount)} ₽ · выплачено полностью ${fmtMoney(deal.total)} ₽`
      : `Платёж по аренде с выкупом ${fmtMoney(amount)} ₽ · ${dealLabel(deal)} · ` +
        (method==="deposit"?"":method === "mixed"
          ? `наличными ${fmtMoney(cashPart)} ₽ + переводом ${fmtMoney(transferPart)} ₽ · `
          : method === "transfer"
            ? "переводом · "
            : "наличными · ") +
        `закрыто ${p2.paidCount} из ${after.length} · остаток ${fmtMoney(p2.left)} ₽` +
        (kind === "early_partial" ? " · досрочно" : ""))+depositNote(depositSpent),
    meta: { clientId:deal.clientId, amount, kind, method, source:data.source, depositSpent, cashPart, transferPart, left: p2.left, settlement,
      ...(settlement?.agreement?.approval && { directorApproved: true }) },
  }, tx);
  return { status: 200, body: { ok: true, closed, progress: p2 } };
}
