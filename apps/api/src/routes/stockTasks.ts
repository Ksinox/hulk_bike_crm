import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { requireRole } from "../auth/plugin.js";
import { db } from "../db/index.js";
import { logActivity } from "../services/activityLog.js";

import { registerTaskDetail } from "./stockTaskDetail.js";

const id=z.number().int().positive().safe();

// Keep CRM service mechanics (payroll) and the account doing the work separate.
export function registerTasks(app:FastifyInstance,supervisors:WeakMap<object,number>){
  registerTaskDetail(app);
  const icon=z.enum(["ShieldCheck","BadgeCheck","KeyRound","Monitor","Smartphone","Layers",
    "Wrench","Hammer","Cog","UserRoundCog","ClipboardList","UsersRound"]);
  app.get("/staff-icons",{preHandler:requireRole("director")},async req=>{
    const items=await db.execute(sql`SELECT id,name,role,stock_icon AS "stockIcon" FROM users
      WHERE active AND (role<>'creator' OR id=${req.user.userId}) ORDER BY name,id`);
    return {items};
  });
  app.post("/staff-icons",{preHandler:requireRole("director")},async(req,reply)=>{
    const data=z.object({id,icon}).strict().safeParse(req.body);
    if(!data.success)return reply.code(400).send({message:"Выберите значок сотрудника"});
    const {id:user,icon:badge}=data.data;
    const updated=await db.transaction(async tx=>{
      const [row]=await tx.execute(sql`UPDATE users SET stock_icon=${badge}
        WHERE id=${user} AND active AND (role<>'creator' OR id=${req.user.userId}) RETURNING id`);
      if(row)await logActivity(req,{entity:"user",entityId:user,action:"updated",
        summary:"Изменён значок сотрудника в складе",meta:{icon:badge}},tx);
      return row;
    });
    if(!updated)return reply.code(404).send({message:"Профиль недоступен"});
    return {ok:true};
  });
  app.get("/tasks/rentals/:client",async(req,reply)=>{
    if(req.user.role==="mechanic")
      return reply.code(403).send({message:"Требуются права администратора"});
    const client=id.safeParse(Number((req.params as {client:string}).client));
    if(!client.success)return reply.code(400).send({message:"Выберите клиента"});
    const rentals=await db.execute(sql`
      SELECT r.id,s.id AS "scooterId",s.rental_slot AS slot,concat_ws(' ',s.name,CASE WHEN strpos(lower(s.name),lower(trim(s.model::text)))=0 THEN s.model END) AS vehicle,
        r.start_at AS started, q.id AS "requestId"
      FROM rentals r JOIN scooters s ON s.id=r.scooter_id
      LEFT JOIN stock_rental_requests q ON q.rental_id=r.id AND q.scooter_id=s.id AND q.job_id IS NULL
      WHERE r.client_id=${client.data} AND r.status='active' ORDER BY r.start_at DESC,r.id DESC`);
    return {rentals};
  });
  app.post("/tasks/rental",async(req,reply)=>{
    if(req.user.role==="mechanic")
      return reply.code(403).send({message:"Требуются права администратора"});
    const parsed=z.object({token:z.string().uuid(),client:id,rental:id,scooter:id,complaint:z.string().trim().min(1).max(2000)}).strict().safeParse(req.body);
    if(!parsed.success)return reply.code(400).send({message:"Выберите аренду и опишите проблему"});
    const {token,client,rental,scooter,complaint}=parsed.data;
    const result=await db.transaction(async tx=>{
      const [current]=await tx.execute(sql`
        SELECT s.rental_slot,concat_ws(' ',s.name,CASE WHEN strpos(lower(s.name),lower(trim(s.model::text)))=0 THEN s.model END) AS vehicle
        FROM rentals r JOIN scooters s ON s.id=r.scooter_id
        WHERE r.id=${rental} AND r.scooter_id=${scooter} AND r.client_id=${client} AND r.status='active' FOR UPDATE OF r`);
      const [already]=await tx.execute(sql`
        SELECT id FROM stock_rental_requests WHERE token=${token} AND created_by=${req.user.userId}
          AND rental_id=${rental} AND scooter_id=${scooter} AND client_id=${client} AND complaint=${complaint}`);
      if(already)return {id:already.id};
      if(!current)return {message:"Аренда или техника изменилась. Выберите аренду заново."};
      const [row]=await tx.execute(sql`
        INSERT INTO stock_rental_requests(token,rental_id,scooter_id,client_id,complaint,vehicle,slot,created_by)
        VALUES(${token},${rental},${scooter},${client},${complaint},${current.vehicle},${current.rental_slot},${req.user.userId})
        ON CONFLICT DO NOTHING RETURNING id`);
      if(!row)return {message:"Заявка на эту технику уже есть. Проверьте очередь и текущие ремонты."};
      await logActivity(req,{entity:"scooter",entityId:scooter,action:"rental_service_requested",
        summary:`Заявка №${row.id} · ${current.vehicle} · аренда №${rental} · ${complaint}`,
        meta:{clientId:client,scooterId:scooter,rentalId:rental,requestId:row.id,slot:current.rental_slot}},tx);
      return {id:row.id};
    });
    if("message" in result)return reply.code(409).send(result);
    return result;
  });
  app.get("/tasks",async(req)=>{
    const actor=req.user.userId, mechanic=req.user.role==="mechanic";
    const withCustomer=["director","creator","admin"].includes(req.user.role);
    const tasks=await db.execute(sql`
      WITH queue AS (
        SELECT 'fleet' AS source,j.id, j.id AS number,
          concat_ws(' ',s.name,CASE WHEN strpos(lower(s.name),lower(trim(s.model::text)))=0 THEN s.model END) AS vehicle, j.breakdown_reason AS description,
          j.stock_assignee AS employee, j.started_at AS opened,
          (SELECT coalesce(sum(m.amount),0)::int FROM stock_moves m WHERE m.kind='doc_out'
            AND m.payload->>'action'='repair_use' AND m.payload->>'job'=j.id::text) AS installed,
          ${withCustomer?sql`c.name`:sql`NULL::text`} AS "customerName",j.rental_id AS "rentalId",
          j.scooter_id AS "scooterId",coalesce(q.slot,s.rental_slot) AS slot,q.id AS "requestId",
          q.opened AS "reportedAt",q.received_at AS "receivedAt",false AS "onRent"
        FROM repair_jobs j JOIN scooters s ON s.id=j.scooter_id
          LEFT JOIN stock_rental_requests q ON q.job_id=j.id
          LEFT JOIN rentals r ON r.id=j.rental_id LEFT JOIN clients c ON c.id=r.client_id
        WHERE j.status='in_progress'
        UNION ALL
        SELECT 'rental',q.id,q.id,q.vehicle,q.complaint,q.stock_assignee,q.opened,NULL,
          ${withCustomer?sql`c.name`:sql`NULL::text`},q.rental_id,q.scooter_id,q.slot,q.id,q.opened,NULL,
          (r.status='active' AND r.scooter_id=q.scooter_id)
        FROM stock_rental_requests q JOIN clients c ON c.id=q.client_id JOIN rentals r ON r.id=q.rental_id WHERE q.job_id IS NULL
        UNION ALL
        SELECT 'service',o.id,o.number,o.vehicle,o.complaint,o.stock_assignee,o.accepted_at,
          (SELECT coalesce(sum(m.amount),0)::int FROM stock_moves m WHERE m.kind='doc_out'
            AND m.payload->>'action'='repair_use' AND m.payload->>'service'=o.id::text),
          ${withCustomer?sql`o.customer_name`:sql`NULL::text`},NULL,NULL,NULL,NULL,NULL,NULL,false
        FROM service_orders o WHERE o.status='in_work'
      )
      SELECT q.*,u.name AS assignee FROM queue q LEFT JOIN users u ON u.id=q.employee
      WHERE ${mechanic?sql`q.employee IS NULL OR q.employee=${actor}`:sql`true`}
      ORDER BY q.opened DESC,q.source,q.id DESC`);
    const [stats]=await db.execute(sql`SELECT count(*) FILTER(WHERE decided IS NULL)::int AS count,
      max(id)::text AS latest,max(decided)::text AS decision FROM stock_part_requests
      WHERE ${mechanic?sql`employee=${actor}`:sql`true`}`);
    const [queue]=["director","creator"].includes(req.user.role)?
      await db.execute(sql`SELECT count(*)::int AS count FROM stock_deletions WHERE status='waiting'`):[];
    return {tasks,requests:stats,deletions:Number(queue?.count??0)};
  });
  app.post("/tasks/take",async(req,reply)=>{
    if(req.user.role!=="mechanic"||(req.headers["x-stock-preview"]!==undefined&&!supervisors.has(req)))
      return reply.code(403).send({message:"Взять заявку можно только из учётной записи механика"});
    const p=z.object({source:z.enum(["fleet","service","rental"]),id}).strict().safeParse(req.body);
    if(!p.success)return reply.code(400).send({message:"Проверьте заявку"});
    const {source,id:task}=p.data,actor=req.user.userId;
    const fleet=source==="fleet";
    const pending=source==="rental";
    const table=fleet?sql`repair_jobs`:pending?sql`stock_rental_requests`:sql`service_orders`;
    const active=pending?sql`job_id IS NULL`:sql`status=${fleet?"in_progress":"in_work"}`;
    const result=await db.transaction(async tx=>{
      const [current]=await tx.execute(sql`SELECT stock_assignee,${pending?sql`scooter_id`:sql`NULL AS scooter_id`} FROM ${table} WHERE id=${task} AND ${active} FOR UPDATE`);
      if(!current)return false;
      if(current.stock_assignee!=null)return Number(current.stock_assignee)===actor;
      await tx.execute(sql`UPDATE ${table} SET stock_assignee=${actor}${pending?sql``:sql`,updated_at=now()`} WHERE id=${task}`);
      if(pending){
        await logActivity(req,{entity:"scooter",entityId:Number(current.scooter_id),action:"updated",
          meta:{previewDirector:supervisors.get(req)},summary:`Механик принял заявку №${task} по аренде`},tx);
        return true;
      }
      await logActivity(req,{entity:fleet?"repair_job":"service_order",entityId:task,action:"updated",
        meta:{previewDirector:supervisors.get(req)},summary:`Механик принял ${fleet?"ремонт парка":"заказ на обслуживание"} №${task}`},tx);
      return true;
    });
    if(!result)return reply.code(409).send({message:"Заявку уже взяли или закрыли. Обновите список."});
    return {ok:true};
  });
  app.post("/locations/edit",{preHandler:requireRole("director")},async(req,reply)=>{
    const p=z.object({id,name:z.string().trim().min(1).max(90),avatar:z.number().int().min(3).max(5),
      original:z.string(),previous:z.number().int().min(3).max(5)}).strict().safeParse(req.body);
    if(!p.success)return reply.code(400).send({message:"Проверьте название и изображение склада"});
    const {id:location,name,avatar,original,previous}=p.data;
    try{
      const changed=await db.transaction(async tx=>{
        const [row]=await tx.execute(sql`UPDATE stock_locations SET name=${name},avatar=${avatar}
          WHERE id=${location} AND name=${original} AND coalesce(avatar,CASE WHEN workshop THEN 4 ELSE 3 END)=${previous}
          RETURNING id,name,avatar`);
        if(row)await logActivity(req,{entity:"stock_location",entityId:location,action:"updated",
          summary:`Изменён склад «${original}» → «${name}»`},tx);
        return row;
      });
      if(!changed)return reply.code(409).send({message:"Склад уже изменён. Обновите список."});
      return changed;
    }catch(error){
      if(((error as any).cause??error).code==="23505")return reply.code(409).send({message:"Такой склад уже есть"});
      throw error;
    }
  });
}
