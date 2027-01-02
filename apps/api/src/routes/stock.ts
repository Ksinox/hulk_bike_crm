import { registerDeletions } from "./stockDeletion.js";
import { registerTasks } from "./stockTasks.js";
import { dispatch, registerWorkshop, waitingQuantity } from "./stockWorkshop.js";
import { archiveReview } from "./stockArchive.js";
import { registerDesk } from "./stockDesk.js";
import type { FastifyInstance } from "fastify";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import { requireRole } from "../auth/plugin.js";

import { logActivity } from "../services/activityLog.js";

import sharp from "sharp";
import { createHash, randomUUID } from "node:crypto";

const placement = z.object({
  location:z.number().int().positive().max(2147483647),
  shelf:z.string().trim().max(240),
  category:z.string().trim().min(1).max(120),
  previous:z.object({shelf:z.string(),category:z.string()}).strict().optional(),
  newGroup:z.object({request:z.boolean(),photo:z.string().max(500000).regex(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/).optional()}).strict().optional(),
}).strict();

// Тот же справочник и тот же индекс по ID, что в stockDesk. Сначала берём
// блокировки в порядке /desk, затем сверяем только поля открытой карточки.
async function putPlacement(tx:StockTransaction, part:number, input:z.infer<typeof placement>, create:boolean) {
  const [place]=await tx.execute(sql`SELECT id FROM stock_locations WHERE id=${input.location}`);
  if(!place)throw new PlacementError("Склад не найден");
  const [row]=await tx.execute(sql`SELECT body,(SELECT count(*)::int FROM stock_parts WHERE id<${part}) AS pos
    FROM stock_desk WHERE singleton FOR UPDATE`);
  if(!row)throw new PlacementError("Справочник недоступен");
  const data=row.body as Record<string,any>, i=Number(row.pos);
  const items=data.extras ??= [];
  const groups:string[]=data.groups ??= ["Без группы"];
  while(items.length<=i)items.push({});
  const p=items[i] ??= {};
  const main=input.location===1;
  const before=String((main?p.place:p.shelves?.[input.location])??"");
  const group=String(p.cat??"Без группы");
  if(!create&&(input.previous?.shelf!==before||input.previous.category!==group))
    throw new PlacementError("Группа или ячейка изменилась. Откройте карточку заново");
  if(input.newGroup){
    const c=input.category;
    if(["constructor","prototype","__proto__"].includes(c)||groups.some(g=>skuKey(g)===skuKey(c)))
      throw new PlacementError("Такая группа уже есть или имя недоступно");
    const info=data.folderInfo??={};
    if(Object.hasOwn(info,c))throw new PlacementError("Обновите список групп");
    if(input.newGroup.photo){
      try{
        const metadata=await sharp(Buffer.from(input.newGroup.photo.split(",")[1]!,"base64"),{limitInputPixels:512*512}).metadata();
        if(metadata.format!=="png"||metadata.width>512||metadata.height>512)throw Error();
      }catch{throw new PlacementError("Проверьте PNG группы");}
    }
    groups.push(c);
    info[c]={name:c,code:"",color:"#2054f4",all:true,stores:[],parent:"",photo:input.newGroup.photo??"",artRequested:input.newGroup.request};
  }else if(input.category!==group&&!(groups.includes(input.category)||input.category==="Без группы"))
    throw new PlacementError("Группа изменилась. Обновите список");
  p.cat=input.category;
  if(main)p.place=input.shelf;
  else (p.shelves??={})[input.location]=input.shelf;
  await tx.execute(sql`UPDATE stock_desk SET body=${JSON.stringify(data)}::jsonb,revision=revision+1 WHERE singleton`);
}
class PlacementError extends Error {}

const details = z.object({
  placement: placement.optional(),
  description: z.string().trim().max(2000),
  supplier: z.string().min(1).max(128).nullable(),
  photo: z.string().max(800000).regex(/^[A-Za-z0-9+/]+={0,2}$/).nullable().optional(),
}).strict();

type StockTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function photoBytes(photo: string | null | undefined) {
  if (photo == null) return photo;
  const input = Buffer.from(photo, "base64");
  const image = sharp(input, { limitInputPixels: 4096 * 4096 });
  if ((await image.metadata()).format !== "jpeg") throw new Error("format");
  const buffer = await image.rotate().resize(1024, 1024, {fit:"inside", withoutEnlargement:true})
    .jpeg({quality:80}).toBuffer();
  if (buffer.length > 600000) throw new Error("size");
  return buffer;
}

async function setDetails(tx: StockTransaction, part: number, values: z.infer<typeof details>,
  photo: Buffer | null | undefined) {
  await tx.execute(sql`UPDATE stock_parts SET description=${values.description},
    supplier_ref=${values.supplier},detail_version=detail_version+1 WHERE id=${part}`);
  if (photo === null) await tx.execute(sql`DELETE FROM stock_part_photos WHERE part=${part}`);
  if (photo) await tx.execute(sql`
    INSERT INTO stock_part_photos(part,jpeg) VALUES (${part},decode(${photo.toString("base64")},'base64'))
    ON CONFLICT (part) DO UPDATE SET jpeg=excluded.jpeg`);
}


