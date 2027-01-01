import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { requireRole } from "../auth/plugin.js";
import { db } from "../db/index.js";
import { logActivity } from "../services/activityLog.js";

const id=z.number().int().positive().safe();

// Keep CRM service mechanics (payroll) and the account doing the work separate.
export function registerTasks(app:FastifyInstance){
  app.get("/tasks",async(req)=>{
    const actor=req.user.userId, mechanic=req.user.role==="mechanic";
    const withCustomer=["director","creator","admin"].includes(req.user.role);
    const tasks=await db.execute(sql`
      WITH queue AS (
        SELECT 'fleet' AS source,j.id, j.id AS number,
          concat_ws(' ',s.name,s.model) AS vehicle, j.breakdown_reason AS description,
          j.stock_assignee AS employee, j.started_at AS opened,
          (SELECT coalesce(sum(w.used),0)::int FROM stock_workshop_lines w WHERE w.job=j.id) AS installed,
          NULL::text AS "customerName"
        FROM repair_jobs j JOIN scooters s ON s.id=j.scooter_id WHERE j.status='in_progress'
        UNION ALL
        SELECT 'service',o.id,o.number,o.vehicle,o.complaint,o.stock_assignee,o.accepted_at,NULL,
          ${withCustomer?sql`o.customer_name`:sql`NULL::text`}
        FROM service_orders o WHERE o.status='in_work'
      )
      SELECT q.*,u.name AS assignee FROM queue q LEFT JOIN users u ON u.id=q.employee
      WHERE ${mechanic?sql`q.employee IS NULL OR q.employee=${actor}`:sql`true`}
      ORDER BY q.opened DESC,q.source,q.id DESC`);
    return {tasks};
  });
  app.post("/tasks/take",async(req,reply)=>{
    if(req.user.role!=="mechanic"||req.headers["x-stock-preview"]!==undefined)
      return reply.code(403).send({message:"Взять заявку можно только из учётной записи механика"});
    const p=z.object({source:z.enum(["fleet","service"]),id}).strict().safeParse(req.body);
    if(!p.success)return reply.code(400).send({message:"Проверьте заявку"});
    const {source,id:task}=p.data,actor=req.user.userId;
    const fleet=source==="fleet";
    const table=fleet?sql`repair_jobs`:sql`service_orders`;
    const status=fleet?"in_progress":"in_work";
    const result=await db.transaction(async tx=>{
      const [current]=await tx.execute(sql`SELECT stock_assignee FROM ${table} WHERE id=${task} AND status=${status} FOR UPDATE`);
      if(!current)return false;
      if(current.stock_assignee!=null)return Number(current.stock_assignee)===actor;
      await tx.execute(sql`UPDATE ${table} SET stock_assignee=${actor},updated_at=now() WHERE id=${task}`);
      await logActivity(req,{entity:fleet?"repair_job":"service_order",entityId:task,action:"updated",
        summary:`Механик принял ${fleet?"ремонт парка":"заказ на обслуживание"} №${task}`},tx);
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
