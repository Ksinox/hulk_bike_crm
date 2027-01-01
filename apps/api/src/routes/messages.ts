import type { FastifyInstance } from "fastify";
import type { TransactionSql } from "postgres";
import { z } from "zod";
import { client as db } from "../db/index.js";
import { isFullAccessRole } from "../auth/permissions.js";
import { registerInbox } from "../communications/routes.js";
import {
  AvitoBridge,
  ChannelBridge,
  channelNames,
  Issue,
  slotSchema,
} from "../communications/provider.js";
import type { Host, Thread } from "../communications/engine.js";

// Установка CRM обслуживает одну организацию и одну БД.
const org = process.env.MESSAGES_ORG || "local";
const id = z.number().int().positive();
const commands = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("client"),
    id: id.optional(),
    phone: z.string().trim().max(25).optional(),
  }),
  z.object({ type: z.literal("deal"), id: id.optional() }),
  z.object({ type: z.literal("rental"), id }),
  z.object({
    type: z.literal("task"),
    title: z.string().trim().min(1).max(200),
    due: z.string().datetime(),
  }),
]);
async function contact(
  tx: TransactionSql,
  t: Thread,
  existing?: number,
  phone = "",
) {
  if (t.client_id) return;
  if (t.person) {
    await tx`select pg_advisory_xact_lock(hashtext(${org + ":" + t.provider + ":" + t.person}))`;
    const [linked] =
      await tx`select t.client_id from msg_threads t join msg_accounts a on a.id=t.account join clients c on c.id=t.client_id
 where a.org=${org} and a.provider=${t.provider} and t.person=${t.person} limit 1`;
    if (linked && existing && existing !== linked.client_id)
      throw new Issue("Этот профиль уже связан с другим клиентом.", 409);
    existing = linked?.client_id ?? existing;
  }
  if (!existing && phone) {
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 10 || digits.length > 15)
      throw new Issue("Проверьте номер телефона.");
    await tx`select pg_advisory_xact_lock(hashtext(${digits.slice(-10)}))`;
    const matches =
      await tx`select id from clients where right(regexp_replace(phone,'[^0-9]','','g'),10)=${digits.slice(-10)} limit 2`;
    if (matches.length)
      throw new Issue(
        "Такой телефон уже есть. Найдите клиента и привяжите его.",
        409,
      );
  }
  if (!existing && !t.person && !phone)
    throw new Issue("Укажите телефон для проверки совпадений.");
  const [c] = existing
    ? await tx`select id from clients where id=${existing}`
    : await tx`insert into clients(name,phone,source,comment) values(${t.name},${phone},${t.provider === "avito" ? "avito" : "other"},${t.item.title ?? channelNames[t.provider]}) returning id`;
  if (!c) throw new Issue("Клиент не найден.");
  t.client_id = Number(c.id);
  await tx`update msg_threads set client_id=${t.client_id} where id=${t.id}`;
}
async function sale(
  tx: TransactionSql,
  t: Thread,
  creator: number | null,
  existing?: number,
) {
  if (t.deal_id) return;
  if (!t.client_id) throw new Issue("Сначала привяжите клиента.");
  await tx`select id from clients where id=${t.client_id} for update`;
  const comment = channelNames[t.provider] + " · " + (t.item.title || t.remote);
  const [draft] = existing
    ? []
    : await tx`select id from sale_deals where client_id=${t.client_id} and status='draft' and comment=${comment} limit 1`;
  const [d] = existing
    ? await tx`select id from sale_deals where client_id=${t.client_id} and id=${existing}`
    : draft
      ? [draft]
      : await tx`insert into sale_deals(client_id,created_by_user_id,comment,manager_id)
 values(${t.client_id},${creator},${comment},(select id from sale_managers where active and user_id=${t.assignee} limit 1)) returning id`;
  if (!d) throw new Issue("Сделка не принадлежит клиенту.");
  await tx`update msg_threads set deal_id=${d.id} where id=${t.id}`;
}
const host: Host = {
  async clientPhones(actor, id) {
    if (actor.org !== org) return null;
    const [c] = await db`select phone,extra_phone from clients where id=${id}`;
    return c ? [c.phone, c.extra_phone] : null;
  },
  actor(req) {
    const { userId, role } = req.user;
    if (!isFullAccessRole(role) && role !== "admin")
      throw new Issue("Нет доступа к переписке.", 403);
    return { org, id: userId, manage: isFullAccessRole(role) };
  },
  async people() {
    return db`select id::int,name,role in ('director','creator') as manage from users where active and role in ('creator','director','admin') order by name`;
  },
  async first(tx, _, t, rules) {
    if (!t.person || (!rules.autoClient && !rules.autoDeal && !rules.autoTask))
      return;
    await contact(tx, t);
    if (rules.autoDeal && rules.pipeline === "Продажа") await sale(tx, t, null);
    if (rules.autoTask)
      await tx`insert into rental_tasks(client_id,title,due_at) values(${t.client_id},${"Ответить в " + channelNames[t.provider] + " · " + t.name},now()+interval '1 hour')`;
  },
  async context(_, t, q) {
    if (!t.client_id)
      return {
        clients:
          q.length >= 2
            ? await db`select id::int,name,phone from clients where name ilike ${"%" + q + "%"} or phone ilike ${"%" + q + "%"} order by name limit 15`
            : [],
      };
    const [client] =
      await db`select id::int,name,phone from clients where id=${t.client_id}`;
    const deals =
      await db`select id::int,status,price from sale_deals where client_id=${t.client_id} order by id desc`;
    const rentals =
      await db`select id::int,status from rentals where client_id=${t.client_id} order by id desc`;
    const tasks =
      await db`select id::int,title,due_at,done from rental_tasks where client_id=${t.client_id} order by done,due_at limit 20`;
    return { client, deals, rentals, tasks };
  },
  async action(tx, u, t, data) {
    const d = commands.parse(data);
    if (d.type === "client") return contact(tx, t, d.id, d.phone);
    if (!t.client_id) throw new Issue("Привяжите клиента.");
    if (d.type === "deal") return sale(tx, t, u.id, d.id);
    if (d.type === "rental") {
      const [r] =
        await tx`select id from rentals where id=${d.id} and client_id=${t.client_id}`;
      if (!r) throw new Issue("Аренда не принадлежит клиенту.");
      await tx`update msg_threads set rental_id=${d.id} where id=${t.id}`;
    } else
      await tx`insert into rental_tasks(client_id,rental_id,title,due_at) values(${t.client_id},${t.rental_id},${d.title},${d.due})`;
  },
};
export async function messagesRoutes(app: FastifyInstance) {
  let slots = [];
  try {
    slots = slotSchema
      .array()
      .parse(JSON.parse(process.env.MESSAGES_SOURCES || "[]"));
  } catch {
    throw new Error("Проверьте формат MESSAGES_SOURCES");
  }
  await registerInbox(app, {
    db,
    org,
    slots,
    host,
    provider: new AvitoBridge(),
    additionalProviders: [
      new ChannelBridge("telegram"),
      new ChannelBridge("max"),
      new ChannelBridge("whatsapp"),
    ],
  });
}
