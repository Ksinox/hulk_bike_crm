import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db/index.js";
import { fittingDesigns as designs } from "../db/schema.js";

const zone = z.enum(["Number","Face","Word","StripeL","StripeR","Cowl","MirrorL","MirrorR","Left","Right","LowerL","LowerR","Rear","RailL","RailR"]);
const symbol = z.enum(["face","team","word","stamp","signature","reverse","number","lockup","label","night"]);
const layer = z.object({
  wrap: z.number().int().min(0).max(11).optional(),
  key: symbol.optional(),
  size: z.number().min(5).max(300),
  x: z.number().min(-100).max(100),
  y: z.number().min(-100).max(100),
  angle: z.number().min(-180).max(180),
}).strict().refine(v => (v.wrap == null) !== (v.key == null));
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const layout = z.object({
  paint: color, accent: color,
  number: z.string().regex(/^\d{1,4}$/),
  art: z.record(zone, layer), under: z.record(zone, layer),
}).strict();
const body = z.object({
  title: z.string().trim().min(1).max(64),
  config: layout,
  thumb: z.string().max(110000).regex(/^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/),
}).strict();
const params = z.object({ id: z.string().uuid() });
const missing = { message: "Макет не найден или ссылка отключена" };
const fields = { id: designs.id, title: designs.title, config: designs.config, thumb: designs.thumb, token: designs.token, createdAt: designs.createdAt };

export async function fittingRoutes(app: FastifyInstance) {
  app.addHook("onRequest", async (_, reply) => { reply.header("Cache-Control", "private, no-store"); });
  app.get("/", async (req) => db.select(fields).from(designs)
    .where(eq(designs.owner,req.user.userId)).orderBy(desc(designs.createdAt)));
  app.post("/", { bodyLimit: 135000, config: { rateLimit: {max: 30, timeWindow: "1 minute"} } }, async (req,reply) => {
    const data = body.safeParse(req.body);
    if (!data.success) return reply.code(400).send({ message: "Проверьте название и выберите только встроенные макеты" });
    const [saved] = await db.insert(designs).values({ ...data.data, owner: req.user.userId, id: randomUUID() }).returning(fields);
    return reply.code(201).send(saved);
  });
  app.patch("/:id", async (req, reply) => {
    const p = params.safeParse(req.params);
    const parsed = z.object({ shared: z.boolean() }).strict().safeParse(req.body);
    if (!p.success || !parsed.success) return reply.code(400).send({ message: "Неверные параметры" });
    const [row] = await db.update(designs).set({
      token: parsed.data.shared ? sql`coalesce(${designs.token}, ${randomUUID()})` : null,
    }).where(and(eq(designs.id,p.data.id),eq(designs.owner,req.user.userId))).returning(fields);
    return row ?? reply.code(404).send(missing);
  });
  app.delete("/:id", async (req,reply) => {
    const p = params.safeParse(req.params);
    if (!p.success) return reply.code(404).send(missing);
    const [row] = await db.delete(designs).where(and(eq(designs.owner,req.user.userId),eq(designs.id,p.data.id))).returning({id:designs.id});
    if (!row) return reply.code(404).send(missing);
    return reply.code(204).send();
  });
}

export async function publicFitting(app: FastifyInstance) {
  app.get("/:id", { config: {rateLimit:{max:90,timeWindow:"1 minute"}} }, async(req,reply)=>{
    reply.header("Cache-Control","no-store").header("X-Robots-Tag","noindex, nofollow");
    const p=params.safeParse(req.params);
    if (!p.success) return reply.code(404).send(missing);
    const [row]=await db.select({ title:designs.title, config:designs.config })
      .from(designs).where(eq(designs.token,p.data.id)).limit(1);
    return row ?? reply.code(404).send(missing);
  });
}
