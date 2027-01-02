import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { logActivity } from "../services/activityLog.js";
import { requireRole } from "../auth/plugin.js";

const id=z.number().int().positive().safe();
const task=z.object({source:z.enum(["fleet","service"]),id:z.coerce.number().int().positive().safe()});

export function registerTaskDetail(app:FastifyInstance){
  app.get("/tasks/:source/:id/detail",async(req,reply)=>{
    const params=task.safeParse(req.params);
    if(!params.success)return reply.code(400).send({message:"Укажите ремонт"});
    const {source,id:key}=params.data;
    const fleet=source==="fleet",mechanic=req.user.role==="mechanic",actor=req.user.userId;
    const canPrice=!mechanic;
    const result=await db.transaction(async tx=>{
      const [current]=await tx.execute(sql`SELECT stock_assignee FROM ${fleet?sql`repair_jobs`:sql`service_orders`}
        WHERE id=${key} AND status=${fleet?"in_progress":"in_work"}`);
      if(!current||mechanic&&current.stock_assignee!=null&&Number(current.stock_assignee)!==actor)return null;
      const [policy]=await tx.execute(sql`SELECT mode FROM stock_workshop_policy WHERE singleton`);
      const canUse=current.stock_assignee!=null&&(!mechanic||policy!.mode!=="staff");
      const works=await tx.execute(fleet?sql`
        SELECT id,title AS name,qty,${canPrice?sql`price_snapshot`:sql`NULL`} AS price FROM repair_progress
        WHERE repair_job_id=${key} ORDER BY sort_order,id`:sql`
        SELECT id,name,qty,${canPrice?sql`price`:sql`NULL`} AS price FROM service_order_items
        WHERE order_id=${key} AND kind='work' ORDER BY sort_order,id`);
      // Состав установки хранится в неизменяемом движении. Одна выдача может обслужить несколько ремонтов.
      const installed=await tx.execute(sql`SELECT m.part,p.name,sum(m.amount)::int AS amount
        FROM stock_moves m JOIN stock_parts p ON p.id=m.part WHERE m.kind='doc_out'
        AND m.payload->>'action'='repair_use' AND ${fleet?sql`m.payload->>'job'`:sql`m.payload->>'service'`}=${String(key)}
        GROUP BY m.part,p.name ORDER BY p.name`);
      const match=fleet?sql`l.job=${key}`:sql`l.service=${key}`;
      const pending=await tx.execute(sql`SELECT m.part,p.name,l.proposed AS amount,l.movement::text,l.updated_at::text AS revision
        FROM stock_workshop_lines l JOIN stock_moves m ON m.id=l.movement JOIN stock_parts p ON p.id=m.part
        WHERE ${match} AND l.proposed IS NOT NULL ORDER BY p.name,l.movement`);
      const waiting=await tx.execute(sql`SELECT m.part,p.name,sum(m.amount-l.used-l.returned)::int AS amount
        FROM stock_workshop_lines l JOIN stock_moves m ON m.id=l.movement JOIN stock_parts p ON p.id=m.part
        WHERE ${match} AND l.proposed IS NULL AND m.amount>l.used+l.returned GROUP BY m.part,p.name ORDER BY p.name`);
      const choices=canUse?await tx.execute(sql`
        WITH holds AS (
          SELECT m.part,m.other_location_id AS loc,sum(l.proposed)::int AS held FROM stock_workshop_lines l
          JOIN stock_moves m ON m.id=l.movement WHERE l.proposed IS NOT NULL GROUP BY m.part,m.other_location_id
        ), available AS (
          SELECT m.part,p.name,p.sku,l.movement::text,l.updated_at::text AS revision,w.name AS origin,
            b.quantity-coalesce(h.held,0) AS free,m.amount-l.used-l.returned AS remaining,coalesce(${match},false) AS assigned
          FROM stock_workshop_lines l JOIN stock_moves m ON m.id=l.movement JOIN stock_parts p ON p.id=m.part
          JOIN stock_locations w ON w.id=m.location_id
          JOIN stock_location_balances b ON b.part=m.part AND b.location_id=m.other_location_id
          LEFT JOIN holds h ON h.part=m.part AND h.loc=b.location_id
          WHERE p.archived_at IS NULL AND l.proposed IS NULL AND (l.job IS NULL AND l.service IS NULL OR ${match})
            AND m.amount>l.used+l.returned AND ${mechanic?sql`(l.recipient=${actor} OR m.payload->>'toWorkshop'='true')`:sql`true`}
        ) SELECT *,least(free,remaining) AS quantity FROM available WHERE free>0 ORDER BY assigned DESC,name,movement::bigint`):[];
      return {works,installed,waiting,pending,choices,mode:policy!.mode,canUse,canPrice};
    },{isolationLevel:"repeatable read",accessMode:"read only"});
    if(!result)return reply.code(404).send({message:"Ремонт закрыт или недоступен"});
    return result;
  });

  // Работа парка — пункт существующего плана ремонта, без платежа или складского движения.
  app.post("/tasks/fleet/:id/work",{preHandler:requireRole("director","admin")},async(req,reply)=>{
    const key=id.safeParse(Number((req.params as {id:string}).id));
    const input=z.object({token:z.string().uuid(),priceId:id,qty:id.max(99)}).strict().safeParse(req.body);
    if(!key.success||!input.success)return reply.code(400).send({message:"Проверьте работу и количество"});
    const {priceId,qty,token}=input.data;
    const result=await db.transaction(async tx=>{
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${token},0))`);
      const [existing]=await tx.execute(sql`SELECT id,repair_job_id,qty,stock_price_id FROM repair_progress WHERE stock_token=${token}`);
      if(existing)return Number(existing.repair_job_id)===key.data&&Number(existing.stock_price_id)===priceId&&existing.qty===qty?{id:existing.id}:null;
      const [job]=await tx.execute(sql`SELECT id FROM repair_jobs WHERE id=${key.data} AND status='in_progress' FOR UPDATE`);
      if(!job)return null;
      const [row]=await tx.execute(sql`INSERT INTO repair_progress(repair_job_id,title,qty,price_snapshot,sort_order,stock_token,stock_price_id)
        SELECT ${key.data},p.name,${qty},p.price_a,
        (SELECT coalesce(max(sort_order),-1)+1 FROM repair_progress WHERE repair_job_id=${key.data}),${token},p.id
        FROM price_items p JOIN price_groups g ON g.id=p.group_id WHERE g.kind='service' AND p.id=${priceId} AND p.price_a IS NOT NULL RETURNING id,title`);
      if(!row)return null;
      await logActivity(req,{entity:"repair_job",entityId:key.data,action:"updated",
        summary:`Добавлена работа «${row.title}» × ${qty}`,meta:{priceId,qty}},tx);
      return {id:row.id};
    });
    if(!result)return reply.code(409).send({message:"Проверьте статус ремонта и выбранную работу"});
    return result;
  });
}
