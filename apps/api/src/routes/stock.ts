import type { FastifyInstance } from "fastify";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import { requireRole } from "../auth/plugin.js";

import { logActivity } from "../services/activityLog.js";

const skuKey = (sku: string) => sku.normalize("NFKC").toLowerCase().replace(/\s/g, "");
const identity = z.object({
  name: z.string().trim().min(1).max(120),
  sku: z.string().trim().min(1).max(64),
}).strict();
const editBody = identity.extend({
  part: z.number().int().positive().max(2147483647),
  previous: identity,
});

const common = {
  token: z.string().uuid(),
  amount: z.number().int().positive().max(100000),
};
const body = z.discriminatedUnion("kind", [
  z
    .object({
      ...common,
      kind: z.literal("create"),
      name: z.string().trim().min(1).max(120),
      sku: z.string().trim().min(1).max(64),
    })
    .strict(),
  z
    .object({
      ...common,
      kind: z.enum(["receive", "issue", "return"]),
      part: z.number().int().positive().max(2147483647),
    })
    .strict(),
]);

export async function stockRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireRole("director", "mechanic"));
  app.get("/", async (req) => {
    const { userId, role } = req.user;
    const scope = role === "mechanic" ? sql`m.actor = ${userId}` : sql`true`;
    return db.transaction(async (tx) => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`);
      const items = await tx.execute(sql`
        SELECT p.id,p.sku,p.name,p.quantity,coalesce(o.held,0)::int AS held
        FROM stock_parts p LEFT JOIN (
          SELECT part,sum(CASE WHEN kind='issue' THEN amount ELSE -amount END) held
          FROM stock_moves WHERE actor=${userId} AND kind IN ('issue','return') GROUP BY part
        ) o ON p.id=o.part ORDER BY p.id DESC`);
      const history = await tx.execute(sql`
        SELECT m.id,m.created_at,m.kind,m.amount,m.balance,p.name,p.sku,u.name AS employee
        FROM stock_moves m JOIN stock_parts p ON m.part=p.id JOIN users u ON u.id=m.actor
        WHERE ${scope} ORDER BY m.id DESC LIMIT 100`);
      return { items, history };
    });
  });
  app.post("/edit", { preHandler: requireRole("director") }, async (req, reply) => {
    // Compare only the editable fields. A concurrent receipt must not be lost.
    const parsed = editBody.safeParse(req.body);
    if (!parsed.success)
      return reply.code(400).send({ message: "Проверьте название и код товара" });
    const { part, name, sku, previous } = parsed.data;
    try {
      const error = await db.transaction(async (tx) => {
        const [row] = await tx.execute(sql`
          SELECT name, sku FROM stock_parts WHERE id = ${part} FOR UPDATE`);
        if (!row) return "Товар не найден";
        if (row.name === name && row.sku === sku) return null;
        if (row.name !== previous.name || row.sku !== previous.sku)
          return "Карточка изменилась. Откройте товар заново и проверьте данные";
        await tx.execute(sql`UPDATE stock_parts SET name = ${name}, sku = ${sku},
          sku_key = ${skuKey(sku)} WHERE id = ${part}`);
        await logActivity(req, {
          entity: "stock_part", entityId: part, action: "updated",
          summary: `Изменена карточка запчасти «${name}»`,
          diff: {
            name: { label: "Название", kind: "text", from: row.name, to: name },
            sku: { label: "Артикул или штрихкод", kind: "text", from: row.sku, to: sku },
          },
        }, tx);
        return null;
      });
      if (error) return reply.code(409).send({ message: error });
      return { ok: true };
    } catch (error) {
      // The unique constraint also covers two simultaneous edits and create vs edit.
      const cause = (error as { cause?: unknown })?.cause ?? error;
      if ((cause as { code?: string })?.code === "23505")
        return reply.code(409).send({ message: "Этот код уже используется другим товаром" });
      throw error;
    }
  });

  app.post("/", async (req, reply) => {
    const parsed = body.safeParse(req.body);
    if (!parsed.success)
      return reply.code(400).send({ message: "Проверьте поля и количество" });
    const input = parsed.data;
    const { userId, role } = req.user;
    const { kind, token, amount } = input;
    if (role === "mechanic" && (kind === "create" || kind === "receive"))
      return reply.code(403).send({ message: "Приёмка доступна директору" });
    const payload = JSON.stringify(input);
    const error = await db.transaction(async (tx) => {
      // Повтор после обрыва связи ждёт исходную транзакцию.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${userId + ":" + token},0))`,
      );
      const [old] =
        await tx.execute(sql`SELECT payload=${payload}::jsonb AS same
        FROM stock_moves WHERE actor=${userId} AND token=${token}`);
      if (old)
        return old.same
          ? null
          : "Этот запрос уже выполнен с другими параметрами";
      let part: number, balance: number;
      if (input.kind === "create") {
        const [row] =
          await tx.execute(sql`INSERT INTO stock_parts(name,sku,sku_key,quantity)
          VALUES (${input.name},${input.sku},${skuKey(input.sku)},${amount})
          ON CONFLICT (sku_key) DO NOTHING RETURNING id`);
        if (!row) return "Такой артикул уже есть. Используйте приёмку";
        part = Number(row.id);
        balance = amount;
      } else {
        part = input.part;
        const [row] = await tx.execute(
          sql`SELECT quantity FROM stock_parts WHERE id=${part} FOR UPDATE`,
        );
        if (!row) return "Деталь не найдена";
        balance = Number(row.quantity) + (kind === "issue" ? -amount : amount);
        if (balance < 0 || balance > 1000000000)
          return "Проверьте остаток и количество";
        if (kind === "return") {
          const [own] =
            await tx.execute(sql`SELECT coalesce(sum(CASE WHEN kind='issue' THEN amount ELSE -amount END),0) held
            FROM stock_moves WHERE part=${part} AND actor=${userId} AND kind IN ('issue','return')`);
          if (Number(own?.held) < amount)
            return "Можно вернуть только выданное вам количество";
        }
        await tx.execute(
          sql`UPDATE stock_parts SET quantity=${balance} WHERE id=${part}`,
        );
      }
      await tx.execute(sql`INSERT INTO stock_moves(actor,token,payload,part,kind,amount,balance)
        VALUES (${userId},${token},${payload}::jsonb,${part},${kind},${amount},${balance})`);
      return null;
    });
    if (error) return reply.code(409).send({ message: error });
    return { ok: true };
  });
}
