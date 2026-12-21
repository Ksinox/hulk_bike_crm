import { operations, walletKey } from "../services/clientWallet.js";
/**
 * v0.4.1 — глобальные настройки приложения.
 *
 * Сейчас используется одно: day-of-month начала расчётного периода
 * (15 по умолчанию). UI настраивает в /settings, фронт читает значение
 * через useAppSettings и пересчитывает все KPI/отчёты.
 *
 * Доступ:
 *  - GET   /api/app-settings — читать может любой авторизованный,
 *          т.к. от настроек зависит UI всех ролей.
 *  - PUT   /api/app-settings/:key — править могут только director / creator.
 */
import type { FastifyInstance } from "fastify";
import { planTerm, termImpact } from "../services/depositTerms.js";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import { appSettings } from "../db/schema.js";
import { requireRole } from "../auth/plugin.js";
import { CONTACTS_KEY, RentalContactsSchema } from "../services/rentalContacts.js";
import { logActivity } from "../services/activityLog.js";

/**
 * 22.10 (обходы ключа директора): общий PUT писал ЛЮБОЙ ключ — в том числе
 * `director_key_hash` (подставить свой ключ = снять защиту целиком) и
 * `buyout_markups` (у наценок свой путь с ключом). А GET отдавал хэш ключа
 * любому вошедшему. Теперь служебное не читается, а писать через общий PUT
 * можно только то, что настраивается на экране «Настройки».
 */
const HIDDEN_KEYS = new Set([
  "director_key_hash",
  // 22.10: секрет меняющегося кода — кто его прочитает, тот сам считает коды.
  "director_totp_secret",
  "director_totp_used_step",
]);
const hidden = (key: string) => HIDDEN_KEYS.has(key) || key.startsWith("finance-layout:");
const WRITABLE_KEYS = new Set(["work_hours_start", "work_hours_end", "return_reasons", "breakdown_reasons"]);

