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
import { eq } from "drizzle-orm";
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
const WRITABLE_KEYS = new Set(["work_hours_start", "work_hours_end", "return_reasons", "breakdown_reasons"]);

export async function appSettingsRoutes(app: FastifyInstance) {
  app.get("/", async () => {
    const rows = await db.select().from(appSettings);
    return { items: rows.filter((r) => !HIDDEN_KEYS.has(r.key)) };
  });

  app.get<{ Params: { key: string } }>("/:key", async (req, reply) => {
    if (HIDDEN_KEYS.has(req.params.key)) return reply.code(404).send({ error: "not found" });
    const [row] = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, req.params.key));
    if (!row) return reply.code(404).send({ error: "not found" });
    return row;
  });

  // Общий PUT допускает администратора. Контакты меняет только директор или создатель.
  app.put("/surplus-days", {preHandler:requireRole("director")}, async(req,reply)=>{
    const body=z.object({days:z.number().int().min(1).max(3650)}).strict().safeParse(req.body);
    if(!body.success)return reply.code(400).send({error:"validation"});
    const key="surplus_days", value=String(body.data.days);
    await db.transaction(async tx=>{
      const set={value,updatedByUserId:req.user.userId,updatedAt:new Date()};
      await tx.insert(appSettings).values({key,...set}).onConflictDoUpdate({target:appSettings.key,set});
      await logActivity(req,{entity:"user",action:"settings_changed",
        summary:"Срок новых излишков на депозите · "+value+" дн.",meta:{key,value}},tx);
    });
    return {value};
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
