import type { FastifyRequest } from "fastify";
import { sql } from "drizzle-orm";
import type { db } from "../db/index.js";
import { logActivity } from "../services/activityLog.js";
import { ensureRepairJobForScooter } from "./repair-jobs.js";

type Tx=Parameters<Parameters<typeof db.transaction>[0]>[0];

// Берём именно завершённый отрезок поездки. После замены rentals.scooter_id уже другой.
export async function registerBreakdown(tx:Tx,req:FastifyRequest,scooter:number,reason?:string|null,rental?:number,receivedAt?:Date){
  const [bike]=await tx.execute(sql`SELECT name,rental_slot FROM scooters WHERE id=${scooter} FOR UPDATE`);
  if(!bike)throw new Error("Скутер не найден");
  const [last]=await tx.execute(sql`
    SELECT r.id,r.client_id,c.name,d.at FROM rentals r JOIN clients c ON c.id=r.client_id
    JOIN LATERAL (
      SELECT coalesce((SELECT max(a.created_at) FROM activity_log a
        WHERE a.entity='rental' AND a.entity_id=r.id AND a.action='completed'),r.end_actual_at) AS at WHERE r.scooter_id=${scooter} AND r.status='completed'
      UNION ALL SELECT sw.swap_at FROM scooter_swaps sw WHERE sw.rental_id=r.id AND sw.prev_scooter_id=${scooter}
    ) d ON true
    WHERE ${rental?sql`r.id=${rental}`:sql`d.at IS NOT NULL AND d.at<=clock_timestamp()`}
    ORDER BY d.at DESC NULLS LAST,r.id DESC LIMIT 1`);
  const rentalId=rental??(last?Number(last.id):null);
  const [pending]=rentalId?await tx.execute(sql`
    SELECT id,stock_assignee,complaint,opened FROM stock_rental_requests
    WHERE rental_id=${rentalId} AND scooter_id=${scooter} AND job_id IS NULL FOR UPDATE`):[];
  const problem=[...new Set([String(pending?.complaint??""),reason?.trim()].filter(Boolean))].join(" · ");
  const job=await ensureRepairJobForScooter({scooterId:scooter,rentalId,createdByUserId:req.user.userId,breakdownReason:problem},tx);
  // При обычной сдаче end_actual_at хранит условный полдень. Момент приёмки берём из транзакции.
  const at=receivedAt?.toISOString()??last?.at??null;
  if(pending){
    await tx.execute(sql`UPDATE stock_rental_requests SET job_id=${job},received_at=${at} WHERE id=${pending.id}`);
    if(pending.stock_assignee!=null)await tx.execute(sql`UPDATE repair_jobs SET stock_assignee=${pending.stock_assignee} WHERE id=${job} AND stock_assignee IS NULL`);
  }
  const who=last?` · аренда №${last.id} · последний арендатор ${last.name}`:"";
  await logActivity(req,{entity:"repair_job",entityId:job,action:"breakdown_registered",
    summary:`В ремонт · ${bike.name}${bike.rental_slot?" №"+bike.rental_slot:""}${who}${problem?" · "+problem:""}`,
    meta:{scooterId:scooter,rentalId,clientId:last?.client_id??null,requestId:pending?.id??null,
      receivedAt:at,reportedAt:pending?.opened??null,problem,slot:bike.rental_slot}},tx);
  return job;
}