export async function appSettingsRoutes(app: FastifyInstance) {
  app.get("/", async () => {
    const rows = await db.select().from(appSettings);
    return { items: rows.filter((r) => !hidden(r.key)) };
  });

  app.get<{ Params: { key: string } }>("/:key", async (req, reply) => {
    if (hidden(req.params.key)) return reply.code(404).send({ error: "not found" });
    const [row] = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, req.params.key));
    if (!row) return reply.code(404).send({ error: "not found" });
    return row;
  });

  // Общий PUT допускает администратора. Контакты меняет только директор или создатель.
  const termInput=z.object({
    days:z.number().int().min(1).max(3650),
    expectedDays:z.number().int().min(1).max(3650).optional(),
    scope:z.enum(["future","active"]).default("future"),
    token:z.string().optional(), confirmExpiry:z.boolean().optional(),
  }).strict();
  const director={preHandler:requireRole("director")};
  app.post("/surplus-days/preview",director,async(req,reply)=>{
    const body=termInput.safeParse(req.body);
    if(!body.success)return reply.code(400).send({error:"validation"});
    return db.transaction(async tx=>{
      const [old]=await tx.select().from(appSettings).where(eq(appSettings.key,"surplus_days"));
      const days=body.data.days;
      return termImpact(await planTerm(tx,days),Number(old?.value??7),days);
    });
  });
  app.put("/surplus-days",director, async(req,reply)=>{
    const body=termInput.safeParse(req.body);
    if(!body.success)return reply.code(400).send({error:"validation"});
    const key="surplus_days", {days,scope,token,expectedDays,confirmExpiry}=body.data;
    const value=String(days);
    const result=await db.transaction(async tx=>{
      await tx.execute(sql`SELECT pg_advisory_xact_lock(81237, 1)`);
      const [old]=await tx.select().from(appSettings).where(eq(appSettings.key,key));
      const current=Number(old?.value??7);
      if(expectedDays!==undefined && current!==expectedDays)return null;
      const changes=scope==="active"?await planTerm(tx,days,true):[];
      const impact=termImpact(changes,current,days);
      if(scope==="active"&&(token!==impact.token||(impact.immediate>0&&!confirmExpiry)))return null;
      if(changes.length){
        await tx.execute(sql`UPDATE wallet_surplus SET expires_at=credited_at+${days}*interval '24 hours'
          WHERE id IN (${sql.join(changes.map(r=>sql`${r.id}`),sql`,`)})`);
      }
      const set={value,updatedByUserId:req.user.userId,updatedAt:new Date()};
      await tx.insert(appSettings).values({key,...set}).onConflictDoUpdate({target:appSettings.key,set});
      await logActivity(req,{entity:"user",action:"settings_changed",
        summary:"Срок депозита · "+current+" → "+days+" дн. · "+
          (scope==="future"?"только новые пополнения":"пересчитано пополнений: "+changes.length+" · истекает сразу "+impact.immediate+" ₽"),
        meta:{key,value,current,scope,changes,immediate:impact.immediate}},tx);
      return {value,scope,count:changes.length};
    });
    if(!result)return reply.code(409).send({error:"changed",message:"Срок или остатки изменились. Проверьте расчёт ещё раз."});
    return result;
  });

  app.put("/deposit-topup",director,async(req,reply)=>{
    const input=z.object({enabled:z.boolean()}).strict().safeParse(req.body);
    if(!input.success)return reply.code(400).send({error:"validation"});
    const key="deposit_topup",value=String(input.data.enabled);
    return db.transaction(async tx=>{
      const set={value,updatedByUserId:req.user.userId,updatedAt:new Date()};
      await tx.insert(appSettings).values({key,...set}).onConflictDoUpdate({target:appSettings.key,set});
      await logActivity(req,{entity:"user",action:"settings_changed",
        summary:"Пополнение депозита вручную "+(input.data.enabled?"включено":"отключено"),meta:{key,value}},tx);
      return {value};
    });
  });

  app.put("/client-wallet", { preHandler:requireRole("director") }, async(req,reply)=>{
    const body=z.object({operation:z.string(),enabled:z.boolean()}).safeParse(req.body);
    if(!body.success || !Object.hasOwn(operations,body.data.operation)) return reply.code(400).send({error:"validation"});
    const {operation,enabled}=body.data;
    const value=await db.transaction(async tx=>{
      await tx.insert(appSettings).values({key:walletKey,value:"{}"}).onConflictDoNothing();
      const [old]=await tx.select().from(appSettings).where(eq(appSettings.key,walletKey)).for("update");
      const value=JSON.stringify({...JSON.parse(old!.value),[operation]:enabled});
      await tx.update(appSettings).set({value,updatedByUserId:req.user.userId,updatedAt:new Date()}).where(eq(appSettings.key,walletKey));
      await logActivity(req,{entity:"user",action:"settings_changed",
        summary:"Оплата с депозита · "+operations[operation as keyof typeof operations]+(enabled?" разрешена":" отключена"),
        meta:{operation,enabled}},tx);
      return value;
    });
    return {value};
  });

  app.put("/rental-contacts", { preHandler: requireRole("director") }, async (req, reply) => {
    const parsed = RentalContactsSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({
      error: "validation", field: parsed.error.issues[0]?.path[0],
    });
    const data = {
      value: JSON.stringify(parsed.data),
      updatedByUserId: req.user.userId,
      updatedAt: new Date(),
    };
    await db.insert(appSettings).values({ key: CONTACTS_KEY, ...data })
      .onConflictDoUpdate({ target: appSettings.key, set: data });
    await logActivity(req, {
      entity: "user", action: "settings_changed",
      summary: "Обновлены контакты администратора и общего чата в анкете аренды",
    });
    return parsed.data;
  });

  app.put<{ Params: { key: string }; Body: { value: string } }>(
    "/:key",
    async (req, reply) => {
      // v0.4.22: разрешаем admin менять настройки наравне с
      // director/creator. На UI они один блок «настройки»
      // и логика для оператора одинаковая.
      const allowed = ["director", "creator", "admin"] as const;
      if (!allowed.includes(req.user?.role as never)) {
        return reply.code(403).send({ error: "forbidden" });
      }
      if (!WRITABLE_KEYS.has(req.params.key)) {
        return reply.code(403).send({
          error: "protected_setting",
          message: "Эта настройка меняется только своим разделом (с ключом директора).",
        });
      }
      const Body = z.object({ value: z.string().min(1).max(2000) });
      const parsed = Body.safeParse(req.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: "validation", issues: parsed.error.issues });
      }
      // upsert
      const userId = req.user.userId ?? null;
      const [existing] = await db
        .select()
        .from(appSettings)
        .where(eq(appSettings.key, req.params.key));
      if (existing) {
        await db
          .update(appSettings)
          .set({
            value: parsed.data.value,
            updatedByUserId: userId,
          })
          .where(eq(appSettings.key, req.params.key));
      } else {
        await db.insert(appSettings).values({
          key: req.params.key,
          value: parsed.data.value,
          updatedByUserId: userId,
        });
      }
      await logActivity(req, {
        entity: "user",
        action: "settings_changed",
        summary: `Настройка ${req.params.key} = ${parsed.data.value}`,
      });
      return { key: req.params.key, value: parsed.data.value };
    },
  );
}
