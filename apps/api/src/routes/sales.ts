import { debit, walletSchema, restore, depositNote, type Wallet } from "../services/clientWallet.js";
import { removedInvestments } from "../services/urgentInvestment.js";
import { contractChanged, salePaymentError } from "../services/retailSale.js";
import { program, rewards, saleMonth } from "../services/saleMotivation.js";
import { hidden, salesAccess, visibilityKey, visibility } from "../services/salesVisibility.js";
import { appSettings } from "../db/schema.js";
import { isDirectorSession, requireDirectorApproval } from "./approvals.js";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { activeRentalIds, activeRentalConflict } from "../services/rentalGuard.js";
import {
  clients,
  financePayroll,
  rentals,
  saleDealDocuments,
  saleDeals,
  saleManagers,
  salePlans,
  scooterModels,
  scooters,
  users,
} from "../db/schema.js";
import { logActivity, type DiffPayload } from "../services/activityLog.js";
import { requireRole } from "../auth/plugin.js";
import { scooterLabel } from "./scooters.js";
import { makeFileKey, removeObject } from "../storage/index.js";
import { putObjectWithImageVariants } from "../storage/image.js";

/**
 * Блок «Продажи» (задание заказчика 31.08).
 *
 * Что здесь живёт:
 *   • менеджеры продаж — имя, аватар (цвет плитки), процент, история сделок;
 *   • сделки — пошагово: клиент → техника → цена → менеджер → договор →
 *     подпись со сканом. Числа снимаются в сделку на момент продажи, чтобы
 *     правка карточки техники не переписала отчёт задним числом;
 *   • план продаж на месяц (единицы / выручка / прибыль / маржа).
 *
 * Показатели, рейтинги и динамику считает фронт по списку сделок: продаж
 * десятки в год, а отдельные агрегирующие ручки только усложнили бы фильтры
 * (период, менеджер, разрез день/неделя/месяц/год) — на клиенте они
 * мгновенные и не требуют запроса на каждое переключение.
 */

const MAX_FILE_SIZE = 15 * 1024 * 1024;
const directorOnly = requireRole("director");

const ManagerBody = z
  .object({
    name: z.string().min(1).max(200),
    phone: z.string().max(30).optional().nullable(),
    avatarColor: z
      .enum(["blue", "purple", "green", "orange", "pink"])
      .optional(),
    commissionPct: z.number().int().min(0).max(100).optional(),
    userId: z.number().int().positive().optional().nullable(),
    active: z.boolean().optional(),
    note: z.string().max(500).optional().nullable(),
  })
  .strict();

const DealBody = z
  .object({
    vin: z.string().trim().min(1).max(80).optional(),
    urgent: z.boolean().optional(),
    urgentCost: z.number().int().min(0).max(100_000_000).optional(),
    investments: z.array(z.object({
      name: z.string().trim().min(1).max(100),
      amount: z.number().int().positive().max(10_000_000)
    }).strict()).max(50).optional(),
    modelName: z.string().trim().min(1).max(120).optional(),
    manualBuyer: z.boolean().optional(),
    clientId: z.number().int().positive().optional().nullable(),
    scooterId: z.number().int().positive().optional().nullable(),
    managerId: z.number().int().positive().optional().nullable(),
    price: z.number().int().min(0).max(100_000_000).optional(),
    comment: z.string().max(1000).optional().nullable(),
  })
  .strict();

const PlanBody = z
  .object({
    /** YYYY-MM (месяц) или YYYY-MM-DD — начало периода. */
    period: z.string().min(7).max(10),
    /** YYYY-MM-DD — конец периода включительно (06.09, п.6). Без него — месяц. */
    periodTo: z.string().length(10).optional().nullable(),
    units: z.number().int().min(0).optional(),
    revenue: z.number().int().min(0).optional(),
    profit: z.number().int().min(0).optional(),
    marginPct: z.number().int().min(0).max(100).optional(),
  })
  .strict();

/** «2026-08» / «2026-08-14» → «2026-08-01». */
function monthStart(v: string): string {
  return `${v.slice(0, 7)}-01`;
}

