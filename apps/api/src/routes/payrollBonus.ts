import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { and, asc, eq, isNull, isNotNull, ne, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { financePayroll, financePeople, saleDeals, saleManagers } from "../db/schema.js";
import { logActivity } from "../services/activityLog.js";
import { bonusLines, bonusReview, conflictIn, sumBonus } from "../services/payrollBonus.js";
import { isDirectorSession } from "./approvals.js";

type Row = typeof financePayroll.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Bounds = (key: string) => {from:string;to:string};
const money = (n: number) => n.toLocaleString("ru-RU") + " ₽";
const date = (key: string) => key.split("-").reverse().join(".");

export function publicPayroll({bonusApproval, ...row}: Row) {
  return {...row, confirmed: !!bonusApproval};
}

// Общая блокировка с пересчётом мотивации при подписании, отмене или изменении сделки.
export async function lockBonuses(tx: Tx) {
  await tx.execute(sql`select pg_advisory_xact_lock(361542, 1)`);
}

async function salesBetween(conn: Tx | typeof db, from: string, to: string) {
  const d = saleDeals;
  return conn.select({
    id:d.id, managerId:d.managerId, soldAt:d.soldAt, status:d.status, price:d.price,
    urgent:d.urgent, purchasePrice:d.purchasePrice, scooterName:d.scooterName, modelName:d.modelName,
    motivationSnapshot:d.motivationSnapshot, managerCommissionPct:d.managerCommissionPct,
    managerCommission:d.managerCommission,
  }).from(d).where(sql`${d.status}='signed' AND ${d.soldAt} >= ${from+"T00:00:00+03:00"}::timestamptz
    AND ${d.soldAt} < ${to+"T00:00:00+03:00"}::timestamptz + interval '24 hours'`);
}

export async function payrollResult(req: FastifyRequest, rows: Row[], periodKey: string, bounds: Bounds, review?: string) {
  const result = {items: rows.map(publicPayroll), periodKey};
  if (review !== "1" || !await isDirectorSession(req)) return result;
  const keys = [...new Set(rows.map(r => r.periodKey))].sort();
  const managers = await db.select({id:saleManagers.id, name:saleManagers.name, archivedAt:saleManagers.archivedAt})
    .from(saleManagers).orderBy(asc(saleManagers.name));
  const sales = keys.length ? await salesBetween(db, keys[0]!, bounds(keys.at(-1)!).to) : [];
  const periods = keys.map(key => {
    const {from,to} = bounds(key);
    const list = rows.filter(r => r.periodKey === key);
    const sellers = managers.map(m => ({
      id:m.id, name:m.name, archived:!!m.archivedAt,
      deals:bonusLines(sales,from,to,m.id),
      rowId:list.find(r => r.saleManagerId === m.id)?.id ?? null,
    })).filter(m => !m.archived || m.rowId || m.deals.length);
    const missing = sales.filter(d => !d.managerId && d.soldAt).filter(d => {
      const day = d.soldAt!.toLocaleDateString("sv-SE",{timeZone:"Europe/Moscow"});
      return day >= from && day <= to;
    }).map(d => d.id);
    return {key, sellers, missing, reviews:list.map(r => ({
      id:r.id, ...bonusReview(r, sellers.find(m => m.id === r.saleManagerId)?.deals ?? []),
    }))};
  });
  return {...result, review:periods};
}

const version = z.string().regex(/^[a-f0-9]{64}$/);
const input = z.discriminatedUnion("action", [
  z.object({action:z.literal("link"), managerId:z.number().int().positive().nullable(), version}).strict(),
  z.object({action:z.literal("approve"), version}).strict(),
  z.object({action:z.literal("revoke"), version}).strict(),
]);
const stale = "Расчёт изменился. Откройте премию заново и проверьте суммы.";

export function registerBonus(app: FastifyInstance, calendar: () => Promise<{current:string;bounds:Bounds}>) {
  app.post<{Params:{id:string}}>("/payroll/:id/bonus", async (req,reply) => {
    if (!await isDirectorSession(req)) return reply.code(403).send({error:"only_director"});
    const parsed = input.safeParse(req.body);
    const id = Number(req.params.id);
    if (!parsed.success || !Number.isSafeInteger(id)) return reply.code(400).send({error:"bad_request"});
    const body = parsed.data;
    const {current, bounds} = await calendar();
    const error = await db.transaction(async tx => {
      await lockBonuses(tx);
      const [row] = await tx.select().from(financePayroll).where(eq(financePayroll.id,id)).for("update");
      if (!row || !row.personId || row.periodKey > current) return stale;
      const {from,to} = bounds(row.periodKey);
      if (row.periodKey !== from) return stale;
      const deals = row.saleManagerId ? bonusLines(await salesBetween(tx,from,to),from,to,row.saleManagerId) : [];
      const review = bonusReview(row,deals);
      if (review.version !== body.version) return stale;
      const updatedAt = new Date();
      const subject = row.personName+" · "+date(from)+" – "+date(to);
      const event = {entity:"finance" as const,entityId:id,action:"updated"};
      if (body.action === "link") {
        if (row.bonusApproval) return "Сначала отмените подтверждение премии.";
        const managerId = body.managerId;
        if (managerId === row.saleManagerId) return stale;
        const [manager] = managerId ? await tx.select().from(saleManagers).where(eq(saleManagers.id,managerId)) : [];
        if (managerId) {
          if (!manager) return "Продавец не найден.";
          const [other] = await tx.select().from(financePayroll).where(and(
            eq(financePayroll.periodKey,from),eq(financePayroll.saleManagerId,managerId)));
          if (other) return "Продажи уже связаны с сотрудником «"+other.personName+"».";
        }
        if (row.periodKey === current) {
          const [person] = await tx.update(financePeople).set({saleManagerId:managerId})
            .where(and(eq(financePeople.id,row.personId),isNull(financePeople.archivedAt))).returning();
          if (!person) return stale;
        }
        await tx.update(financePayroll).set({saleManagerId:managerId,updatedAt}).where(eq(financePayroll.id,id));
        await logActivity(req,{...event,summary:"ФОТ · "+subject+" · "+(manager ? "продавец "+manager.name : "связь с продавцом снята"),
          meta:{before:row.saleManagerId,after:managerId,personId:row.personId}},tx);
        return;
      }

      if (!row.saleManagerId) return "Укажите продавца для этого сотрудника.";
      const [manager] = await tx.select().from(saleManagers).where(eq(saleManagers.id,row.saleManagerId));
      if (!manager) return stale;
      const approve = body.action === "approve";
      const amount = approve ? sumBonus(deals) : 0;
      if (approve) {
        if (!amount || (review.approved && !review.changed)) return stale;
        if (amount > 2_147_483_647) return "Превышен лимит суммы начисления.";
        // Если продавца исправили после согласования, сначала снимаем старое начисление.
        const others = await tx.select({approval:financePayroll.bonusApproval}).from(financePayroll)
          .where(and(ne(financePayroll.id,id),isNotNull(financePayroll.bonusApproval)));
        const conflict = conflictIn(deals,others.map(r=>r.approval!));
        if (conflict) return "Сделка №"+conflict+" уже в другой премии. Пересмотрите прежнее начисление.";
      } else if (!row.bonusApproval) return stale;

      const approval = approve ? {
        managerId:manager.id,managerName:manager.name,by:req.user.userId,at:updatedAt.toISOString(),deals,
      } : null;
      await tx.update(financePayroll).set({
        salesBase:0, salesPct:0, salesBonus:amount, bonusApproval:approval, updatedAt,
      }).where(eq(financePayroll.id,id));
      const basis = (approval ?? row.bonusApproval)!.deals;
      const verb = !approve ? "отменена" : row.bonusApproval ? "пересчитана" : "подтверждена";
      await logActivity(req,{...event,
        summary:"Финансы · Премия с продаж "+verb+" · "+subject+" · "+money(approve ? amount : row.salesBonus),
        diff:{
          bonus:{label:"Премия",kind:"money",from:row.salesBonus,to:amount},
          total:{label:"К выплате",kind:"money",from:row.salary+row.salesBonus,to:row.salary+amount},
          deals:{label:"Основание",kind:"text",from:null,to:manager.name+" · "+basis.map(d =>
            "№"+d.id+" "+d.name+" · "+money(d.price)+" → "+money(d.amount)).join(", ")},
        },meta:{personId:row.personId,managerId:manager.id,dealIds:basis.map(d=>d.id)},
      },tx);
    });
    if (error) return reply.code(409).send({error:"bonus_conflict",message:error});
    return {ok:true};
  });
}