const skuKey = (sku: string) => sku.normalize("NFKC").toLowerCase().replace(/\s/g, "");
// Both identifiers share one lookup namespace. Serialise against desk saves and
// quick creates/edits before checking normalized codes, retaining the exact label.
async function duplicateCode(tx: StockTransaction, sku: string, barcode: string, part=0) {
  const keys = [skuKey(sku),skuKey(barcode)].filter(Boolean);
  if (!keys.length) return "Укажите артикул или штрихкод";
  const [existing] = await tx.execute(sql`SELECT archived_at FROM stock_parts
    WHERE id<>${part} AND sku_key IN (${keys[0]},${keys[1]??keys[0]})`);
  if(existing) return existing.archived_at ? "Код закреплён за архивным товаром" : "Такой артикул уже есть или код используется другим товаром";
  const aliases = await tx.execute(sql`SELECT code FROM stock_aliases WHERE part<>${part}`);
  if(aliases.some(a=>keys.includes(skuKey(String(a.code)))))return "Этот штрихкод уже используется другим товаром";
}
const identity = z.object({
  name: z.string().trim().min(1).max(120),
  sku: z.string().trim().max(64),
}).strict();
const editBody = identity.extend({
  barcode:z.string().trim().max(64).optional(),
  extra: details.extend({ version: z.number().int().nonnegative() }).optional(),
  part: z.number().int().positive().max(2147483647),
  previous: identity,
});

// The dashboard still reads its 100-row snapshot. Older movements use a stable
// descending cursor. A bigint sequence must never round-trip through Number.
const positiveId = z.string().regex(/^[1-9][0-9]{0,9}$/).refine(s => Number(s)<=2147483647);
const locationQuery = z.object({ location: positiveId.optional() }).strict();
const journalQuery = locationQuery.extend({
  before: z.string().regex(/^[1-9][0-9]{0,18}$/)
    .refine((s) => s.length < 19 || s <= "9223372036854775807").optional(),
  part: z.string().regex(/^[1-9][0-9]{0,9}$/)
    .refine((s) => Number(s) <= 2147483647).optional(),
  kind: z.enum(["create", "receive", "issue", "return", "transfer_out", "transfer_in", "workshop_out", "workshop_in", "doc_out", "doc_in"]).optional(),
  q: z.string().trim().max(120).optional(),
  from: z.string().datetime().optional(),
  until: z.string().datetime().optional(),
}).strict().refine(({ from, until }) =>
  !from || !until || Date.parse(from) < Date.parse(until),
);

const pageSize = 50;