/** Последний день месяца для «YYYY-MM…». */
function monthEnd(v: string): string {
  const y = Number(v.slice(0, 4));
  const m = Number(v.slice(5, 7));
  const d = new Date(y, m, 0);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function fmtMoney(n: number): string {
  return n.toLocaleString("ru-RU");
}

/** Название сделки для журнала: «сделка #12 · Yamaha Jog · VIN …». */
function dealLabel(d: {
  id: number;
  scooterName: string | null;
  vin: string | null;
  urgent?: boolean;
}) {
  const parts = [d.urgent ? `сделка #${d.id} · Срочный выкуп` : `сделка #${d.id}`];
  if (d.scooterName) parts.push(d.scooterName);
  if (d.vin) parts.push(`VIN ${d.vin}`);
  return parts.join(" · ");
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Deal = typeof saleDeals.$inferSelect;

// Единый порядок изменений продаж и ставок. Снимок сохраняет правила закрытого месяца.
async function updateSales<T>(fn: (tx: Tx) => Promise<T>) {
  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(361542, 1)`);
    return fn(tx);
  });
}
async function recalc(tx: Tx, manager: number|null, date: Date|null) {
  if (!manager || !date) return;
  const month = saleMonth(date);
  const rows = await tx.select().from(saleDeals).where(sql`
    ${saleDeals.status}='signed' AND ${saleDeals.managerId}=${manager} AND
    to_char(${saleDeals.soldAt} at time zone 'Europe/Moscow','YYYY-MM')=${month}`)
    .orderBy(saleDeals.soldAt, saleDeals.id);
  if (!rows.length) return;
  const [m] = await tx.select().from(saleManagers).where(eq(saleManagers.id,manager));
  const config = month === saleMonth(new Date()) ? m?.motivation : rows.find(d=>d.motivationSnapshot)?.motivationSnapshot;
  if (!config) return;
  const commissions = rewards(config, rows);
  for (const [i, d] of rows.entries()) {
    const next = commissions[i]!;
    if (d.managerCommission === next.managerCommission && d.managerCommissionPct === next.managerCommissionPct &&
        JSON.stringify(config) === JSON.stringify(d.motivationSnapshot)) continue;
    await tx.update(saleDeals).set({...next,motivationSnapshot:config}).where(eq(saleDeals.id,d.id));
  }
}

async function changeDeal(before: Deal, patch: Partial<Deal>, wallet?:Wallet) {
  return updateSales(async tx => {
    // Два менеджера могут оформить договоры на одну единицу. Списание
    // техники и подпись должны пройти или откатиться вместе.
    if (!before.urgent && before.scooterId && before.status !== "signed" &&
        (patch.status === "signed" || patch.status === "contract")) {
      const id = before.scooterId;
      const [vehicle] = await tx.select().from(scooters).where(eq(scooters.id, id)).for("update");
      const [busy] = await tx.select({id: rentals.id}).from(rentals)
        .where(and(eq(rentals.scooterId,id),eq(rentals.status,"active"))).limit(1);
      const [sold] = await tx.select({id: saleDeals.id}).from(saleDeals)
        .where(and(eq(saleDeals.scooterId,id),eq(saleDeals.status,"signed"))).limit(1);
      if (!vehicle || vehicle.archivedAt || vehicle.baseStatus !== "for_sale" || busy || sold)
        throw Object.assign(new Error("Техника уже недоступна для продажи. Выберите другую."), {statusCode:409});
      if (patch.status === "signed") await tx.update(scooters).set({baseStatus:"sold"}).where(eq(scooters.id,id));
    }
    if (before.scooterId && before.status === "signed" && patch.status === "cancelled") {
      await tx.update(scooters).set({baseStatus:"for_sale"})
        .where(and(eq(scooters.id,before.scooterId),eq(scooters.baseStatus,"sold")));
    }
    const [changed] = await tx.update(saleDeals).set(patch)
      .where(sql`${saleDeals.id}=${before.id} AND ${saleDeals.status}=${before.status} AND
        date_trunc('milliseconds', ${saleDeals.updatedAt})=${before.updatedAt.toISOString()}::timestamptz`).returning();
    if (!changed) throw Object.assign(new Error("Сделка изменилась. Откройте её заново."),{statusCode:409});
    if(before.status!=="signed" && changed.status==="signed" && changed.depositSpent){
      if(changed.manualBuyer || wallet?.amount!==changed.depositSpent)throw Object.assign(new Error("Выберите покупателя из базы"),{statusCode:409});
      await debit(tx,before.urgent?"urgent":"sale",changed.clientId,changed.price,wallet);
    }
    if(before.status==="signed" && changed.status==="cancelled")await restore(tx,before.clientId,before.depositSpent);
    if (before.urgent && before.status === "contract" && changed.status === "draft") {
      const [copy] = await tx.select({id:saleDealDocuments.id}).from(saleDealDocuments)
        .where(eq(saleDealDocuments.dealId,before.id)).limit(1);
      if (copy) throw Object.assign(new Error("Сначала проверьте и уберите копию договора."),{statusCode:409});
    }
    if (before.status === "signed" && (changed.status !== "signed" || changed.managerId !== before.managerId))
      await recalc(tx,before.managerId,before.soldAt);
    if (changed.status === "signed") await recalc(tx,changed.managerId,changed.soldAt);
    const [result] = await tx.select().from(saleDeals).where(eq(saleDeals.id, before.id));
    return result!;
  });
}

export async function salesRoutes(app: FastifyInstance) {
  app.get("/visibility", async req => {
    if (req.user.role !== "admin" && !await isDirectorSession(req)) return hidden;
    return salesAccess();
  });
  app.put("/visibility", async (req,reply) => {
    if (!await isDirectorSession(req)) return reply.code(403).send({error:"only_director"});
    const input=visibility.safeParse(req.body);
    if (!input.success) return reply.code(400).send({error:"invalid_settings"});
    const values={value:JSON.stringify(input.data),updatedAt:new Date(),updatedByUserId:req.user.userId};
    await db.insert(appSettings).values({key:visibilityKey,...values})
      .onConflictDoUpdate({target:appSettings.key,set:values});
    const v=input.data;
    const shown=[v.showCost && "закуп",v.showProfit && "прибыль и маржа",v.showCommission && "вознаграждение"].filter(Boolean);
    await logActivity(req,{entity:"user", entityId:req.user.userId,action:"settings_changed",
      summary:"Продажи · администратору открыто постоянно — "+(shown.join(", ")||"ничего")});
    return v;
  });
  app.get("/stock-metrics", async req => {
    const v=req.user.role === "admin" ? await salesAccess() : hidden;
    if (!v.showCost && !v.showProfit) return {items:[]};
    const rows=await db.select({id:scooters.id, purchasePrice:scooters.purchasePrice,salePrice:scooters.salePrice})
      .from(scooters).where(eq(scooters.baseStatus,"for_sale"));
    return {items:rows.map(d=>({id:d.id,purchasePrice:d.purchasePrice,
      profit:d.purchasePrice!=null && d.salePrice!=null ? d.salePrice-d.purchasePrice : null}))};
  });
  app.put<{Params:{id:string}}>("/managers/:id/motivation", async (req,reply)=>{
    if (!await isDirectorSession(req)) return reply.code(403).send({error:"only_director"});
    const id=Number(req.params.id);
    const input=program.safeParse(req.body);
    if (!Number.isSafeInteger(id) || !input.success) return reply.code(400).send({error:"invalid_program"});
    const config=input.data;
    const result=await updateSales(async tx=>{
      const [m]=await tx.update(saleManagers).set({motivation:config,commissionPct:config.tiers[0]!.pct})
        .where(eq(saleManagers.id,id)).returning();
      if (m) await recalc(tx,id,new Date());
      return m;
    });
    if (!result) return reply.code(404).send({error:"not_found"});
    await logActivity(req,{entity:"sale_manager", entityId:id,action:"updated",
      summary:"Мотивация · "+result.name+" · процент от "+(config.base==="profit"?"прибыли":"выручки")+
      (config.mode==="month"?" за весь месяц":" начиная с пороговой продажи")+" · "+config.tiers.map(t=>"с "+t.from+"-й — "+t.pct+"%").join(", ")});
    return result;
  });
  /* ==================== МЕНЕДЖЕРЫ ==================== */

  app.get("/managers", async req => {
    const rows = await db
      .select()
      .from(saleManagers)
      .where(isNull(saleManagers.archivedAt))
      .orderBy(saleManagers.name);
    return { items: rows.map(m => ({...m, personalProgram: m.userId === req.user.userId ? m.motivation : null})) };
  });

  app.post("/managers", async (req, reply) => {
    const parsed = ManagerBody.extend({base:z.enum(["revenue","profit"]).optional()}).safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "bad body", details: parsed.error.issues });
    }
    const {base,...person}=parsed.data;
    if (base && !await isDirectorSession(req)) return reply.code(403).send({error:"only_director"});
    const motivation = base ? program.parse({base,tiers:[{from:1,pct:person.commissionPct??0}]}) : null;
    const [row] = await db.insert(saleManagers).values({...person,motivation}).returning();
    await logActivity(req, {
      entity: "sale_manager",
      entityId: row!.id,
      action: "created",
      summary: `Добавлен менеджер продаж «${row!.name}» · ${row!.commissionPct}% от ${base==="revenue"?"выручки":"маржи"}`,
      meta: { name: row!.name, commissionPct: row!.commissionPct },
    });
    return reply.code(201).send(row);
  });

  app.patch<{ Params: { id: string } }>("/managers/:id", async (req, reply) => {
    const id = Number(req.params.id);
    const parsed = ManagerBody.partial().safeParse(req.body);
    if (!Number.isFinite(id) || !parsed.success) {
      return reply.code(400).send({ error: "bad request" });
    }
    const [before] = await db
      .select()
      .from(saleManagers)
      .where(eq(saleManagers.id, id));
    if (!before) return reply.code(404).send({ error: "not found" });
    const [row] = await db
      .update(saleManagers)
      .set(parsed.data)
      .where(eq(saleManagers.id, id))
      .returning();
    const changes: string[] = [];
    if (parsed.data.name && parsed.data.name !== before.name) {
      changes.push(`имя «${before.name}» → «${parsed.data.name}»`);
    }
    if (
      parsed.data.commissionPct != null &&
      parsed.data.commissionPct !== before.commissionPct
    ) {
      changes.push(
        `процент ${before.commissionPct}% → ${parsed.data.commissionPct}%`,
      );
    }
    await logActivity(req, {
      entity: "sale_manager",
      entityId: id,
      action: "updated",
      summary: `Менеджер продаж «${row!.name}»${changes.length ? `: ${changes.join(" · ")}` : " — изменены данные"}`,
      meta: { changes },
    });
    return row;
  });

  app.delete<{ Params: { id: string } }>(
    "/managers/:id",
    { preHandler: directorOnly },
    async (req, reply) => {
      const id = Number(req.params.id);
      const [row] = await db
        .select()
        .from(saleManagers)
        .where(eq(saleManagers.id, id));
      if (!row) return reply.code(404).send({ error: "not found" });
      const [cntRow] = await db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(saleDeals)
        .where(eq(saleDeals.managerId, id));
      const cnt = cntRow?.cnt ?? 0;
      const [payroll] = await db.select({id:financePayroll.id}).from(financePayroll)
        .where(eq(financePayroll.saleManagerId,id)).limit(1);
      if (cnt > 0 || payroll) {
        // Есть сделки — не удаляем, а убираем из списка: история продаж
        // должна остаться читаемой.
        await db
          .update(saleManagers)
          .set({ archivedAt: new Date(), active: false })
          .where(eq(saleManagers.id, id));
        await logActivity(req, {
          entity: "sale_manager",
          entityId: id,
          action: "archived",
          summary: `Менеджер продаж «${row.name}» убран из списка · за ним ${cnt} сделок — история сохранена`,
        });
        return { ok: true, archived: true, deals: cnt };
      }
      await db.delete(saleManagers).where(eq(saleManagers.id, id));
      await logActivity(req, {
        entity: "sale_manager",
        entityId: id,
        action: "deleted",
        summary: `Удалён менеджер продаж «${row.name}» · сделок за ним не было`,
      });
      return { ok: true, archived: false };
    },
  );

  /* ==================== СДЕЛКИ ==================== */

  /** Список сделок с подтянутыми клиентом, менеджером и документами. */
  app.get("/deals", async () => {
    const rows = await db
      .select({
        deal: saleDeals,
        clientName: clients.name,
        clientPhone: clients.phone,
        managerName: saleManagers.name,
        managerColor: saleManagers.avatarColor,
        createdBy: users.name,
      })
      .from(saleDeals)
      .leftJoin(clients, eq(clients.id, saleDeals.clientId))
      .leftJoin(saleManagers, eq(saleManagers.id, saleDeals.managerId))
      .leftJoin(users, eq(users.id, saleDeals.createdByUserId))
      .orderBy(desc(saleDeals.createdAt))
      .limit(2000);

    const ids = rows.map((r) => r.deal.id);
    const docs = ids.length
      ? await db
          .select()
          .from(saleDealDocuments)
          .where(inArray(saleDealDocuments.dealId, ids))
      : [];
    const docsByDeal = new Map<number, typeof docs>();
    for (const d of docs) {
      const list = docsByDeal.get(d.dealId) ?? [];
      list.push(d);
      docsByDeal.set(d.dealId, list);
    }
    return {
      items: rows.map((r) => ({
        ...r.deal,
        profit: r.deal.price - (r.deal.purchasePrice ?? 0),
        clientName: r.deal.manualBuyer ? "Заполнение от руки" : r.clientName,
        clientPhone: r.clientPhone,
        managerName: r.managerName,
        managerColor: r.managerColor,
        createdBy: r.createdBy,
        documents: docsByDeal.get(r.deal.id) ?? [],
      })),
    };
  });

  /** Создание сделки. Снимок техники берём сразу — цена/VIN на момент старта. */
  app.post("/deals", async (req, reply) => {
    const parsed = DealBody.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "bad body", details: parsed.error.issues });
    }
    // Техника в живой аренде не продаётся — правило заказчика (04.09).
    if (parsed.data.scooterId != null) {
      const busy = await activeRentalIds(parsed.data.scooterId);
      if (busy.length) return reply.code(409).send(activeRentalConflict(busy));
    }
    if (parsed.data.urgent && !parsed.data.vin)
      return reply.code(400).send({error:"vin_required", message:"Укажите идентификатор техники."});
    const values = await buildDealValues(parsed.data, null);
    if (!values) return reply.code(400).send({error:"invalid_vehicle",message:"Проверьте модель, закуп и менеджера."});
    const [row] = await db
      .insert(saleDeals)
      .values({ ...values, createdByUserId: req.user?.userId ?? null })
      .returning();
    await logActivity(req, {
      entity: "sale_deal",
      entityId: row!.id,
      action: "created",
      summary: `Создана ${dealLabel(row!)}` + (row!.urgent ? ` · закуп ${fmtMoney(row!.urgentCost!)} ₽ · вложения ${fmtMoney(row!.purchasePrice! - row!.urgentCost!)} ₽` : ""),
      meta: { price: row!.price, clientId:row!.clientId },
    });
    return reply.code(201).send(row);
  });

  app.patch<{ Params: { id: string } }>("/deals/:id", async (req, reply) => {
    const id = Number(req.params.id);
    const parsed = DealBody.extend({ expectedUpdatedAt: z.string().datetime().optional() }).safeParse(req.body);
    if (!Number.isFinite(id) || !parsed.success) {
      return reply.code(400).send({ error: "bad request" });
    }
    const [before] = await db
      .select()
      .from(saleDeals)
      .where(eq(saleDeals.id, id));
    if (!before) return reply.code(404).send({ error: "not found" });
    if (parsed.data.expectedUpdatedAt && parsed.data.expectedUpdatedAt !== before.updatedAt.toISOString()) {
      return reply.code(409).send({error:"stale_deal"});
    }
    if (before.status === "signed") {
      return reply.code(409).send({ error: "deal_signed" });
    }
    if (
      parsed.data.scooterId != null &&
      parsed.data.scooterId !== before.scooterId
    ) {
      const busy = await activeRentalIds(parsed.data.scooterId);
      if (busy.length) return reply.code(409).send(activeRentalConflict(busy));
    }
    if (before.status === "cancelled") return reply.code(409).send({error:"cancelled"});
    const values = await buildDealValues(parsed.data, before);
    if (!values) return reply.code(400).send({error:"invalid_vehicle",message:"Проверьте модель, закуп и менеджера."});
    const removed = before.urgent && parsed.data.investments
      ? removedInvestments(before.investments, parsed.data.investments) : [];
    let approval: { requestId?: number; directorId?: number; name: string } | undefined;
    if (removed.length) {
      if (!parsed.data.expectedUpdatedAt) return reply.code(409).send({error:"stale_deal"});
      const describe = (items: Deal["investments"]) =>
        items.map(v => v.name + " " + fmtMoney(v.amount) + " ₽").join(", ") || "Нет вложений";
      if (!await requireDirectorApproval(app, req, reply, "urgent_investment_remove", () => ({
        summary: "Изменить вложения · срочный выкуп №" + id,
        facts: [
          { label: "Техника", value: [before.modelName, before.vin].filter(Boolean).join(" · ") },
          { label: "Убрано или уменьшено", value: describe(removed) },
          { label: "Останется", value: describe(parsed.data.investments!) },
        ],
      }), decision => { approval = decision; })) return reply;
    }
    const row = await changeDeal(before, { ...values, updatedAt: new Date() });
    const changes: string[] = [];
    if (before.urgent && before.vin !== row.vin) changes.push("идентификатор " + (before.vin || "—") + " → " + row.vin);
    if (removed.length) changes.push("убрано или уменьшено: " + removed.map(v => v.name + " " + fmtMoney(v.amount) + " ₽").join(", "));
    if (before.urgent && JSON.stringify(before.investments)!==JSON.stringify(row!.investments))
      changes.push("вложения " + fmtMoney(before.purchasePrice! - before.urgentCost!) + " ₽ → " + fmtMoney(row!.purchasePrice! - row!.urgentCost!) + " ₽" +
        (row!.investments.length ? " (" + row!.investments.map(v=>v.name+" "+fmtMoney(v.amount)+" ₽").join(", ") + ")" : ""));
    if (before.urgent && before.urgentCost!==row!.urgentCost) changes.push(`закуп ${fmtMoney(before.urgentCost!)} ₽ → ${fmtMoney(row!.urgentCost!)} ₽`);
    if (parsed.data.price != null && parsed.data.price !== before.price) {
      changes.push(
        `цена ${fmtMoney(before.price)} ₽ → ${fmtMoney(parsed.data.price)} ₽`,
      );
    }
    if (
      parsed.data.scooterId !== undefined &&
      parsed.data.scooterId !== before.scooterId
    ) {
      changes.push(`техника → ${row!.scooterName ?? "не выбрана"}`);
    }
    if (
      parsed.data.managerId !== undefined &&
      parsed.data.managerId !== before.managerId
    ) {
      changes.push("сменён менеджер");
    }
    await logActivity(req, {
      entity: "sale_deal",
      entityId: id,
      action: "updated",
      summary: `${dealLabel(row!)}${changes.length ? `: ${changes.join(" · ")}` : " — изменена"}`,
      meta: { changes, approval, clientId:row!.clientId },
    });
    return row;
  });

  /**
   * Правки 7.0 (п.7): директор исправляет уже проданную сделку — цену
   * продажи, закуп, менеджера и его процент. Вознаграждение и расчёт
   * пересчитываются; в журнал — «было → стало» по каждому полю. Снимок
   * закупа в карточке техники не трогаем: правится именно сделка.
   */
  app.patch<{ Params: { id: string } }>(
    "/deals/:id/signed",
    { preHandler: directorOnly },
    async (req, reply) => {
      const id = Number(req.params.id);
      const Body = z
        .object({
          price: z.number().int().min(1).max(100_000_000).optional(),
          purchasePrice: z.number().int().min(0).max(100_000_000).nullable().optional(),
          managerId: z.number().int().positive().nullable().optional(),
          managerCommissionPct: z.number().int().min(0).max(100).optional(),
        })
        .strict();
      const parsed = Body.safeParse(req.body ?? {});
      if (!Number.isFinite(id) || !parsed.success)
        return reply.code(400).send({ error: "validation", message: "Проверьте суммы: цена больше нуля, процент от 0 до 100." });
      const [before] = await db.select().from(saleDeals).where(eq(saleDeals.id, id));
      if (!before) return reply.code(404).send({ error: "not found" });
      if (before.status !== "signed")
        return reply.code(409).send({ error: "not_signed", message: "Так правят только проданные сделки — черновик меняется обычной правкой." });
      const b = parsed.data;
      const price = b.price ?? before.price;
      const purchase = b.purchasePrice !== undefined ? b.purchasePrice : before.purchasePrice;
      const managerId = b.managerId !== undefined ? b.managerId : before.managerId;
      if (before.urgent && (purchase !== before.purchasePrice || !managerId))
        return reply.code(400).send({error:"invalid_cost",message:"Себестоимость складывается из закупа и вложений."});
      let newManager: typeof saleManagers.$inferSelect | null = null;
      if (managerId != null && managerId !== before.managerId) {
        const [m] = await db.select().from(saleManagers).where(eq(saleManagers.id, managerId));
        if (!m) return reply.code(400).send({ error: "bad_manager", message: "Менеджер не найден." });
        newManager = m;
      }
      // Процент: явно заданный; сменили менеджера — его процент; убрали — 0.
      const pct =
        managerId == null
          ? 0
          : b.managerCommissionPct !== undefined
            ? b.managerCommissionPct
            : newManager
              ? newManager.commissionPct
              : (before.managerCommissionPct ?? 0);
      const profit = price - (purchase ?? 0);
      const commission = pct > 0 ? Math.max(0, Math.round((profit * pct) / 100)) : 0;
      // Расчёт за технику следует за ценой: смешанный — наличные те же
      // (не больше цены), остальное переводом.
      if (before.depositSpent && price!==before.price) return reply.code(409).send({error:"wallet_price",message:"У продажи была оплата с депозита. Для изменения цены отмените продажу и оформите заново."});
      const rest=price-before.depositSpent;
      const payCash =
        before.payMethod === "cash"
          ? rest
          : before.payMethod === "transfer"
            ? 0
            : Math.min(rest, before.payCash ?? 0);
      const payTransfer = rest - payCash;

      const diff: DiffPayload = {};
      const parts: string[] = [];
      if (price !== before.price) {
        diff.price = { label: "Цена продажи", from: before.price, to: price, kind: "money" };
        parts.push(`цена ${fmtMoney(before.price)} → ${fmtMoney(price)} ₽`);
      }
      if ((purchase ?? null) !== (before.purchasePrice ?? null)) {
        diff.purchasePrice = { label: "Закуп", from: before.purchasePrice ?? "—", to: purchase ?? "—", kind: "money" };
        parts.push(`закуп ${before.purchasePrice != null ? fmtMoney(before.purchasePrice) : "—"} → ${purchase != null ? fmtMoney(purchase) : "—"} ₽`);
      }
      if ((managerId ?? null) !== (before.managerId ?? null)) {
        const [prev] = before.managerId
          ? await db.select({ name: saleManagers.name }).from(saleManagers).where(eq(saleManagers.id, before.managerId))
          : [];
        diff.manager = { label: "Менеджер", from: prev?.name ?? "—", to: newManager?.name ?? "—", kind: "text" };
        parts.push(`менеджер ${prev?.name ?? "—"} → ${newManager?.name ?? "—"}`);
      }
      if (parts.length === 0 && pct === (before.managerCommissionPct ?? 0)) return before;
      if (price !== before.price && !await requireDirectorApproval(app, req, reply, "finance_edit", () => ({
        summary: "Изменить сумму продажи №" + id,
        facts: [
          { label: "Было", value: fmtMoney(before.price) + " ₽" },
          { label: "Станет", value: fmtMoney(price) + " ₽" },
        ],
      }))) return reply;

      const row = await changeDeal(before, {
          price,
          purchasePrice: purchase,
          ...(managerId !== before.managerId ? {motivationSnapshot:null} : {}),
          managerId,
          managerCommissionPct: managerId == null ? null : pct,
          managerCommission: commission,
          payCash,
          payTransfer,
          updatedAt: new Date(),
        });
      // Программа продавца может изменить и базу, и ставку при пересчёте сделки.
      const rate = row.managerCommissionPct ?? 0;
      const reward = row.managerCommission ?? 0;
      if (rate !== (before.managerCommissionPct ?? 0)) {
        diff.managerCommissionPct = {label:"Процент менеджера",from:before.managerCommissionPct??0,to:rate,kind:"number",suffix:"%"};
        parts.push(`процент ${before.managerCommissionPct ?? 0} → ${rate}%`);
      }
      if (reward !== (before.managerCommission ?? 0)) {
        diff.managerCommission = {label:"Вознаграждение",from:before.managerCommission??0,to:reward,kind:"money"};
        parts.push(`менеджеру ${fmtMoney(before.managerCommission??0)} → ${fmtMoney(reward)} ₽`);
      }
      if (!parts.length) return row;
      await logActivity(req, {
        entity: "sale_deal",
        entityId: id,
        action: "updated",
        summary: `Исправлена проданная ${dealLabel(row!)}: ${parts.join(" · ")}`,
        diff,
        meta: { dealId: id, profit },
      });
      return row;
    },
  );

  /** Договор сформирован — фиксируем факт и время. */
  app.post<{ Params: { id: string } }>(
    "/deals/:id/contract",
    async (req, reply) => {
      const id = Number(req.params.id);
      const [deal] = await db
        .select()
        .from(saleDeals)
        .where(eq(saleDeals.id, id));
      if (!deal) return reply.code(404).send({ error: "not found" });
      if ((!deal.clientId && !deal.manualBuyer) || (deal.urgent ? !deal.managerId : !deal.scooterId) || !deal.price || deal.status === "cancelled") {
        return reply.code(409).send({ error: "deal_incomplete" });
      }
      const version = (req.body as { expectedUpdatedAt?: string } | null)?.expectedUpdatedAt;
      if (version && version !== deal.updatedAt.toISOString()) return reply.code(409).send({error:"stale_deal"});
      if (deal.status === "contract" || deal.status === "signed") return deal;
      const row = await changeDeal(deal, {
          status: "contract",
          contractAt: deal.contractAt ?? new Date(),
          updatedAt: new Date(),
        });
      await logActivity(req, {
        entity: "sale_deal",
        entityId: id,
        action: "contract_generated",
        meta: { clientId:row!.clientId },
        summary: `Сформирован договор купли-продажи · ${dealLabel(row!)} · цена ${fmtMoney(row!.price)} ₽`,
      });
      return row;
    },
  );

  app.post<{ Params: { id: string } }>("/deals/:id/reopen", async (req, reply) => {
    const id = Number(req.params.id);
    const parsed = z.object({ expectedUpdatedAt: z.string().datetime() }).strict().safeParse(req.body);
    if (!Number.isSafeInteger(id) || !parsed.success) return reply.code(400).send({error:"bad request"});
    const [deal] = await db.select().from(saleDeals).where(eq(saleDeals.id,id));
    if (!deal) return reply.code(404).send({error:"not found"});
    if (!deal.urgent || deal.status !== "contract" || deal.soldAt || parsed.data.expectedUpdatedAt !== deal.updatedAt.toISOString())
      return reply.code(409).send({error:"stale_deal"});
    const row = await changeDeal(deal, {
      status:"draft", contractAt:null, price:0, managerId:null, managerCommission:null,
      managerCommissionPct:null, clientId:null, manualBuyer:false, updatedAt:new Date(),
    });
    await logActivity(req, {
      entity:"sale_deal", entityId:id, action:"sale_rolled_back",
      summary: "Срочный выкуп №" + id + " · " + deal.modelName + " снова в продаже. Договор отменён до оплаты",
      meta:{clientId:deal.clientId, managerId:deal.managerId, contractAt:deal.contractAt, previousPrice:deal.price},
    });
    return row;
  });

  /**
   * Договор подписан — продажа состоялась. Техника переводится в «Продан»,
   * фиксируется дата продажи и вознаграждение менеджера.
   */
  app.post<{ Params: { id: string } }>("/deals/:id/sign", async (req, reply) => {
    const id = Number(req.params.id);
    // Способ расчёта фиксируется в момент подписания: деньги за технику
    // приходят разом, отдельного приёма платежа в продаже нет (01.09).
    const SignBody = z
      .object({
        payMethod: z.enum(["cash", "transfer", "mixed"]).optional(),
        payCash: z.number().int().min(0).optional(),
        wallet: walletSchema.optional(),
        expectedUpdatedAt: z.string().datetime().optional(),
      })
      .strict();
    const signParsed = SignBody.safeParse(req.body ?? {});
    if (!signParsed.success)
      return reply
        .code(400)
        .send({ error: "validation", issues: signParsed.error.issues });
    const [deal] = await db
      .select()
      .from(saleDeals)
      .where(eq(saleDeals.id, id));
    if (!deal) return reply.code(404).send({ error: "not found" });
    if (deal.status === "signed") {
      return reply.code(409).send({ error: "already_signed" });
    }
    if ((!deal.clientId && !deal.manualBuyer) || (deal.urgent ? !deal.managerId : !deal.scooterId) || !deal.price || deal.status === "cancelled") {
      return reply.code(409).send({ error: "deal_incomplete" });
    }
    const wallet=signParsed.data.wallet;
    if (wallet && (deal.manualBuyer || !deal.clientId || wallet.clientId!==deal.clientId || wallet.amount>deal.price ||
        signParsed.data.expectedUpdatedAt==null)) return reply.code(409).send({error:"wallet_changed"});
    const depositSpent=wallet?.amount??0;
    const due=deal.price-depositSpent;
    const paymentError = salePaymentError({...deal,price:due}, signParsed.data);
    if (paymentError) return reply.code(paymentError === "invalid_split" ? 400 : 409).send({error:paymentError});
    if (deal.managerId) {
      const [manager] = await db.select().from(saleManagers).where(eq(saleManagers.id, deal.managerId!));
      if (!manager?.active || manager.archivedAt) return reply.code(409).send({error:"inactive_manager"});
    }
    if (deal.scooterId) {
      const busy = await activeRentalIds(deal.scooterId);
      if (busy.length) return reply.code(409).send(activeRentalConflict(busy));
    }
    const now = new Date();
    const profit = deal.price - (deal.purchasePrice ?? 0);
    const pct = deal.managerCommissionPct ?? 0;
    const payMethod = due===0?"deposit":signParsed.data.payMethod ?? "cash";
    const payCash = payMethod==="cash"?due:payMethod==="mixed"?signParsed.data.payCash!:0;
    const payTransfer = due - payCash;
    const row = await changeDeal(deal, {
        status: "signed",
        signedAt: now,
        depositSpent,
        soldAt: now,
        payMethod,
        payCash,
        payTransfer,
        managerCommission:
          pct > 0 ? Math.max(0, Math.round((profit * pct) / 100)) : 0,
        updatedAt: now,
      },wallet);

    // Техника уходит из продажи в «Продан».
    if (deal.scooterId) {
      const [sc] = await db
        .select()
        .from(scooters)
        .where(eq(scooters.id, deal.scooterId));
      if (sc) {
        await logActivity(req, {
          entity: "scooter",
          entityId: deal.scooterId,
          action: "status_changed",
          summary: `Статус ${scooterLabel(sc.name, sc.rentalSlot)}: «Продаётся» → «Продан» · продан по сделке #${id} за ${fmtMoney(row!.price)} ₽ · техника выбыла из оборота`,
          meta: { statusFrom: "for_sale", statusTo: "sold", dealId: id },
        });
      }
    }
    await logActivity(req, {
      entity: "sale_deal",
      entityId: id,
      action: "signed",
      summary:
        `ПРОДАНО: ${dealLabel(row!)} · цена продажи ${fmtMoney(row!.price)} ₽` +
        (deal.urgent ? "" : deal.manualBuyer ? " · договор от руки" : ` · карточка покупателя №${deal.clientId}`) +
        (row!.purchasePrice != null
          ? (row!.urgent ? ` · закуп ${fmtMoney(row!.urgentCost!)} ₽ · вложения ${fmtMoney(row!.purchasePrice - row!.urgentCost!)} ₽ · себестоимость ${fmtMoney(row!.purchasePrice)} ₽` : ` · закуп ${fmtMoney(row!.purchasePrice)} ₽`) + ` · прибыль ${fmtMoney(profit)} ₽`
          : "") +
        (row!.managerCommission
          ? ` · менеджеру ${fmtMoney(row!.managerCommission)} ₽` + (row!.urgent ? ` (${row!.managerCommissionPct}% от прибыли)` : "")
          : "") +
        (payCash ? " · наличными "+fmtMoney(payCash)+" ₽":"")+(payTransfer?" · переводом "+fmtMoney(payTransfer)+" ₽":"")+depositNote(depositSpent),
      meta: { price: row!.price, profit, dealId: id, method: payMethod, cash: payCash, transfer: payTransfer, depositSpent,clientId:deal.clientId },
    });
    return row;
  });

  app.post<{ Params: { id: string }; Body: { reason?: string } }>(
    "/deals/:id/cancel",
    async (req, reply) => {
      const id = Number(req.params.id);
      const [deal] = await db
        .select()
        .from(saleDeals)
        .where(eq(saleDeals.id, id));
      if (!deal) return reply.code(404).send({ error: "not found" });
      if (deal.status === "cancelled") return reply.code(409).send({ error: "already_cancelled" });
      const reason = (req.body?.reason ?? "").slice(0, 500) || null;
      if (deal.status === "signed" && !await requireDirectorApproval(app, req, reply, "finance_delete", () => ({
        summary: "Отменить продажу №" + id + " и исключить из отчёта продаж",
        facts: [{ label: deal.scooterName || "Сумма", value: fmtMoney(deal.price) + " ₽" }],
      }))) return reply;
      const row = await changeDeal(deal, { status: "cancelled", cancelReason: reason, updatedAt: new Date() });
      await logActivity(req, {
        entity: "sale_deal",
        entityId: id,
        action: "cancelled",
        meta: { clientId:deal.clientId, depositReturned:deal.status==="signed" ? deal.depositSpent : 0 },
        summary: (deal.status==="signed"&&deal.depositSpent?"Возвращено на депозит "+fmtMoney(deal.depositSpent)+" ₽ · ":"")+`Отменена ${dealLabel(row!)}${reason ? ` · причина: ${reason}` : ""}` +
          (deal.status === "signed" ? ` · из выручки по продажам исключено ${fmtMoney(deal.price)} ₽` : ""),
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
        .from(saleDeals)
        .where(eq(saleDeals.id, id));
      if (!deal) return reply.code(404).send({ error: "not found" });
      if (deal.status === "signed" && !await requireDirectorApproval(app, req, reply, "finance_delete", () => ({
        summary: "Удалить продажу №" + id + " вместе с документами",
        facts: [{ label: deal.scooterName || "Сумма", value: fmtMoney(deal.price) + " ₽" }],
      }))) return reply;
      const docs = await db
        .select()
        .from(saleDealDocuments)
        .where(eq(saleDealDocuments.dealId, id));
      await updateSales(async tx => {
        const [deleted] = await tx.delete(saleDeals).where(and(
          eq(saleDeals.id, id), eq(saleDeals.status, deal.status),
          sql`date_trunc('milliseconds', ${saleDeals.updatedAt})=${deal.updatedAt.toISOString()}::timestamptz`,
        )).returning();
        if (!deleted) throw Object.assign(new Error("Сделка изменилась. Откройте её заново."), { statusCode: 409 });
        if (deleted.status === "signed") await restore(tx,deleted.clientId,deleted.depositSpent);
        if (deleted.status === "signed") await recalc(tx, deleted.managerId, deleted.soldAt);
      });
      for (const d of docs) {
        try {
          await removeObject(d.fileKey);
        } catch {}
      }
      await logActivity(req, {
        entity: "sale_deal",
        entityId: id,
        action: "deleted",
        summary: (deal.status==="signed"&&deal.depositSpent?"Возвращено на депозит "+fmtMoney(deal.depositSpent)+" ₽ · ":"")+`Удалена ${dealLabel(deal)} · статус на момент удаления «${deal.status}» · цена ${fmtMoney(deal.price)} ₽ · восстановить нельзя`,
        meta: { snapshot: deal, clientId:deal.clientId, depositReturned:deal.status==="signed" ? deal.depositSpent : 0 },
      });
      return { ok: true };
    },
  );

  /* ============ документы сделки (скан подписанного договора) ============ */

  app.post<{ Params: { id: string } }>(
    "/deals/:id/documents",
    async (req, reply) => {
      const id = Number(req.params.id);
      const [deal] = await db
        .select()
        .from(saleDeals)
        .where(eq(saleDeals.id, id));
      if (!deal) return reply.code(404).send({ error: "not found" });

      const parts = req.parts({ limits: { fileSize: MAX_FILE_SIZE, files: 1 } });
      let fileBuf: Buffer | null = null;
      let fileName = "file";
      let mimeType = "application/octet-stream";
      let title: string | undefined;
      for await (const part of parts) {
        if (part.type === "file") {
          fileBuf = await part.toBuffer();
          fileName = part.filename;
          mimeType = part.mimetype;
        } else if (part.type === "field" && part.fieldname === "title") {
          title = String(part.value);
        }
      }
      if (!fileBuf) return reply.code(400).send({ error: "file required" });

      const key = makeFileKey(`sales/${id}/contract`, fileName);
      await putObjectWithImageVariants(key, fileBuf, mimeType);
      const size = fileBuf.length;
      const row = await db.transaction(async tx => {
        if (deal.urgent) {
          const [current] = await tx.select().from(saleDeals).where(eq(saleDeals.id,id)).for("update");
          if (!current || current.updatedAt.getTime() !== deal.updatedAt.getTime() ||
              (current.status !== "contract" && current.status !== "signed")) return null;
        }
        const [copy] = await tx.insert(saleDealDocuments)
        .values({
          dealId: id,
          fileKey: key,
          fileName,
          mimeType,
          size,
          title: title ?? "Подписанный договор",
        })
        .returning();
        return copy;
      });
      if (!row) {
        await removeObject(key);
        return reply.code(409).send({error:"stale_deal"});
      }
      await logActivity(req, {
        entity: "sale_deal",
        entityId: id,
        action: "document_attached",
        summary: `К сделке #${id} приложена копия договора «${fileName}»`,
      });
      return reply.code(201).send(row);
    },
  );

  app.delete<{ Params: { id: string; docId: string } }>(
    "/deals/:id/documents/:docId",
    async (req, reply) => {
      const docId = Number(req.params.docId);
      const [doc] = await db
        .select()
        .from(saleDealDocuments)
        .where(eq(saleDealDocuments.id, docId));
      if (!doc) return reply.code(404).send({ error: "not found" });
      try {
        await removeObject(doc.fileKey);
      } catch {}
      await db.delete(saleDealDocuments).where(eq(saleDealDocuments.id, docId));
      await logActivity(req, {
        entity: "sale_deal",
        entityId: doc.dealId,
        action: "document_removed",
        summary: `Из сделки #${doc.dealId} удалена копия договора «${doc.fileName}»`,
      });
      return { ok: true };
    },
  );

  /* ==================== ПЛАН ПРОДАЖ ==================== */

  app.get("/plans", async () => {
    const rows = await db.select().from(salePlans).orderBy(desc(salePlans.period));
    return { items: rows };
  });

  app.put("/plans", { preHandler: directorOnly }, async (req, reply) => {
    const parsed = PlanBody.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "bad body", details: parsed.error.issues });
    }
    // 06.09 (п.6): произвольный период. Дата без конца → календарный месяц.
    const period =
      parsed.data.period.length === 10 && parsed.data.periodTo
        ? parsed.data.period
        : monthStart(parsed.data.period);
    const periodTo = parsed.data.periodTo ?? monthEnd(parsed.data.period);
    if (periodTo < period) {
      return reply.code(400).send({ error: "bad period", message: "Конец периода раньше начала." });
    }
    const values = {
      period,
      periodTo,
      units: parsed.data.units ?? 0,
      revenue: parsed.data.revenue ?? 0,
      profit: parsed.data.profit ?? 0,
      marginPct: parsed.data.marginPct ?? 0,
      updatedAt: new Date(),
    };
    const [existing] = await db
      .select()
      .from(salePlans)
      .where(eq(salePlans.period, period));
    const [row] = existing
      ? await db
          .update(salePlans)
          .set(values)
          .where(eq(salePlans.id, existing.id))
          .returning()
      : await db.insert(salePlans).values(values).returning();
    await logActivity(req, {
      entity: "sale_deal",
      entityId: null,
      action: "plan_set",
      summary: `План продаж на ${period}…${periodTo}: ${row!.units} ед. · ${fmtMoney(row!.revenue)} ₽ выручки · ${fmtMoney(row!.profit)} ₽ прибыли`,
      meta: { plan: row },
    });
    return row;
  });

  /* ==================== ДОГОВОР ==================== */

  app.get<{ Params: { id: string }; Querystring: { format?: string } }>(
    "/deals/:id/document",
    async (req, reply) => {
      const id = Number(req.params.id);
      const { loadSaleBundle, renderSaleHtml, renderSaleHtmlForWord } =
        await import("../documents/sale-document.js");
      const bundle = await loadSaleBundle(id);
      if (!bundle) return reply.code(404).send({ error: "not found" });
      if (req.query.format === "docx") {
        const wordHtml = await renderSaleHtmlForWord(bundle);
        await logActivity(req, {
          entity: "sale_deal",
          entityId: id,
          action: "document_downloaded",
          summary: `Скачан договор купли-продажи (Word) по сделке #${id}`,
        });
        const filename = `Договор купли-продажи ${String(id).padStart(4, "0")}.doc`;
        return reply
          .header("Content-Type", "application/msword; charset=utf-8")
          .header(
            "Content-Disposition",
            `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
          )
          .send(wordHtml);
      }
      const html = await renderSaleHtml(bundle);
      // CRM встраивает документ в iframe с другого поддомена — снимаем
      // X-Frame-Options от helmet и разрешаем нужные origin'ы.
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

/**
 * Собирает поля сделки: подтягивает снимок техники (модель, VIN, двигатель,
 * партия, пробег, закуп) и процент менеджера. Снимок пересобирается, пока
 * сделка не подписана — после подписи PATCH запрещён.
 */
async function buildDealValues(
  input: z.infer<typeof DealBody>,
  before: typeof saleDeals.$inferSelect | null,
) {
  const values: Record<string, unknown> = {};
  if (input.manualBuyer && input.clientId) return null;
  if (input.clientId !== undefined) values.clientId = input.clientId;
  if (input.manualBuyer != null) values.manualBuyer = input.manualBuyer;
  if (input.manualBuyer) values.clientId = null;
  if (input.clientId) values.manualBuyer = false;
  if (input.comment !== undefined) values.comment = input.comment;
  if (input.price !== undefined) values.price = input.price;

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
        values.purchaseBatch = sc.purchaseBatch;
        values.mileage = sc.mileage;
        values.purchasePrice = sc.purchasePrice;
        // Цена по умолчанию — из карточки техники, пока оператор не задал свою.
        if (input.price === undefined && (!before?.price || before.scooterId !== sc.id)) {
          values.price = sc.salePrice ?? 0;
        }
      }
    } else {
      values.scooterName = null;
      values.modelName = null;
      values.vin = null;
      values.engineNo = null;
      values.frameNumber = null;
      values.purchaseBatch = null;
      values.mileage = null;
      values.purchasePrice = null;
    }
  }

  if (input.managerId !== undefined) {
    values.managerId = input.managerId;
    if (input.managerId) {
      const [m] = await db
        .select()
        .from(saleManagers)
        .where(eq(saleManagers.id, input.managerId));
      values.managerCommissionPct = m?.commissionPct ?? 0;
    } else {
      values.managerCommissionPct = null;
      values.managerCommission = null;
    }
  }
  if (before && input.urgent !== undefined && before.urgent !== input.urgent) return null;
  if (before?.urgent || input.urgent) {
    const vin = input.vin ?? before?.vin ?? null;
    const modelName=input.modelName ?? before?.modelName;
    const urgentCost=input.urgentCost ?? before?.urgentCost;
    const investments=input.investments ?? before?.investments ?? [];
    const managerId=input.managerId===undefined ? before?.managerId : input.managerId;
    if (input.scooterId !== undefined || !modelName || urgentCost == null) return null;
    if (managerId) {
      const [m]=await db.select().from(saleManagers).where(eq(saleManagers.id,managerId));
      if (!m?.active || m.archivedAt) return null;
    }
    const clientId=input.clientId===undefined ? before?.clientId : input.clientId;
    Object.assign(values,{urgent:true,vin,modelName,scooterName:modelName,urgentCost,investments,
      manualBuyer:!clientId || !!input.manualBuyer, purchasePrice:urgentCost+investments.reduce((s,v)=>s+v.amount,0),
      // Изменение затрат на восстановление не меняет договор с покупателем.
      ...(before?.status === "contract" && before.modelName === modelName && before.vin === vin &&
          before.price === (input.price ?? before.price) && before.clientId === (values.clientId === undefined ? before.clientId : values.clientId) &&
          before.managerId === managerId ? {} : {status:"draft",contractAt:null})});
  } else if (input.urgentCost != null || input.investments || input.modelName || input.vin) return null;
  if (before && !before.urgent && before.status === "contract" && contractChanged(before, values)) {
    Object.assign(values,{status:"draft",contractAt:null});
  }
  return values;
}
