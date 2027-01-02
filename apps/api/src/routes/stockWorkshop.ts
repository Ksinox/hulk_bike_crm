import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "../db/index.js";
import { requireRole } from "../auth/plugin.js";
import { logActivity } from "../services/activityLog.js";

type Tx=Parameters<Parameters<typeof db.transaction>[0]>[0];
const id=z.number().int().positive().safe();
const qty=id.max(100000);
const request=z.object({location:id,token:z.string().uuid(),recipient:id.optional(),
  job:id.optional(),memo:z.string().trim().max(300).default(""),
  lines:z.array(z.object({part:id,amount:qty}).strict()).min(1).max(100)}).strict();
class Invalid extends Error {
  constructor(message:string, readonly status=409){super(message)}
}
function check(ok:unknown,msg:string,status=409):asserts ok {if(!ok)throw new Invalid(msg,status)}
async function write(reply:FastifyReply,fn:(tx:Tx)=>Promise<string>){
  try{return {ok:true,outcome:await db.transaction(fn)}}
  catch(e){if(e instanceof Invalid)return reply.code(e.status).send({message:e.message});throw e}
}
async function lockToken(tx:Tx,actor:number,token:string){
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${actor+":"+token},0))`);
}
async function repair(tx:Tx,job:number,mechanicId?:number){
  const [r]=await tx.execute(sql`SELECT id,stock_assignee FROM repair_jobs WHERE id=${job} AND status='in_progress' FOR SHARE`);
  check(r,"Ремонт уже закрыт или удалён");
  check(!mechanicId||r!.stock_assignee==null||Number(r!.stock_assignee)===mechanicId,"Этот ремонт у другого механика",403);
}
export async function waitingQuantity(tx:Tx,part:number,loc:number,ignore?:string){
  const [row]=await tx.execute(sql`SELECT coalesce(sum(l.proposed),0)::int AS waiting
    FROM stock_workshop_lines l JOIN stock_moves m ON m.id=l.movement
    WHERE m.part=${part} AND m.other_location_id=${loc} AND l.proposed IS NOT NULL
      AND l.movement<>${ignore??"0"}::bigint`);
  return Number(row!.waiting);
}
async function balance(tx:Tx,part:number,loc:number,delta:number,ignore?:string){
  const [p]=await tx.execute(sql`SELECT quantity FROM stock_parts WHERE id=${part} AND archived_at IS NULL FOR UPDATE`);
  check(p,"Товар недоступен");
  const [row]=loc===1?[p]:await tx.execute(sql`SELECT quantity FROM stock_location_balances WHERE part=${part} AND location_id=${loc}`);
  const n=Number(row?.quantity??0)+delta;
  check(n>=0&&n<=1000000000,"Проверьте доступный остаток и количество");
  if(delta<0&&loc!==1)check(n>=await waitingQuantity(tx,part,loc,ignore),"Часть деталей ожидает согласования");
  if(loc===1)await tx.execute(sql`UPDATE stock_parts SET quantity=${n} WHERE id=${part}`);
  else await tx.execute(sql`INSERT INTO stock_location_balances(part,location_id,quantity) VALUES (${part},${loc},${n})
    ON CONFLICT(part,location_id) DO UPDATE SET quantity=excluded.quantity`);
  return n;
}
async function transfer(tx:Tx,actor:number,token:string,part:number,source:number,dest:number,amount:number,payload:string){
  const out=await balance(tx,part,source,-amount),into=await balance(tx,part,dest,amount),pair=randomUUID();
  const [move]=await tx.execute(sql`INSERT INTO stock_moves(actor,token,payload,part,kind,amount,balance,location_id,other_location_id,pair_id)
    VALUES(${actor},${token},${payload}::jsonb,${part},'transfer_out',${amount},${out},${source},${dest},${pair}) RETURNING id`);
  await tx.execute(sql`INSERT INTO stock_moves(actor,token,payload,part,kind,amount,balance,location_id,other_location_id,pair_id)
    VALUES(${actor},${randomUUID()},${payload}::jsonb,${part},'transfer_in',${amount},${into},${dest},${source},${pair})`);
  return move!.id;
}
export async function dispatch(req:FastifyRequest,reply:FastifyReply,raw:unknown,supervisor?:number){
  const parsed=request.safeParse(raw);
  if(!parsed.success)return reply.code(400).send({message:"Проверьте количество, склад и получателя"});
  const input=parsed.data,{lines,job,token,location}=input,actor=req.user.userId;
  const recipient=input.recipient??actor;
  if(req.user.role==="mechanic"&&actor!==recipient)return reply.code(403).send({message:"Можно взять только на своё имя"});
  if(new Set(lines.map(x=>x.part)).size!==lines.length)return reply.code(400).send({message:"Объедините одинаковые позиции"});
  // Для передачи в мастерскую нет персонального получателя. В старой схеме
  // recipient обязателен, поэтому признак хранится в неизменяемом движении.
  const shared=req.user.role!=="mechanic"&&!input.recipient&&!job;
  const payload=JSON.stringify({...input,recipient,action:"workshop",previewDirector:supervisor,...(shared?{toWorkshop:true}:{})});
  return write(reply,async tx=>{
    await lockToken(tx,actor,token);
    const [existing]=await tx.execute(sql`SELECT payload=${payload}::jsonb AS ok FROM stock_moves WHERE actor=${actor} AND token=${token}`);
    if(existing){check(existing.ok,"Номер операции уже занят");return "transferred"}
    const [user]=await tx.execute(sql`SELECT 1 FROM users WHERE id=${recipient} AND active AND (role='mechanic' OR id=${actor}) FOR SHARE`);
    check(user,"Выберите действующего механика");
    if(job)await repair(tx,job);
    const [shop]=await tx.execute(sql`SELECT id FROM stock_locations WHERE workshop`);
    const [from]=await tx.execute(sql`SELECT id FROM stock_locations WHERE id=${location} AND NOT workshop`);
    check(shop&&from,"Выберите исходный склад");
    for(const [i,l] of [...lines].sort((a,b)=>a.part-b.part).entries()){
      const movement=await transfer(tx,actor,i?randomUUID():token,l.part,location,Number(shop.id),l.amount,payload);
      await tx.execute(sql`INSERT INTO stock_workshop_lines(movement,recipient,job) VALUES (${movement},${recipient},${job??null})`);
    }
    return "transferred";
  });
}
const modes=z.enum(["own","staff","approval"]);
const action=z.object({token:z.string().uuid(),movement:z.string().regex(/^[1-9][0-9]{0,17}$/),
  action:z.enum(["use","approve","reject","return"]),amount:qty,job:id.optional(),service:id.optional(),revision:z.string().min(1).max(80)}).strict();
export function registerWorkshop(app:FastifyInstance,supervisors:WeakMap<object,number>){
  registerPartRequests(app,supervisors);
  app.get("/jobs",async()=>db.execute(sql`SELECT j.id::text,j.scooter_id::text,s.name,s.model FROM repair_jobs j JOIN scooters s ON s.id=j.scooter_id WHERE j.status='in_progress' ORDER BY j.id DESC`));
  app.post("/workshop/dispatch",(req,reply)=>dispatch(req,reply,req.body,supervisors.get(req)));
  app.post("/workshop/policy",{preHandler:requireRole("director")},async(req,reply)=>{
    const parsed=z.object({mode:modes}).strict().safeParse(req.body);
    if(!parsed.success)return reply.code(400).send({message:"Выберите режим подтверждения"});
    await db.transaction(async tx=>{
      await tx.execute(sql`UPDATE stock_workshop_policy SET mode=${parsed.data.mode},changed_by=${req.user.userId},changed_at=clock_timestamp() WHERE singleton`);
      await logActivity(req,{entity:"stock_location",entityId:Number((await tx.execute(sql`SELECT id FROM stock_locations WHERE workshop`))[0]!.id),action:"updated",summary:"Подтверждение расхода на ремонт · "+parsed.data.mode},tx);
    });
    return {ok:true};
  });
  app.get("/workshop",async(req,reply)=>{
    const query=z.object({job:z.coerce.number().int().positive().safe().optional()}).strict().safeParse(req.query);
    if(!query.success)return reply.code(400).send({message:"Проверьте номер ремонта"});
    const {userId,role}=req.user;
    const [policy]=await db.execute(sql`SELECT mode FROM stock_workshop_policy WHERE singleton`);
    const staff=role==="mechanic"?[]:await db.execute(sql`SELECT id::text,name FROM users WHERE active AND role='mechanic' ORDER BY name,id`);
    const lines=await db.execute(sql`SELECT l.movement::text,l.recipient::text,l.job::text,l.service::text,so.number AS "serviceNumber",l.used,l.returned,l.proposed,
      l.updated_at::text AS revision, coalesce(m.payload->>'toWorkshop'='true',false) AS shared,
      CASE WHEN m.payload->>'toWorkshop'='true' THEN 'Мастерская' ELSE r.name END AS receiver,u.name AS issuer, coalesce(s.name,so.vehicle) AS scooter,coalesce(j.status,so.status) AS status,
      m.created_at,m.part,p.name,p.sku,m.amount,w.name AS origin,coalesce(b.quantity,0) AS available,
      greatest(coalesce(b.quantity,0)-coalesce(h.held,0),0) AS free,
      m.amount-l.used-l.returned AS remaining, (m.payload ? 'previewDirector') AS tested
      FROM stock_workshop_lines l JOIN stock_moves m ON m.id=l.movement
      JOIN users r ON r.id=l.recipient JOIN users u ON u.id=m.actor
      JOIN stock_locations w ON w.id=m.location_id JOIN stock_parts p ON p.id=m.part
      LEFT JOIN stock_location_balances b ON b.part=m.part AND b.location_id=m.other_location_id
      LEFT JOIN (SELECT m.part,m.other_location_id,sum(l.proposed)::int AS held
        FROM stock_workshop_lines l JOIN stock_moves m ON m.id=l.movement
        WHERE l.proposed IS NOT NULL GROUP BY m.part,m.other_location_id
      ) h ON h.part=m.part AND h.other_location_id=m.other_location_id
      LEFT JOIN service_orders so ON so.id=l.service LEFT JOIN repair_jobs j ON j.id=l.job LEFT JOIN scooters s ON s.id=j.scooter_id
      WHERE ${role==="mechanic"?sql`(l.recipient=${userId} OR m.payload->>'toWorkshop'='true')`:sql`true`}
      AND ${query.data.job?sql`l.job=${query.data.job}`:sql`true`}
      ORDER BY l.proposed IS NOT NULL DESC,l.movement DESC`);
    return {mode:policy!.mode,staff,lines};
  });
  app.post("/workshop/action",async(req,reply)=>{
    const parsed=action.safeParse(req.body);
    if(!parsed.success)return reply.code(400).send({message:"Проверьте количество и операцию"});
    const {userId:actor,role}=req.user,mechanic=role==="mechanic",director=["director","creator"].includes(role);
    const input=parsed.data,{action:kind,amount,movement,token}=input;
    const payload=JSON.stringify({...input,previewDirector:supervisors.get(req)});
    return write(reply,async tx=>{
      await lockToken(tx,actor,token);
      const [old]=await tx.execute(sql`SELECT input=${payload}::jsonb AS same,outcome FROM stock_workshop_actions WHERE actor=${actor} AND token=${token}`);
      if(old){check(old.same,"Номер операции уже занят");return String(old.outcome)}
      const [policy]=await tx.execute(sql`SELECT mode FROM stock_workshop_policy WHERE singleton FOR SHARE`);
      const [l]=await tx.execute(sql`SELECT l.*,l.updated_at::text AS revision,m.amount,m.part,m.location_id AS origin,m.other_location_id AS shop,(m.payload ? 'request') AS bound,m.payload->>'toWorkshop'='true' AS shared
        FROM stock_workshop_lines l JOIN stock_moves m ON m.id=l.movement WHERE l.movement=${movement} FOR UPDATE OF l`);
      check(l&&(!mechanic||l.shared||Number(l.recipient)===actor),"Нет доступа к этой выдаче",403);
      check(l.revision===input.revision,"Выдача изменилась. Обновите список.");
      check(amount<=Number(l.amount)-Number(l.used)-Number(l.returned),"Количество больше доступного по выдаче");
      const approval=kind==="approve"||kind==="reject";
      if(approval){
        check(director,"Подтверждение доступно директору",403);
        check(l.proposed===amount,"Проверьте заявку");
      }else check(l.proposed===null,"Дождитесь решения директора");
      const job=Number(l.job??input.job??0);
      check(!input.job||job===input.job,"Указан другой ремонт");
      const service=Number(l.service??input.service??0);
      check(!service||!job,"Выберите один ремонт");
      check(!input.service||service===input.service,"Выбран другой заказ");
      if(kind!=="use")check((!input.service||!!l.service)&&(!input.job||!!l.job),"Ремонт определяется по выдаче");
      const event=JSON.stringify({action:kind==="return"?"workshop_return":"repair_use",movement,job:job||undefined,service:service||undefined,recipient:l.shared?actor:l.recipient,previewDirector:supervisors.get(req)});
      let outcome:string=kind;
      if(kind==="return"){
        await transfer(tx,actor,token,Number(l.part),Number(l.shop),Number(l.origin),amount,event);
        await tx.execute(sql`UPDATE stock_workshop_lines SET returned=returned+${amount},updated_at=clock_timestamp() WHERE movement=${movement}`);
      }else if(kind==="reject"){
        await tx.execute(sql`UPDATE stock_workshop_lines SET proposed=null,service=CASE WHEN ${!!l.bound} THEN service END,job=CASE WHEN ${!!l.shared} THEN NULL ELSE job END,decision_by=${actor},updated_at=clock_timestamp() WHERE movement=${movement}`);
      }else{
        check(!mechanic||policy!.mode!=="staff","Списание доступно директору и администратору",403);
        check(job||service,"Выберите ремонт");
        if(service){
          const [o]=await tx.execute(sql`SELECT stock_assignee FROM service_orders WHERE id=${service} AND status='in_work' FOR SHARE`);
          check(o?.stock_assignee,"Сначала механик должен взять заказ в работу");
          check(!mechanic||Number(o.stock_assignee)===actor,"Этот заказ у другого механика",403);
        }else await repair(tx,job,mechanic?actor:undefined);
        if(mechanic&&policy!.mode==="approval"){
          await tx.execute(sql`SELECT id FROM stock_parts WHERE id=${l.part} FOR UPDATE`);
          const [b]=await tx.execute(sql`SELECT quantity FROM stock_location_balances WHERE part=${l.part} AND location_id=${l.shop} FOR UPDATE`);
          check(Number(b?.quantity??0)-await waitingQuantity(tx,Number(l.part),Number(l.shop))>=amount,"В мастерской не хватает деталей");
          await tx.execute(sql`UPDATE stock_workshop_lines SET job=${job||null},service=${service||null},proposed=${amount},proposed_by=${actor},updated_at=clock_timestamp() WHERE movement=${movement}`);
          outcome="pending";
        }else{
          const n=await balance(tx,Number(l.part),Number(l.shop),-amount,movement);
          await tx.execute(sql`INSERT INTO stock_moves(actor,token,payload,part,kind,amount,balance,location_id)
            VALUES(${actor},${token},${event}::jsonb,${l.part},'doc_out',${amount},${n},${l.shop})`);
          await tx.execute(sql`UPDATE stock_workshop_lines SET used=used+${amount},service=CASE WHEN ${!!l.bound} THEN service END,
            job=CASE WHEN ${!!l.shared} AND used+returned+${amount}<${Number(l.amount)} THEN NULL ELSE ${job||null}::bigint END,proposed=null,decision_by=${actor},updated_at=clock_timestamp() WHERE movement=${movement}`);
          outcome="used";
        }
      }
      await tx.execute(sql`INSERT INTO stock_workshop_actions(actor,token,movement,input,outcome)
        VALUES(${actor},${token},${movement},${payload}::jsonb,${outcome})`);
      return outcome;
    });
  });
}

// Выдача — отдельное перемещение по запросу механика. Расход оформляется позднее.
function registerPartRequests(app:FastifyInstance,supervisors:WeakMap<object,number>){
  app.get("/part-requests",async req=>{
    const actor=req.user.userId;
    const items=await db.execute(sql`SELECT r.id,CASE WHEN r.job IS NULL THEN 'service' ELSE 'fleet' END AS source,
       coalesce(r.job,r.service) AS task,coalesce(s.name,o.vehicle) AS vehicle,r.part,p.name,p.sku,r.amount,r.employee,
       u.name AS mechanic,r.created,CASE WHEN r.decided IS NULL THEN 'waiting'
       WHEN r.movement IS NULL THEN 'rejected' ELSE 'issued' END AS status,
       CASE WHEN p.archived_at IS NULL THEN p.quantity ELSE 0 END AS available
      FROM stock_part_requests r JOIN stock_parts p ON p.id=r.part JOIN users u ON u.id=r.employee
      LEFT JOIN repair_jobs j ON j.id=r.job LEFT JOIN scooters s ON s.id=j.scooter_id LEFT JOIN service_orders o ON o.id=r.service
      WHERE ${req.user.role==="mechanic"?sql`r.employee=${actor}`:sql`true`}
        AND (r.decided IS NULL OR j.status='in_progress' OR o.status='in_work')
      ORDER BY r.decided IS NULL DESC,r.id DESC`);
    return {items};
  });
  const input=z.object({source:z.enum(["service","fleet"]),task:id,part:id,amount:qty,token:z.string().uuid()}).strict();
  app.post("/part-requests",async(req,reply)=>{
    if(req.user.role!=="mechanic")return reply.code(403).send({message:"Запросить деталь может механик"});
    const body=input.safeParse(req.body);
    if(!body.success)return reply.code(400).send({message:"Проверьте деталь и количество"});
    const {source,task,part,amount,token}=body.data,actor=req.user.userId,fleet=source==="fleet";
    return write(reply,async tx=>{
      await lockToken(tx,actor,token);
      const [old]=await tx.execute(sql`SELECT * FROM stock_part_requests WHERE employee=${actor} AND token=${token}`);
      if(old){
        check(Number(old.part)===part&&Number(old[fleet?"job":"service"])===task&&old.amount===amount,"Номер запроса уже занят");
        return "accepted";
      }
      const [current]=await tx.execute(sql`SELECT id FROM ${fleet?sql`repair_jobs`:sql`service_orders`}
        WHERE id=${task} AND stock_assignee=${actor} AND status=${fleet?"in_progress":"in_work"} FOR SHARE`);
      check(current,"Сначала возьмите этот ремонт в работу",403);
      const [item]=await tx.execute(sql`SELECT id FROM stock_parts WHERE id=${part} AND archived_at IS NULL AND quantity>=${amount} FOR SHARE`);
      check(item,"Недостаточно деталей на основном складе");
      const [row]=await tx.execute(sql`INSERT INTO stock_part_requests(employee,token,job,service,part,amount,preview_director)
        VALUES(${actor},${token},${fleet?task:null},${fleet?null:task},${part},${amount},${supervisors.get(req)??null})
        ON CONFLICT DO NOTHING RETURNING id`);
      check(row,"Эта деталь уже запрошена для ремонта");
      await logActivity(req,{entity:"stock_part",entityId:part,action:"updated",summary:`Запрошено ${amount} шт. со склада`,
        meta:{source,task,request:row.id,previewDirector:supervisors.get(req)}},tx);
      return "accepted";
    });
  });
  app.post("/part-requests/decision",{preHandler:requireRole("admin","director")},async(req,reply)=>{
    const data=z.object({id,approve:z.boolean()}).strict().safeParse(req.body);
    if(!data.success)return reply.code(400).send({message:"Проверьте запрос"});
    const actor=req.user.userId,{id:key,approve}=data.data;
    return write(reply,async tx=>{
      const [r]=await tx.execute(sql`SELECT * FROM stock_part_requests WHERE id=${key} FOR UPDATE`);
      check(r,"Запрос не найден",404);
      if(r.decided){check(!!r.movement===approve,"Решение уже принято");return approve?"issued":"rejected"}
      const fleet=r.job!=null,recipient=Number(r.employee),part=Number(r.part),amount=Number(r.amount);
      let movement:unknown=null;
      if(approve){
        const [task]=await tx.execute(sql`SELECT t.id FROM ${fleet?sql`repair_jobs`:sql`service_orders`} t JOIN users u ON u.id=t.stock_assignee
          WHERE t.id=${r.job??r.service} AND t.status=${fleet?"in_progress":"in_work"} AND u.active
          AND u.role='mechanic' AND u.id=${recipient} FOR SHARE`);
        check(task,"Ремонт закрыт или исполнитель изменился. Отклоните запрос.");
        const [shop]=await tx.execute(sql`SELECT id FROM stock_locations WHERE workshop`);
        check(shop,"Склад мастерской не найден");
        const payload=JSON.stringify({action:"workshop",request:key,recipient,job:r.job,service:r.service,previewDirector:r.preview_director});
        movement=await transfer(tx,actor,randomUUID(),part,1,Number(shop.id),amount,payload);
        await tx.execute(sql`INSERT INTO stock_workshop_lines(movement,recipient,job,service)
          VALUES(${movement},${recipient},${r.job},${r.service})`);
      }
      await tx.execute(sql`UPDATE stock_part_requests SET decided=now(),decision_by=${actor},movement=${movement} WHERE id=${key}`);
      await logActivity(req,{entity:"stock_part",entityId:part,action:"updated",
        summary:approve?`Выдано в мастерскую ${amount} шт.`:"Запрос на выдачу отклонён",meta:{request:key,recipient,movement}},tx);
      return approve?"issued":"rejected";
    });
  });
}
