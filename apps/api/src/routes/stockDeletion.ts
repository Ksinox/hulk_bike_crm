import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { logActivity } from "../services/activityLog.js";
import { archiveReview } from "./stockArchive.js";

type Tx=Parameters<Parameters<typeof db.transaction>[0]>[0];
type Balance={id:number,name:string,quantity:number};
const id=z.number().int().positive().safe();
const body=z.object({action:z.enum(["request","delete","reject","restore"]),part:id,id:id.nullish(),
  reason:z.string().trim().max(500).optional(),revision:z.string().min(1).max(4000)}).strict();
class Conflict extends Error {}

async function details(tx:Tx,part:number,actor:number,lock=false){
  const [p]=await tx.execute(sql`SELECT id AS part,name,sku,detail_version,archived_at,
    EXISTS(SELECT 1 FROM stock_part_photos WHERE part=p.id) AS has_photo
    FROM stock_parts p WHERE id=${part} ${lock?sql`FOR UPDATE`:sql``}`);
  if(!p)return;
  const [d]=await tx.execute(sql`SELECT d.id,d.status,d.reason,d.created,d.balances,u.name AS author
    FROM stock_deletions d JOIN users u ON d.author=u.id WHERE d.part=${part} AND d.status IN ('waiting','deleted')
    ORDER BY d.id DESC LIMIT 1`);
  if(p.archived_at&&d?.status!=="deleted")return;
  const live=await archiveReview(tx,part,actor);
  const [busy]=await tx.execute(sql`SELECT EXISTS(SELECT 1 FROM stock_workshop_lines l JOIN stock_moves m ON m.id=l.movement
    WHERE m.part=${part} AND m.amount>l.used+l.returned) AS workshop,
    EXISTS(SELECT 1 FROM stock_part_requests r WHERE r.part=${part} AND r.decided IS NULL) AS pending,
    (SELECT max(id) FROM stock_moves WHERE part=${part}) AS last`);
  const blocked=busy?.pending?"Сначала решите запрос на выдачу этой детали.":busy?.workshop||live.issues.length?
    "Деталь выдана. Сначала завершите установку или верните остаток.":live.reference?"Товар используется в незавершённой операции.":null;
  const balances:Balance[]=p.archived_at?d!.balances as Balance[]:
    live.balances.map(b=>({id:Number(b.id),name:String(b.name),quantity:Number(b.quantity)}));
  const revision=JSON.stringify([p.detail_version,busy?.last,d?.id,d?.status,p.archived_at]);
  return {...p,name:String(p.name),id:d?.id??null,status:d?.status??"active",author:d?.author??null,reason:d?.reason??null,
    created:d?.created??null,revision,balances,total:balances.reduce((n,b)=>n+b.quantity,0),blocked};
}

export function registerDeletions(app:FastifyInstance){
  app.get("/deletions",async(req,reply)=>{
    if(req.user.role==="mechanic")return reply.code(403).send({message:"Недоступно"});
    const q=z.object({part:z.coerce.number().int().positive().safe().optional(),summary:z.literal("1").optional()}).safeParse(req.query);
    if(!q.success)return reply.code(400).send({message:"Проверьте товар"});
    if(q.data.summary){
      const [row]=await db.execute(sql`SELECT count(*)::int AS waiting FROM stock_deletions WHERE status='waiting'`);
      return {waiting: Number(row?.waiting??0),items:[]};
    }
    const items=await db.transaction(async tx=>{
      const list=q.data.part?[{part:q.data.part}]:await tx.execute(sql`SELECT part FROM stock_deletions
        WHERE status IN ('waiting','deleted') ORDER BY status='waiting' DESC,id DESC`);
      const result=[];
      for(const row of list){
        const d=await details(tx,Number(row.part),req.user.userId);
        if(d)result.push(d);
      }
      return result;
    },{isolationLevel:"repeatable read",accessMode:"read only"});
    return {items};
  });
  app.post("/deletions",async(req,reply)=>{
    const parsed=body.safeParse(req.body);
    if(!parsed.success)return reply.code(400).send({message:"Обновите карточку и проверьте причину"});
    const {action,part,id:key,revision,reason}=parsed.data;
    const {role,userId:actor}=req.user;
    if(action==="request"?role!=="admin":!["director","creator"].includes(role))
      return reply.code(403).send({message:"Решение доступно только директору"});
    if((action==="request"||action==="delete"&&!key)&&!reason)return reply.code(400).send({message:"Укажите причину удаления"});
    try{
      return await db.transaction(async tx=>{
        const item=await details(tx,part,actor,true);
        if(!item||revision!==item.revision||Number(key??0)!==Number(item.id??0))
          throw new Conflict("Информация изменилась. Сначала обновите карточку.");
        const restore=action==="restore",remove=action==="delete";
        if(item.status!==(restore?"deleted":action==="reject"||remove&&key?"waiting":"active"))throw new Conflict("Запрос уже обработан");
        if(item.blocked&&remove)throw new Conflict(item.blocked);
        const memo=String(item.reason||reason);
        let event=key;
        if(!event){
          const [row]=await tx.execute(sql`INSERT INTO stock_deletions(part,author,reason,status)
            VALUES(${part},${actor},${memo},'waiting') RETURNING id`);
          event=Number(row!.id);
        }
        if(remove||restore){
          if(restore){
            const [nonzero]=await tx.execute(sql`SELECT 1 FROM stock_parts WHERE id=${part} AND (quantity<>0 OR EXISTS
                (SELECT 1 FROM stock_location_balances WHERE part=${part} AND quantity<>0))`);
            if(nonzero)throw new Conflict("Остатки изменились. Обновите карточку.");
          }
          const entries=item.balances.length?item.balances:[{id:1,quantity:0}];
          for(const b of entries){
            const qty=restore?b.quantity:0;
            if(b.id===1)await tx.execute(sql`UPDATE stock_parts SET quantity=${qty} WHERE id=${part}`);
            else await tx.execute(sql`INSERT INTO stock_location_balances(part,location_id,quantity) VALUES(${part},${b.id},${qty})
              ON CONFLICT(part,location_id) DO UPDATE SET quantity=excluded.quantity`);
            const payload=JSON.stringify({action:restore?"restore_part":"delete_part",memo,deletion:event});
            await tx.execute(sql`INSERT INTO stock_moves(actor,token,payload,part,kind,amount,balance,location_id)
              VALUES(${actor},${randomUUID()},${payload}::jsonb,${part},${restore?"doc_in":"doc_out"},${b.quantity},${qty},${b.id})`);
          }
          await tx.execute(sql`UPDATE stock_parts SET archived_at=${restore?sql`NULL`:sql`now()`},detail_version=detail_version+1 WHERE id=${part}`);
        }
        if(restore)await tx.execute(sql`UPDATE stock_deletions SET restored=now(),restored_by=${actor},status='restored' WHERE id=${event}`);
        if(remove||action==="reject")await tx.execute(sql`UPDATE stock_deletions SET status=${remove?"deleted":"rejected"},
          director=${actor},decided=now(),balances=${JSON.stringify(item.balances)}::jsonb WHERE id=${event}`);
        const title={request:"Запрос удаления",reject:"Отказ в удалении",delete:"Удаление",restore:"Восстановление"}[action];
        await logActivity(req,{entity:"stock_part",entityId:part,action:remove?"archived":"updated",
          summary:`${title} · ${item.name} · ${memo}`,meta:{deletion:event,total:item.total}},tx);
        return {ok:true,id:event};
      });
    }catch(error){
      if(error instanceof Conflict)return reply.code(409).send({message:error.message});
      throw error;
    }
  });
}