const common = {
  location: z.number().int().positive().max(2147483647).optional(),
  token: z.string().uuid(),
  amount: z.number().int().positive().max(100000),
};
const body = z.discriminatedUnion("kind", [
  z.object({ ...common, kind: z.literal("transfer"),
    part: z.number().int().positive().max(2147483647),
    to: z.number().int().positive().max(2147483647) }).strict(),
  z
    .object({
      ...common,
      kind: z.literal("create"),
      barcode:z.string().trim().max(64).optional(),
      extra: details.optional(),
      name: z.string().trim().min(1).max(120),
      sku: z.string().trim().max(64),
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
  app.addHook("preHandler", requireRole("director", "mechanic", "admin"));
  // This is a scoped QA view. Never issue or replace a user's CRM session.
  const host = new URL(process.env.DATABASE_URL!).hostname;
  const preview = host === "hulk-postgres-preview-rk2fcv" ||
    (host === "127.0.0.1" && process.env.NODE_ENV === "development");
  const supervisors = new WeakMap<object, number>();
  const demo = async () => {
    const [account] = await db.execute(sql`SELECT id, name FROM users WHERE login='mechanic-demo'
       AND role='mechanic' AND active AND NOT must_change_password`);
    return account;
  };
  app.addHook("preHandler", async (req,reply) => {
    const mode = req.headers["x-stock-preview"];
    if (mode === undefined) return;
    const route=req.routeOptions.url||"";
    if(preview && mode==="admin-demo" && ["director","creator"].includes(req.user.role) && (
      req.method==="POST" && /^\/api\/stock\/?$/.test(route) && (req.body as {kind?:string})?.kind==="create" ||
      req.method==="GET" && /^\/api\/stock(?:\/?|\/(?:deletions|history|availability\/[^/]+|photo\/[^/]+|workshop|part-requests|tasks|tasks\/rentals\/:client|tasks\/:source\/:id\/detail|jobs))$/.test(route) ||
      req.method==="POST" && /^\/api\/stock(?:\/(?:deletions|basket|workshop\/(?:action|dispatch)|part-requests\/decision|tasks\/rental|tasks\/fleet\/:id\/work))\/?$/.test(route)
    )){
      supervisors.set(req,req.user.userId);
      req.user={...req.user,role:"admin"};
      return;
    }
    if (!preview || mode !== "mechanic-demo" ||
        (req.method==="GET"&&!/^\/api\/stock(?:\/?|\/(?:history|availability\/[^/]+|photo\/[^/]+|workshop|part-requests|tasks|tasks\/:source\/:id\/detail|jobs))$/.test(route)) ||
        !["director","creator"].includes(req.user.role) ||
        (req.method !== "GET" && !(req.method === "POST" && /^\/api\/stock(?:\/tasks\/take|\/part-requests|\/basket|\/workshop\/(?:action|dispatch))?\/?$/.test(req.routeOptions.url || ""))))
      return reply.code(403).send({message:"Режим недоступен"});
    const target = await demo();
    if (!target) return reply.code(403).send({message:"Тестовый механик недоступен"});
    supervisors.set(req,req.user.userId);
    req.user = {...req.user,userId:Number(target.id),login:"mechanic-demo",role:"mechanic"};
  });
  // Preview 2–4 pair mechanic issues with workshop_in and use /stock for returns.
  const batch=z.object({
    token:z.string().uuid(), location:z.number().int().positive().max(2147483647),
    job:z.number().int().positive().safe().optional(),memo:z.string().trim().max(300),
    lines:z.array(z.object({part:z.number().int().positive().max(2147483647),
      amount:z.number().int().positive().max(100000)}).strict()).min(1).max(100)
  }).strict();
  app.post("/basket",async(req,reply)=>{
    if(req.user.role!=="mechanic")return reply.code(403).send({message:"Только для механика"});
    const parsed=batch.safeParse(req.body);
    if(!parsed.success)return reply.code(400).send({message:"Проверьте детали и количество"});
    const {token,lines,location,job}=parsed.data,actor=req.user.userId;
    if(new Set(lines.map(l=>l.part)).size!==lines.length)return reply.code(400).send({message:"Объедините одинаковые детали"});
    const record=JSON.stringify({...parsed.data,previewDirector:supervisors.get(req)});
    try{
      await db.transaction(async tx=>{
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${actor+":"+token},0))`);
        const [prev]=await tx.execute(sql`SELECT payload=${record}::jsonb AS ok FROM stock_moves WHERE actor=${actor} AND token=${token}`);
        if(prev){if(prev.ok)return;throw new Error("Повторный запрос с другими деталями")}
        if(job){
          const jobs=await tx.execute(sql`SELECT id FROM repair_jobs WHERE id=${job} AND status='in_progress' FOR SHARE`);
          if(!jobs.length)throw new Error("Ремонт закрыт или удалён");
        }
        const [shop]=await tx.execute(sql`SELECT id FROM stock_locations WHERE workshop`);
        const stores=await tx.execute(sql`SELECT 1 FROM stock_locations WHERE id=${location} AND NOT workshop`);
        if(!shop||!stores.length)throw new Error("Выберите исходный склад");
        let first=true;
        for(const {part,amount} of [...lines].sort((a,b)=>a.part-b.part)){
          const [p]=await tx.execute(sql`SELECT quantity FROM stock_parts WHERE id=${part} AND archived_at IS NULL FOR UPDATE`);
          if(!p)throw new Error("Товар недоступен");
          const [local]=location===1?[p]:await tx.execute(sql`SELECT quantity FROM stock_location_balances WHERE part=${part} AND location_id=${location}`);
          const remaining=Number(local?.quantity??0)-amount;
          if(remaining<0)throw new Error("Недостаточно деталей. Обновите набор.");
          if(location===1)await tx.execute(sql`UPDATE stock_parts SET quantity=${remaining} WHERE id=${part}`);
          else await tx.execute(sql`UPDATE stock_location_balances SET quantity=${remaining} WHERE part=${part} AND location_id=${location}`);
          const [added]=await tx.execute(sql`INSERT INTO stock_location_balances(part,location_id,quantity)
            VALUES(${part},${shop.id},${amount}) ON CONFLICT(part,location_id) DO UPDATE SET quantity=stock_location_balances.quantity+excluded.quantity
            RETURNING quantity`);
          if(Number(added?.quantity)>1000000000)throw new Error("Превышен допустимый остаток");
          const pair=randomUUID();
          await tx.execute(sql`INSERT INTO stock_moves(actor,token,payload,part,kind,amount,balance,location_id,other_location_id,pair_id)
            VALUES(${actor},${randomUUID()},${record}::jsonb,${part},'workshop_in',${amount},${added!.quantity},${shop.id},${location},${pair}),
             (${actor},${first?token:randomUUID()},${record}::jsonb,${part},'issue',${amount},${remaining},${location},${shop.id},${pair})`);
          first=false;
        }
      });
      return {ok:true};
    }catch(e){
      if(e instanceof Error&&/^(Ремонт |Товар |Недостаточно |Превышен |Повторный |Выберите )/.test(e.message))return reply.code(409).send({message:e.message});
      throw e;
    }
  });

  registerWorkshop(app,supervisors);
  registerDeletions(app);
  registerTasks(app,supervisors);
  registerDesk(app);
  app.get("/", async (req, reply) => {
    const query = locationQuery.safeParse(req.query);
    if (!query.success) return reply.code(400).send({ message: "Проверьте склад" });
    const location = Number(query.data.location ?? 1);
    const { userId, role } = req.user;
    const scope = role === "mechanic" ? sql`(m.actor = ${userId} OR m.payload->>'recipient'=${String(userId)} OR m.payload->>'toWorkshop'='true')` : sql`true`;
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`);
      const locations = await tx.execute(sql`SELECT id,name,color,workshop,coalesce(avatar,CASE WHEN workshop THEN 4 ELSE 3 END) AS avatar FROM stock_locations ORDER BY id`);
      if (!locations.some(l => l.id === location)) return null;
      const workshop = locations.some(l=>l.id===location && l.workshop);
      const origins = workshop && role==="mechanic" ? await tx.execute(sql`
        SELECT part,location_id AS origin, sum(CASE WHEN kind='issue' THEN amount ELSE -amount END)::int AS held
        FROM stock_moves WHERE actor=${userId} AND kind IN ('issue','return') GROUP BY part,location_id
        HAVING sum(CASE WHEN kind='issue' THEN amount ELSE -amount END)>0 ORDER BY location_id`) : [];
      const items = await tx.execute(sql`
        WITH indexed AS (
          SELECT id, (row_number() OVER (ORDER BY id)-1)::int AS position FROM stock_parts
        )
        SELECT coalesce(d.body->'extras'->idx.position->>'cat','Без группы') AS category,
          coalesce(CASE WHEN ${location}::int=1 THEN d.body->'extras'->idx.position->>'place'
            ELSE d.body->'extras'->idx.position->'shelves'->>${String(location)}::text END,'') AS shelf,p.id,p.sku,coalesce((SELECT code FROM stock_aliases WHERE part=p.id ORDER BY code LIMIT 1),'') AS barcode,p.name,p.description,p.detail_version,
          (SELECT coalesce(json_agg(a.code),'[]'::json) FROM stock_aliases a WHERE a.part=p.id) AS codes,
          EXISTS(SELECT 1 FROM stock_part_photos f WHERE f.part=p.id) AS has_photo,
          ${(role === "mechanic" || role==="admin") ? sql`NULL::text` : sql`p.supplier_ref`} AS supplier_ref,
          CASE WHEN ${location}::int=1 THEN p.quantity ELSE greatest(0,coalesce(b.quantity,0)-coalesce(a.pending,0)) END AS quantity,
          coalesce(a.pending,0) AS pending,
          coalesce(o.held,0)::int AS held
        FROM stock_parts p JOIN indexed idx ON idx.id=p.id LEFT JOIN stock_desk d ON d.singleton
        LEFT JOIN stock_location_balances b ON b.part=p.id AND b.location_id=${location}
        LEFT JOIN (
          SELECT m.part,sum(l.proposed)::int AS pending FROM stock_workshop_lines l JOIN stock_moves m ON m.id=l.movement
          WHERE l.proposed IS NOT NULL AND m.other_location_id=${location} GROUP BY m.part
        ) a ON a.part=p.id
        LEFT JOIN (
          SELECT part,sum(CASE WHEN kind='issue' THEN amount ELSE -amount END) held
          FROM stock_moves WHERE actor=${userId} AND (${workshop && role==='mechanic'}::boolean OR location_id=${location})
            AND kind IN ('issue','return') GROUP BY part
        ) o ON p.id=o.part WHERE p.archived_at IS NULL ORDER BY p.id DESC`);
      const history = await tx.execute(sql`
        SELECT m.id,m.part,m.created_at,m.kind,m.amount,m.balance,p.name,p.sku,(SELECT code FROM stock_aliases WHERE part=p.id LIMIT 1) AS barcode,
               u.name AS employee, m.other_location_id,
             (SELECT name FROM stock_locations WHERE id=m.other_location_id) AS other_location,
             m.pair_id, m.payload->>'action' AS action,CASE WHEN m.payload->>'toWorkshop'='true' THEN NULL ELSE (SELECT name FROM users WHERE id::text=m.payload->>'recipient') END AS receiver,m.payload->>'document' AS document,m.payload->>'job' AS job,m.payload->>'service' AS service,m.payload->>'memo' AS memo, (m.payload ? 'previewDirector') AS tested,l.name AS location
        FROM stock_moves m JOIN stock_parts p ON m.part=p.id JOIN users u ON u.id=m.actor
        JOIN stock_locations l ON l.id=m.location_id
        WHERE ${scope} AND m.location_id=${location} ORDER BY m.id DESC LIMIT 100`);
      const suppliers = (role === "mechanic" || role==="admin") ? [] : await tx.execute(sql`
        SELECT source_id AS id,name,hidden,version FROM stock_supplier_directory ORDER BY hidden,name,source_id`);
      const [catalogue]=await tx.execute(sql`SELECT body->'groups' AS groups FROM stock_desk WHERE singleton`);
      return { items, history, locations, location, suppliers, origins, shelfVersion:1,
        groups: role!=="mechanic" ? (catalogue?.groups ?? ["Без группы"]) : [] };
    });
    if (!result) return reply.code(404).send({ message: "Склад не найден" });
    const canSwitch = preview && (["director","creator"].includes(role) || supervisors.has(req)) && !!(await demo());
    return {...result, workshopVersion:1, canSwitch, demo: supervisors.has(req), adminPreview:preview && (["director","creator"].includes(role) || supervisors.has(req)), previewRole:supervisors.has(req)?role:null};
  });

  app.get("/photo/:part", async (req,reply) => {
    const parsed = z.object({part:positiveId}).safeParse(req.params);
    if(!parsed.success)return reply.code(400).send({message:"Проверьте товар"});
    const [photo] = await db.execute(sql`
      SELECT f.jpeg FROM stock_part_photos f JOIN stock_parts p ON p.id=f.part
      WHERE f.part=${parsed.data.part} AND (p.archived_at IS NULL OR ${["director","creator","admin"].includes(req.user.role)})`);
    if(!photo)return reply.code(404).send({message:"Фото не найдено"});
    return reply.header("Cache-Control","private, no-store").type("image/jpeg").send(photo.jpeg);
  });


  app.get("/availability/:part", async (req, reply) => {
    const parsed = z.object({ part: positiveId }).safeParse(req.params);
    if (!parsed.success) return reply.code(400).send({ message: "Проверьте товар" });
    const rows = await db.execute(sql`
      SELECT l.id,l.name,l.color,
        (SELECT coalesce(sum(w.proposed),0)::int FROM stock_workshop_lines w JOIN stock_moves m ON m.id=w.movement
          WHERE m.part=p.id AND m.other_location_id=l.id AND w.proposed IS NOT NULL) AS pending,
        CASE WHEN l.id=1 THEN p.quantity ELSE coalesce(b.quantity,0) END AS quantity
      FROM stock_parts p CROSS JOIN stock_locations l
      LEFT JOIN stock_location_balances b ON b.part=p.id AND b.location_id=l.id
      WHERE p.id=${parsed.data.part} AND p.archived_at IS NULL ORDER BY l.name`);
    if (!rows.length) return reply.code(404).send({ message: "Товар не найден" });
    return { locations: rows };
  });

  app.post("/suppliers", { preHandler: requireRole("director") }, async (req, reply) => {
    const name = z.string().transform(s => s.normalize("NFKC").trim().replace(/\s+/gu, " "))
      .pipe(z.string().min(1).max(120).regex(/^[^\u0000-\u001f\u007f]+$/));
    const parsed = z.union([
      z.object({ name }).strict(),
      z.object({ id: z.string().min(1).max(128), version: z.number().int().nonnegative(),
        name, hidden: z.boolean() }).strict(),
    ]).safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ message: "Проверьте название поставщика" });
    const input = parsed.data;
    try {
      const saved = await db.transaction(async tx => {
        const [supplier] = "id" in input
          ? await tx.execute(sql`UPDATE stock_supplier_directory
              SET name=${input.name}, hidden=${input.hidden}, version=version+1
              WHERE source_id=${input.id} AND version=${input.version}
              RETURNING source_id AS id,name,version,hidden`)
          : await tx.execute(sql`INSERT INTO stock_supplier_directory(source_id,name)
              VALUES (gen_random_uuid()::text,${input.name})
              RETURNING source_id AS id,name,version,hidden`);
        if (!supplier) return null;
        await logActivity(req, {
          entity: "stock_supplier", action: "id" in input ? "updated" : "created",
          summary: ("id" in input ? "Изменён" : "Добавлен") + " поставщик «" + input.name + "»",
          meta: { supplierId: supplier.id, hidden: supplier.hidden, version: supplier.version },
        }, tx);
        return supplier;
      });
      if (!saved) return reply.code(409).send({ message: "Запись изменилась. Откройте справочник заново" });
      return saved;
    } catch (error) {
      const cause = (error as { cause?: unknown }).cause ?? error;
      if ((cause as { code?: string }).code === "23505")
        return reply.code(409).send({ message: "Такой поставщик уже есть. Проверьте также скрытые записи" });
      throw error;
    }
  });


  app.post("/locations", { preHandler: requireRole("director") }, async (req, reply) => {
    const parsed = z.object({
      name: z.string().trim().min(1).max(90),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      avatar: z.number().int().min(3).max(5).optional(),
    }).strict().safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ message: "Проверьте название и цвет" });
    const { name, color } = parsed.data;
    const location = await db.transaction(async (tx) => {
      const [row] = await tx.execute(sql`INSERT INTO stock_locations (name,color,avatar) VALUES (${name},${color},${parsed.data.avatar??3})
        ON CONFLICT DO NOTHING RETURNING id,name,color,avatar`);
      if (row) await logActivity(req, {
        entity: "stock_location", entityId: Number(row.id), action: "created",
        summary: `Добавлен склад «${name}»`,
      }, tx);
      return row;
    });
    if (!location) return reply.code(409).send({ message: "Такой склад уже есть" });
    return location;
  });

  app.get("/archive/:part", { preHandler: requireRole("director") }, async (req, reply) => {
    const params = z.object({ part: z.coerce.number().int().positive().max(2147483647) }).safeParse(req.params);
    if (!params.success) return reply.code(400).send({ message: "Проверьте товар" });
    const { part } = params.data;
    const review = await db.transaction(async tx => {
      const [row] = await tx.execute(sql`SELECT id,name,sku,detail_version,archived_at IS NOT NULL AS archived
        FROM stock_parts WHERE id=${part} FOR SHARE`);
      if (!row) return null;
      return { item: row, ...await archiveReview(tx, part, req.user.userId) };
    });
    if (!review) return reply.code(404).send({ message: "Товар не найден" });
    return review;
  });

  app.post("/archive", { preHandler: requireRole("director") }, async (req, reply) => {
    const parsed = z.object({
      part: z.number().int().positive().max(2147483647), previous: identity, version: z.number().int().nonnegative(),
    }).strict().safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ message: "Проверьте товар" });
    const { part, previous } = parsed.data;
    const error = await db.transaction(async (tx) => {
      // All stock operations take the same part lock before changing any location.
      const [row] = await tx.execute(sql`SELECT * FROM stock_parts WHERE id=${part} FOR UPDATE`);
      if (!row) return "Товар не найден";
      if (row.archived_at) return null;
      if (row.name !== previous.name || row.sku !== previous.sku || row.detail_version !== parsed.data.version)
        return "Карточка изменилась. Проверьте товар перед удалением";
      const review = await archiveReview(tx, part, req.user.userId);
      if (review.issues.length) return "Есть незакрытые выдачи. Получатели должны оформить возврат.";
      if (review.balances.length) return "Сначала спишите или переместите остаток. Проверьте все склады.";
      if (review.reference) return review.reference;
      await tx.execute(sql`UPDATE stock_parts SET archived_at=now() WHERE id=${part}`);
      await logActivity(req, { entity: "stock_part", entityId: part, action: "archived",
        summary: `Товар «${row.name}» перемещён в архив` }, tx);
      return null;
    });
    if (error) return reply.code(409).send({ message: error });
    return { ok: true };
  });

  app.get("/history", async (req, reply) => {
    const parsed = journalQuery.safeParse(req.query);
    if (!parsed.success)
      return reply.code(400).send({ message: "Проверьте фильтры журнала и период" });

    const { userId, role } = req.user;
    const { before, part, kind, q, from, until } = parsed.data;
    const filters = [role === "mechanic" ? sql`(m.actor = ${userId} OR m.payload->>'recipient'=${String(userId)} OR m.payload->>'toWorkshop'='true')` : sql`true`];
    if (parsed.data.location) filters.push(sql`m.location_id=${parsed.data.location}::int`);
    if (before) filters.push(sql`m.id < ${before}::bigint`);
    if (part) filters.push(sql`m.part = ${part}::integer`);
    if (!parsed.data.location) filters.push(sql`m.kind NOT IN ('transfer_in','workshop_in','workshop_out')`);
    if (kind) filters.push(sql`m.kind = ${kind}`);
    if (from) filters.push(sql`m.created_at >= ${from}::timestamptz`);
    if (until) filters.push(sql`m.created_at < ${until}::timestamptz`);
    if (q) {
      // Literal substring. A SKU may itself contain SQL wildcard characters.
      filters.push(sql`strpos(lower(p.name || ' ' || p.sku || ' ' || coalesce((SELECT code FROM stock_aliases WHERE part=p.id LIMIT 1),'') || ' ' || u.name), lower(${q})) > 0`);
    }
    const rows = await db.execute(sql`
      SELECT m.id::text AS id, m.part, m.created_at, m.kind, m.amount, m.balance,
             p.name, p.sku,(SELECT code FROM stock_aliases WHERE part=p.id LIMIT 1) AS barcode, u.name AS employee, m.other_location_id,
             (SELECT name FROM stock_locations WHERE id=m.other_location_id) AS other_location,
             m.pair_id, m.payload->>'action' AS action,CASE WHEN m.payload->>'toWorkshop'='true' THEN NULL ELSE (SELECT name FROM users WHERE id::text=m.payload->>'recipient') END AS receiver,m.payload->>'document' AS document,m.payload->>'job' AS job,m.payload->>'service' AS service,m.payload->>'memo' AS memo, (m.payload ? 'previewDirector') AS tested, l.name AS location, l.id AS location_id, p.archived_at IS NOT NULL AS archived
      FROM stock_moves m
      JOIN stock_parts p ON p.id = m.part
      JOIN users u ON u.id = m.actor JOIN stock_locations l ON l.id=m.location_id
      WHERE ${sql.join(filters, sql` AND `)}
      ORDER BY m.id DESC LIMIT ${pageSize + 1}
    `);
    const items = rows.slice(0, pageSize);
    return { items, next: rows.length > pageSize ? items[pageSize - 1]?.id : null };
  });

  app.post("/edit", { preHandler: requireRole("director"),bodyLimit:1500000 }, async (req, reply) => {
    // Compare only the editable fields. A concurrent receipt must not be lost.
    const parsed = editBody.safeParse(req.body);
    if (!parsed.success)
      return reply.code(400).send({ message: "Проверьте название и код товара" });
    const { part, name, sku, previous, extra } = parsed.data;
    let photo: Buffer | null | undefined;
    try { photo = await photoBytes(extra?.photo); }
    catch { return reply.code(400).send({message:"Не удалось обработать фото"}); }
    try {
      const error = await db.transaction(async (tx) => {
        if(extra?.placement)await tx.execute(sql`LOCK TABLE stock_desk IN SHARE ROW EXCLUSIVE MODE`);
        await tx.execute(sql`LOCK TABLE stock_parts IN SHARE ROW EXCLUSIVE MODE`);
        const [row] = await tx.execute(sql`
          SELECT name, sku, detail_version, supplier_ref FROM stock_parts WHERE id = ${part} AND archived_at IS NULL FOR UPDATE`);
        if (!row) return "Товар не найден";
        const [alias] = await tx.execute(sql`SELECT code FROM stock_aliases WHERE part=${part}`);
        const before=String(alias?.code??"");
        const barcode=parsed.data.barcode??before;
        const conflict=await duplicateCode(tx,sku,barcode,part);
        if(conflict)return conflict;
        if(!extra && row.name===name && row.sku===sku && barcode===before)return null;
        if(!extra && before!==barcode)return "Обновите карточку перед изменением штрихкода";
        if (extra?.supplier && extra.supplier !== row.supplier_ref) {
          const suppliers = await tx.execute(sql`SELECT source_id FROM stock_supplier_directory
            WHERE source_id=${extra.supplier} AND NOT hidden FOR SHARE`);
          if (!suppliers.length) return "Поставщик недоступен";
        }
        if (extra && row.detail_version !== extra.version)
          return "Карточка изменилась. Проверьте данные и обновите товар";
        if (row.name !== previous.name || row.sku !== previous.sku)
          return "Карточка изменилась. Откройте товар заново и проверьте данные";
        await tx.execute(sql`UPDATE stock_parts SET name = ${name}, sku = ${sku},
          sku_key = ${skuKey(sku||barcode)},detail_version=detail_version+${extra?0:1} WHERE id = ${part}`);
        if(barcode!==before){
          await tx.execute(sql`DELETE FROM stock_aliases WHERE part=${part}`);
          if(barcode)await tx.execute(sql`INSERT INTO stock_aliases(part,code) VALUES (${part},${barcode})`);
        }
        if (extra) await setDetails(tx,part,extra,photo);
        if(extra?.placement)await putPlacement(tx,part,extra.placement,false);
        await logActivity(req, {
          entity: "stock_part", entityId: part, action: "updated",
          summary: `Изменена карточка запчасти «${name}»`,
          diff: {
            name: { label: "Название", kind: "text", from: row.name, to: name },
            barcode: { label: "Штрихкод", kind: "text", from: before, to: barcode },
            sku: { label: "Артикул", kind: "text", from: row.sku, to: sku },
          },
        }, tx);
        return null;
      });
      if (error) return reply.code(409).send({ message: error });
      return { ok: true };
    } catch (error) {
      if(error instanceof PlacementError)return reply.code(409).send({message:error.message});
      // The unique constraint also covers two simultaneous edits and create vs edit.
      const cause = (error as { cause?: unknown })?.cause ?? error;
      if ((cause as { code?: string })?.code === "23503")
        return reply.code(409).send({message:"Поставщик недоступен"});
      if ((cause as { code?: string })?.code === "23505")
        return reply.code(409).send({ message: "Этот код уже используется другим товаром" });
      throw error;
    }
  });

  app.post("/", {bodyLimit:1500000}, async (req, reply) => {
    const parsed = body.safeParse(req.body);
    if (!parsed.success)
      return reply.code(400).send({ message: "Проверьте поля и количество" });
    const input = parsed.data;
    const { userId, role } = req.user;
    const { kind, token, amount } = input;
    if((kind==="create"||kind==="receive")&&(input.location??1)!==1)
      return reply.code(400).send({message:"Товары поступают на основной склад"});
    if(kind==="issue"&&role!=="mechanic")return dispatch(req,reply,{token,location:input.location??1,lines:[{part:input.part,amount}]},supervisors.get(req));
    if(role==="admin"&&(input.kind!=="create"||input.extra?.supplier||input.extra?.placement?.newGroup))
      return reply.code(403).send({message:"Администратор может добавить товар в существующую группу или выдать его в мастерскую"});
    if (role === "mechanic" && kind !== "issue" && kind !== "return")
      return reply.code(403).send({ message: "Механик может только взять деталь в мастерскую и вернуть свою выдачу" });
    const extra = input.kind === "create" ? input.extra : undefined;
    let photo: Buffer | null | undefined;
    try { photo = await photoBytes(extra?.photo); }
    catch { return reply.code(400).send({message:"Не удалось обработать фото"}); }
    // Retain a fingerprint for retries, never duplicate the photograph in stock_moves.
    const recorded = input.kind==="create" && extra ? structuredClone(input) : input;
    if(recorded.kind==="create" && recorded.extra){
      const ext=recorded.extra;
      if(ext.photo)ext.photo=createHash("sha256").update(ext.photo).digest("hex");
      const group=ext.placement?.newGroup;
      if(group?.photo)group.photo=createHash("sha256").update(group.photo).digest("hex");
    }
    const payload = JSON.stringify(supervisors.has(req) ?
      {...recorded,previewDirector:supervisors.get(req)} : recorded);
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
      const location = input.location ?? 1;
      const stores = await tx.execute(sql`SELECT 1 FROM stock_locations WHERE id=${location}`);
      if (!stores.length) return "Склад не найден";
      let part: number, balance: number;
      let pairId: string | null = null, otherLocation: number | null = null;
      if (input.kind === "create") {
        if(extra?.placement){
          if(extra.placement.location!==location)return "Проверьте склад поступления";
          await tx.execute(sql`LOCK TABLE stock_desk IN SHARE ROW EXCLUSIVE MODE`);
        }
        await tx.execute(sql`LOCK TABLE stock_parts IN SHARE ROW EXCLUSIVE MODE`);
        const conflict=await duplicateCode(tx,input.sku,input.barcode??"");
        if(conflict)return conflict;
        if (extra?.supplier) {
          const suppliers = await tx.execute(sql`SELECT source_id FROM stock_supplier_directory
            WHERE source_id=${extra.supplier} AND NOT hidden FOR SHARE`);
          if (!suppliers.length) return "Поставщик недоступен";
        }
        const [row] =
          await tx.execute(sql`INSERT INTO stock_parts(name,sku,sku_key,quantity)
          VALUES (${input.name},${input.sku},${skuKey(input.sku||input.barcode||"")},${location === 1 ? amount : 0})
          ON CONFLICT (sku_key) DO NOTHING RETURNING id`);
        if (!row) {
          const [existing] = await tx.execute(sql`SELECT archived_at FROM stock_parts WHERE sku_key=${skuKey(input.sku||input.barcode||"")}`);
          return existing?.archived_at ? "Код закреплён за архивным товаром" : "Такой артикул уже есть. Используйте приёмку";
        }
        part = Number(row.id);
        if(input.barcode)await tx.execute(sql`INSERT INTO stock_aliases(part,code) VALUES (${part},${input.barcode})`);
        balance = amount;
        if(extra)await setDetails(tx,part,extra,photo);
        if(extra?.placement)await putPlacement(tx,part,extra.placement,true);
      } else {
        part = input.part;
        const [row] = await tx.execute(
          sql`SELECT quantity FROM stock_parts WHERE id=${part} AND archived_at IS NULL FOR UPDATE`,
        );
        if (!row) return "Деталь не найдена";
        const [local] = location === 1 ? [row] : await tx.execute(sql`
          SELECT quantity FROM stock_location_balances WHERE part=${part} AND location_id=${location}`);
        balance = Number(local?.quantity ?? 0) + (kind === "issue" || kind === "transfer" ? -amount : amount);
        if (balance < 0 || balance > 1000000000)
          return "Проверьте остаток и количество";
        if(location!==1 && balance<await waitingQuantity(tx,part,location))return "Часть деталей ожидает согласования";
        if (kind === "return") {
          const [own] =
            await tx.execute(sql`SELECT coalesce(sum(CASE WHEN kind='issue' THEN amount ELSE -amount END),0) held
            FROM stock_moves WHERE part=${part} AND location_id=${location} AND actor=${userId} AND kind IN ('issue','return')`);
          if (Number(own?.held) < amount)
            return "Можно вернуть только выданное вам количество";
        }
        let other: number | null = null;
        let mirror: string | null = null;
        if (input.kind === "transfer") {
          if (input.to === location) return "Выберите другой склад";
          const to = await tx.execute(sql`SELECT id FROM stock_locations WHERE id=${input.to}`);
          if (!to.length) return "Склад назначения не найден";
          other = input.to;
          mirror = "transfer_in";
        } else if (role === "mechanic") {
          const [shop] = await tx.execute(sql`SELECT id FROM stock_locations WHERE workshop`);
          if (!shop) return "Мастерская недоступна";
          other = Number(shop.id);
          if (other === location) return "Выберите исходный склад для выдачи или возврата";
          mirror = kind === "issue" ? "workshop_in" : "workshop_out";
        }
        if (other !== null) {
          const [destination] = other === 1 ? [row] : await tx.execute(sql`
            SELECT quantity FROM stock_location_balances WHERE part=${part} AND location_id=${other}`);
          const remaining = Number(destination?.quantity ?? 0) + (kind === "return" ? -amount : amount);
          if (remaining < 0 || (kind==="return"&&remaining<await waitingQuantity(tx,part,other))) return "В мастерской не хватает свободных деталей для возврата";
          if (remaining > 1000000000) return "Превышен допустимый остаток";
          pairId = randomUUID();
          otherLocation = other;
          if (other === 1) await tx.execute(sql`UPDATE stock_parts SET quantity=${remaining} WHERE id=${part}`);
          else await tx.execute(sql`INSERT INTO stock_location_balances(part,location_id,quantity)
            VALUES (${part},${other},${remaining})
            ON CONFLICT(part,location_id) DO UPDATE SET quantity=excluded.quantity`);
          await tx.execute(sql`INSERT INTO stock_moves(actor,token,payload,part,kind,amount,balance,location_id,other_location_id,pair_id)
            VALUES (${userId},${randomUUID()},${payload}::jsonb,${part},${mirror},${amount},${remaining},${other},${location},${pairId})`);
        }
        if (location === 1) await tx.execute(
          sql`UPDATE stock_parts SET quantity=${balance} WHERE id=${part}`,
        );
      }
      if (location !== 1) await tx.execute(sql`
        INSERT INTO stock_location_balances (part,location_id,quantity)
        VALUES (${part},${location},${balance})
        ON CONFLICT (part,location_id) DO UPDATE SET quantity=excluded.quantity`);
      await tx.execute(sql`INSERT INTO stock_moves(actor,token,payload,part,kind,amount,balance,location_id,other_location_id,pair_id)
        VALUES (${userId},${token},${payload}::jsonb,${part},${kind==="transfer"?"transfer_out":kind},${amount},${balance},${location},${otherLocation},${pairId})`);
      return null;
    }).catch(error=>{
      if(error instanceof PlacementError)return error.message;
      throw error;
    });
    if (error) return reply.code(409).send({ message: error });
    return { ok: true };
  });
}
