import type { FastifyInstance } from "fastify";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import { noteStickers, rentals } from "../db/schema.js";
import { placement, moveSticker } from "../services/stickerPlacement.js";
import { logActivity } from "../services/activityLog.js";

/* ============================================================
 * Стикеры-заметки (v0.8.12).
 *
 * Маршруты под префиксом /api/stickers:
 *   GET    /?entity=rental&entityId=12[&includeDismissed=1]
 *   POST   /                 — создать стикер
 *   POST   /:id/dismiss      — снять стикер (мягко, остаётся для истории)
 *
 * entity: 'rental' | 'client'. kind: 'note' | 'contact'.
 * Каждое создание/снятие пишется в журнал действий (на ту же сущность),
 * чтобы аудитор видел кто/когда/что написал.
 * ============================================================ */

const ENTITIES = ["rental", "client", "scooter"] as const;
const KINDS = ["note", "contact", "parking"] as const;

const CreateBody = z
  .object({
    entity: z.enum(ENTITIES),
    entityId: z.number().int().positive(),
    kind: z.enum(KINDS).optional().default("note"),
    text: z.string().trim().min(1).max(2000),
    placement: placement.optional(),
    color: z.string().trim().max(24).optional().default("yellow"),
  })
  .strict();

const ListQuery = z.object({
  entity: z.enum(ENTITIES),
  // entityId необязателен: без него возвращаем ВСЕ стикеры этого типа за один
  // запрос (bulk — для мини-стикеров в списке аренд, без N+1 на строку).
  entityId: z.coerce.number().int().positive().optional(),
  includeDismissed: z.coerce.boolean().optional(),
});

const kindWord = (kind: string) =>
  kind === "contact" ? "Комментарий по связи" : "Заметка";

export async function stickersRoutes(app: FastifyInstance) {
  // GET /api/stickers?entity=rental&entityId=12
  app.get("/", async (req, reply) => {
    const parsed = ListQuery.safeParse(req.query);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "validation", issues: parsed.error.issues });
    }
    const { entity, entityId, includeDismissed } = parsed.data;
    const where = and(
      eq(noteStickers.entity, entity),
      entityId != null ? eq(noteStickers.entityId, entityId) : undefined,
      includeDismissed ? undefined : isNull(noteStickers.dismissedAt),
    );
    const rows = await db
      .select()
      .from(noteStickers)
      .where(where)
      .orderBy(desc(noteStickers.createdAt));
    return rows;
  });

  // POST /api/stickers
  app.post("/", async (req, reply) => {
    const parsed = CreateBody.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "validation", issues: parsed.error.issues });
    }
    const { entity, entityId, kind, text, color } = parsed.data;
    if (parsed.data.placement && entity !== "client") {
      return reply.code(400).send({ error: "Размещение доступно в карточке клиента" });
    }
    const [row] = await db
      .insert(noteStickers)
      .values({
        entity,
        entityId,
        kind,
        text,
        color,
        placement: parsed.data.placement,
        createdByUserId: req.user?.userId ?? null,
        createdByName: req.user?.login ?? null,
      })
      .returning();

    await logActivity(req, {
      entity,
      entityId,
      action: "note_added",
      summary: `${kindWord(kind)} добавлена: «${text}»`,
      meta: { kind, text },
    });

    // 22.10 (заказчик): заметка в аренде чаще про клиента — копия уходит в
    // «Заметки» клиента и остаётся там, даже если в аренде её открепят или
    // удалят. Паркинг — служебный стикер аренды, его не копируем.
    if (entity === "rental" && row && (kind === "note" || kind === "contact")) {
      const [r] = await db
        .select({ clientId: rentals.clientId })
        .from(rentals)
        .where(eq(rentals.id, entityId));
      if (r?.clientId) {
        await db.insert(noteStickers).values({
          entity: "client",
          entityId: r.clientId,
          kind,
          text,
          color,
          createdByUserId: req.user?.userId ?? null,
          createdByName: req.user?.login ?? null,
          sourceStickerId: row.id,
          sourceRentalId: entityId,
        });
        await logActivity(req, {
          entity: "client",
          entityId: r.clientId,
          action: "note_added",
          summary: `${kindWord(kind)} из аренды #${String(entityId).padStart(4, "0")}: «${text}»`,
          meta: { kind, text, rentalId: entityId },
        });
      }
    }
    return reply.code(201).send(row);
  });

  app.patch<{ Params: { id: string } }>("/:id/placement", async (req,reply) => {
    const id = Number(req.params.id);
    const parsed = moveSticker.safeParse(req.body);
    if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) {
      return reply.code(400).send({ error:"Неверные координаты стикера" });
    }
    const { clientId, placement } = parsed.data;
    const [row] = await db.update(noteStickers).set({ placement }).where(and(
      eq(noteStickers.id,id),eq(noteStickers.entity,"client"),eq(noteStickers.entityId,clientId),
      isNull(noteStickers.dismissedAt),
    )).returning();
    if (!row) return reply.code(404).send({ error:"Стикер не найден или уже снят" });
    await logActivity(req,{
      entity:"client",entityId:clientId,action:"note_moved",
      summary:(placement ? "Стикер перемещён" : "Стикер возвращён в список") + " · «" + row.text + "»",
      meta:{ stickerId:id,placement,text:row.text },
    });
    return row;
  });

  // POST /api/stickers/:id/dismiss — мягкое снятие
  app.post<{ Params: { id: string } }>("/:id/dismiss", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const [row] = await db
      .update(noteStickers)
      .set({
        dismissedAt: new Date(),
        dismissedByName: req.user?.login ?? null,
      })
      .where(and(eq(noteStickers.id, id), isNull(noteStickers.dismissedAt)))
      .returning();
    if (!row) return reply.code(404).send({ error: "not found" });

    await logActivity(req, {
      entity: row.entity as (typeof ENTITIES)[number],
      entityId: row.entityId,
      action: "note_unpinned",
      summary: `${kindWord(row.kind)} откреплена: «${row.text}»`,
      meta: { kind: row.kind, text: row.text },
    });
    return row;
  });

  // POST /api/stickers/:id/pin — подкрепить обратно (dismissedAt=null).
  app.post<{ Params: { id: string } }>("/:id/pin", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const [row] = await db
      .update(noteStickers)
      .set({ dismissedAt: null, dismissedByName: null })
      .where(eq(noteStickers.id, id))
      .returning();
    if (!row) return reply.code(404).send({ error: "not found" });

    await logActivity(req, {
      entity: row.entity as (typeof ENTITIES)[number],
      entityId: row.entityId,
      action: "note_pinned",
      summary: `${kindWord(row.kind)} снова прикреплена: «${row.text}»`,
      meta: { kind: row.kind, text: row.text },
    });
    return row;
  });

  // DELETE /api/stickers/:id — полное удаление (из раздела «Заметки»).
  // Аудит остаётся в журнале (note_deleted), сама запись удаляется.
  app.delete<{ Params: { id: string } }>("/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: "bad id" });
    const [row] = await db
      .delete(noteStickers)
      .where(eq(noteStickers.id, id))
      .returning();
    if (!row) return reply.code(404).send({ error: "not found" });

    await logActivity(req, {
      entity: row.entity as (typeof ENTITIES)[number],
      entityId: row.entityId,
      action: "note_deleted",
      summary: `${kindWord(row.kind)} удалена: «${row.text}»`,
      meta: { kind: row.kind, text: row.text },
    });
    return { ok: true };
  });
}
