import { waitingQuantity } from "./stockWorkshop.js";
import { archiveReference } from "./stockArchive.js";
import type { FastifyInstance } from "fastify";
import { sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { requireRole } from "../auth/plugin.js";
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";
import { z } from "zod";
import sharp from "sharp";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
// Расширения редактора и параметров печати не участвуют в расчёте остатков.
type Row = Record<string,any>;
const digest=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const idx=z.number().int().min(0).max(1000000);
const amount=idx.max(1000000000);
const name=z.string().trim().min(1).max(120);
const item=z.object({id:idx,name,sku:z.string().trim().max(64),code:z.string().trim().max(64).optional(),
 alt:z.string().max(2000).optional(),note:z.string().max(2000).optional(),stock:z.array(amount),hidden:z.boolean().optional(),
 buy:z.number().nonnegative(),sell:z.number().nonnegative(),photo:z.string().max(1400000).nullable().optional()}).passthrough();
const doc=z.object({id:idx.positive(), k:z.enum(["inc","sale","back","vendor","count","move","order","quote","kit","loss"]),
 wh:idx,lines:z.array(z.object({p:idx,q:amount,before:amount.optional(),output:z.boolean().optional()}).passthrough()).min(1).max(5000),
 date:z.string().regex(/^\d{4}-\d\d-\d\d$/),cancel:z.string().max(1000).optional()}).passthrough();
const model=z.object({items:z.array(item),places:z.array(name).min(1),docs:z.array(doc),next:idx.positive(),
 parties:z.array(z.object({kind:z.enum(["Покупатель","Поставщик"]),name,hidden:z.boolean().optional()}).passthrough()),
 settings:z.record(z.string(),z.unknown()),groups:z.array(z.string()),expenses:z.array(z.object({wh:idx,amount:z.number().nonnegative()}).passthrough())}).passthrough();
const update=z.object({identifiers:z.literal(2).optional(),version:z.string().length(64),token:z.string().uuid(),data:model});
class Conflict extends Error {}
function check(ok:unknown,msg:string):asserts ok {if(!ok) throw new Conflict(msg)}
const jpeg="data:image/jpeg;base64,";
const key=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/\s/g,"");
async function snapshot(tx:Tx, lightweight=false) {
 const [row]=await tx.execute(sql`SELECT revision,CASE WHEN ${lightweight} THEN '{}'::jsonb ELSE body END AS body FROM stock_desk WHERE singleton`);
 const {base={},extras=[],links=[],supplierIds=[],counts=[], ...rest}=row!.body as Row;
 const data:Row={docs:[],expenses:[],next:1,groups:["Без группы"],parties:[],placeInfo:{},wh:0,
   log:[],settings:{stars:[],company:"Халк Байк",theme:"Стандартный",price:true,sound:true,
    quick:["inc","sale","move","count"],showMin:false,above:true,trained:true},
   ...rest,cart:[],offline:false,places:[],items:[]};
 const locations=await tx.execute(sql`SELECT id,name,color,workshop FROM stock_locations ORDER BY id`);
 const parts=await tx.execute(sql`SELECT p.*, (SELECT a.code FROM stock_aliases a WHERE a.part=p.id) AS barcode,CASE WHEN ${lightweight} THEN NULL ELSE replace(encode(f.jpeg,'base64'),chr(10),'') END AS photo
   FROM stock_parts p LEFT JOIN stock_part_photos f ON f.part=p.id ORDER BY p.id`);
 const suppliers=await tx.execute(sql`SELECT * FROM stock_supplier_directory ORDER BY source_id`);
 const balances=await tx.execute(sql`SELECT * FROM stock_location_balances ORDER BY part,location_id`);
 const [tail]=await tx.execute(sql`SELECT max(id)::text AS last FROM stock_moves`);
 const version=digest([row!.revision,locations,parts.map(({photo,...rest})=>rest),balances,suppliers,tail]);
 const quantities=new Map(balances.map(b=>[b.part+":"+b.location_id,Number(b.quantity)]));
 for(const [w,l] of locations.entries()){
   data.places.push(l.name);
   data.placeInfo[w]={color:l.color,hidden:false};
 }
 for(const s of suppliers){
   let i=supplierIds.indexOf(s.source_id);
   if(i<0){i=data.parties.length; supplierIds[i]=s.source_id}
   data.parties[i]={tel:"",discount:0,...data.parties[i],kind:"Поставщик",name:s.name,hidden:s.hidden};
 }
 for(const [i,p] of parts.entries()){
   const stock=locations.map(l=>l.id===1?Number(p.quantity):quantities.get(p.id+":"+l.id)||0);
   const attrs=extras[i]||{};
   data.items.push({unit:"шт.",buy:0,sell:0,min:0,place:"",tags:"",cat:"Без группы",fit:"",field:"",expiry:"",
    ...attrs,id:i,name:p.name,code:p.barcode||"",sku:p.sku,note:p.description,hidden:!!p.archived_at,stock,
    photo:p.photo?jpeg+p.photo:""});
   for(const [w,value] of stock.entries())if(value!==counts[i]?.[w]&&data.valuation)delete data.valuation[w+":"+i];
 }
 return {version,locations,parts,suppliers,data,supplierIds};
}
type View=Awaited<ReturnType<typeof snapshot>>;
type Delta={i:number,w:number,to?:number,q:number,id:number,action:string};
function changes(old:Row,next:Row){
 const operations:Delta[]=[];
 const docs=new Map<number,Row>(next.docs.map((d:Row)=>[d.id,d]));
 check(docs.size===next.docs.length,"Повтор номера документа");
 function add(d:Row,sign:number){
  check(next.places[d.wh],"Неизвестный склад");
  if(d.k==="move")check(Number.isInteger(d.to)&&next.places[d.to]&&d.to!==d.wh,"Проверьте склад назначения");
  if(d.k==="kit")check(d.lines.length>1&&d.lines[0].output&&d.lines.slice(1).every((l:Row)=>!l.output),"Проверьте состав");
  const seen=new Set<number>();
  for(const l of d.lines){
   check(next.items[l.p]&&!next.items[l.p].hidden,"Позиция не найдена или в архиве");
   if(d.k==="order"||d.k==="quote")continue;
   if(d.k==="count"){
    check(!seen.has(l.p)&&l.before!==undefined&&(sign===-1||l.before===(old.items[l.p]?.stock[d.wh]||0)),"Проверьте учётное количество");
    seen.add(l.p);
   }else check(l.q>0,"Введите целое положительное количество");
   const q=sign*(d.k==="count"?l.q-l.before:(["inc","back"].includes(d.k)||l.output&&d.k==="kit"?l.q:-l.q));
   if(q)operations.push({i:l.p,w:d.wh,q,id:d.id,to:d.k==="move"?d.to:undefined,action:(sign===-1?"cancel:":"")+d.k});
  }
 }
 for(const d of old.docs){
  const n=docs.get(d.id);
  check(n&&["k","wh","date","lines","origin","who"].every(k=>same(n[k],d[k]))&&
    (d.k!=="move"||n.to===d.to)&&(!d.cancel||n.cancel===d.cancel)&&(!n.removed||n.cancel),
    "Нельзя переписать проведённый документ. Используйте отмену с причиной.");
  if(!d.cancel&&n.cancel){check(n.cancel.trim(),"Укажите причину отмены");add(d,-1)}
  docs.delete(d.id);
 }
 let number=old.next;
 for(const d of [...docs.values()].sort((a,b)=>a.id-b.id)){
   check(d.id===number++&&!d.cancel&&!d.removed,"Проверьте номер и состояние документа");
   d.who=2;
   add(d,1);
 }
 check(next.next===number,"Нумерация документов изменилась");
 return operations;
}

async function commit(tx:Tx,view:View,next:Row,actor:number,token:string,hash:string){
 const {data:old,parts,locations,supplierIds}=view;
 check(next.items.length>=parts.length&&next.places.length>=locations.length,"Удаление записей CRM недоступно");
 check(next.expenses.every((e:Row)=>next.places[e.wh]),"Проверьте склад затрат");
 const ops=changes(old,next);
 const cents=(n:number)=>Math.round((n+Number.EPSILON)*100);
 const returns=new Map<string,number>();
 const references=new Map<number,Row>(next.docs.map((x:Row)=>[x.id,x]));
 const historic=new Map<number,Row>(old.docs.map((x:Row)=>[x.id,x]));
 for(const doc of next.docs){
   const prev=historic.get(doc.id);
   if(old.settings.closed&&doc.date<=old.settings.closed)
     check(prev&&same(doc,prev),"Период закрыт. Изменения документов недоступны.");
   if(prev)doc.employee=prev.employee;
   if(prev)check(["discount","total","party"].every(k=>same(prev[k],doc[k])),
      "Проведённые суммы и контрагента нельзя заменить");
   if(!prev)doc.employee=actor;
   if(doc.cancel)continue;
   if(["inc","sale","back","vendor","order","quote"].includes(doc.k)){
     const party=next.parties[doc.party];
     check(party&&party.kind===(["inc","vendor","order"].includes(doc.k)?"Поставщик":"Покупатель"),"Выберите контрагента");
     const discount=doc.discount??0;
     check(Number.isFinite(discount)&&discount>=0&&discount<=100&&doc.lines.every((l:Row)=>Number.isFinite(l.price)&&l.price>=0),"Проверьте цену и скидку");
     const gross=cents(doc.lines.reduce((a:number,l:Row)=>a+l.q*l.price,0))/100;
     check(Number.isFinite(doc.total)&&Number.isFinite(doc.paid)&&doc.paid>=0&&doc.paid<=doc.total&&
       cents(doc.total)===cents(gross*(1-discount/100)),"Суммы оплаты и документа не совпадают");
   }
   if(["back","vendor"].includes(doc.k))for(const l of doc.lines){
     const source=references.get(l.sourceDoc||doc.origin);
     check(source&&!source.cancel&&source.party===doc.party&&source.k===(doc.k==="vendor"?"inc":"sale"),"Проверьте исходный документ возврата");
     const k=source.id+":"+l.p;
     const used=(returns.get(k)||0)+l.q;
     check(used<=source.lines.reduce((s:number,r:Row)=>s+(r.p===l.p?r.q:0),0),"Превышено количество в исходном документе");
     returns.set(k,used);
   }
 }
 const wids:number[]=[];
 for(const [w,label] of next.places.entries()){
   const l=locations[w],info=next.placeInfo?.[w];
   check(!info?.hidden,"Скрытие общего склада недоступно");
   const color=/^#[0-9a-f]{6}$/i.test(info?.color)?info.color:"#2156e5";
   if(l){
    check(label.trim().length>0 && label.length<=90,"Проверьте название склада");
    if(label!==l.name||l.color!==color)await tx.execute(sql`UPDATE stock_locations SET name=${label},color=${color} WHERE id=${l.id}`);
    wids.push(Number(l.id));
   }else{
    const [newPlace]=await tx.execute(sql`INSERT INTO stock_locations(name,color) VALUES (${label},${color}) RETURNING id`);
    wids.push(Number(newPlace!.id));
   }
 }
 for(const [i,p] of old.parties.entries())check(p.kind===next.parties[i]?.kind,"Чтобы сохранить связи, скройте контрагента вместо удаления");
 for(const [i,p] of next.parties.entries()){
   if(p.kind!=="Поставщик")continue;
   if(!supplierIds[i]){
    supplierIds[i]=randomUUID();
    await tx.execute(sql`INSERT INTO stock_supplier_directory(source_id,name,hidden) VALUES (${supplierIds[i]},${p.name},${!!p.hidden})`);
   }else if(p.name!==old.parties[i].name||!!p.hidden!==!!old.parties[i].hidden)
    await tx.execute(sql`UPDATE stock_supplier_directory SET name=${p.name},hidden=${!!p.hidden},version=version+1 WHERE source_id=${supplierIds[i]}`);
 }
 await tx.execute(sql`DELETE FROM stock_aliases`);
 const used=new Map<string,number>(),extras=[],ids:number[]=[],counts:number[][]=[];
 for(const [i,p] of next.items.entries()){
   const {id,name,sku,stock,note="",photo="",hidden,...extra}=p;
   const prev=old.items[i],part=parts[i];
   check(id===i&&stock.length===wids.length,"Проверьте позиции и склады");
   const article=sku||p.code;
   check(!p.alt?.trim(),"Поддерживается один штрихкод на товар");
   delete extra.code;delete extra.alt;
   check(article&&key(article),"Укажите артикул или штрихкод");
   for(const v of [article,p.code,...(p.alt||"").split(/[,\s]+/)].filter(Boolean)){
     const code=key(v);
     check(!used.has(code)||used.get(code)===i,"Этот код уже используется другой позицией");
     used.set(code,i);
   }
   check(!part||!prev.hidden||hidden,"Архив нельзя изменить из документа");
   let partId=Number(part?.id);
   if(!part){
     check(!hidden,"Новая позиция не может быть скрытой");
     const [added]=await tx.execute(sql`INSERT INTO stock_parts(name,sku,sku_key,quantity,description) VALUES
       (${name},${sku},${key(article)},0,${note}) RETURNING id`);
     partId=Number(added!.id);
   }else if(prev.name!==name||prev.sku!==sku||(prev.code||"")!==(p.code||"")||prev.note!==note||(prev.photo||"")!==(photo||"")||!!hidden!==prev.hidden){
     check(!prev.hidden,"Позиция в архиве");
     if(hidden){
       const reference=archiveReference(old,i)||archiveReference(next,i);
       check(!reference,reference);
       const open=await tx.execute(sql`SELECT 1 FROM stock_moves WHERE part=${partId} AND kind IN ('issue','return')
         GROUP BY actor,location_id HAVING sum(CASE WHEN kind='issue' THEN amount ELSE -amount END)<>0`);
       check(!open.length&&!prev.stock.some(Boolean)&&!stock.some(Boolean),"Остались детали или открытые выдачи");
     }
     await tx.execute(sql`UPDATE stock_parts SET name=${name},sku=${sku},sku_key=${key(article)},description=${note},
      archived_at=CASE WHEN ${!!hidden} THEN now() ELSE NULL END,detail_version=detail_version+1 WHERE id=${partId}`);
   }
   if((prev?.photo||"")!==(photo||"")){
     if(!photo)await tx.execute(sql`DELETE FROM stock_part_photos WHERE part=${partId}`);
     else{
       check(photo.startsWith(jpeg),"Используйте JPEG");
       const b=Buffer.from(photo.slice(jpeg.length),"base64");
       check(b.length<=600000&&(await sharp(b,{limitInputPixels:16000000}).metadata()).format==="jpeg","Проверьте формат и размер фото");
       await tx.execute(sql`INSERT INTO stock_part_photos(part,jpeg) VALUES(${partId},decode(${b.toString("base64")},'base64'))
        ON CONFLICT(part) DO UPDATE SET jpeg=excluded.jpeg`);
     }
   }
   ids.push(partId);extras.push(extra);
   counts.push(wids.map((_,w)=>prev?.stock[w]??0));
 }
 for(const [i,p] of next.items.entries())if(p.code){
   await tx.execute(sql`INSERT INTO stock_aliases(code,part) VALUES (${p.code},${ids[i]})`);
 }
 async function move(op:Delta,w:number,q:number,pair:string|null,other?:number){
   const b=counts[op.i]!,part=ids[op.i]!,loc=wids[w]!,balance=b[w]!+q;
   check(balance>=0&&balance<=1000000000,"Недостаточный остаток или превышен лимит");
   if(loc!==1&&q<0)check(balance>=await waitingQuantity(tx,part,loc),"Часть деталей ожидает согласования");
   b[w]=balance;
   if(loc===1)await tx.execute(sql`UPDATE stock_parts SET quantity=${balance} WHERE id=${part}`);
   else await tx.execute(sql`INSERT INTO stock_location_balances(part,location_id,quantity) VALUES (${part},${loc},${balance})
     ON CONFLICT(part,location_id) DO UPDATE SET quantity=excluded.quantity`);
   const kind=pair?(q>0?"transfer_in":"transfer_out"):(q>0?"doc_in":"doc_out");
   const payload=JSON.stringify({document:op.id,action:op.action,commit:token});
   await tx.execute(sql`INSERT INTO stock_moves(actor,token,payload,part,kind,amount,balance,location_id,other_location_id,pair_id)
     VALUES(${actor},${randomUUID()},${payload}::jsonb,${part},${kind},${Math.abs(q)},${balance},${loc},${other===undefined?null:wids[other]},${pair})`);
 }
 for(const op of ops){
   const pair=op.to===undefined?null:randomUUID();
   await move(op,op.w,op.q,pair,op.to);
   if(op.to!==undefined)await move(op,op.to,-op.q,pair,op.w);
 }
 check(counts.every((b,i)=>same(b,next.items[i].stock)),"Остатки меняются только проведением документов. Перечитайте склад.");
 const {items,cart,places,offline,...extra}=next;
 for(const [i,p] of extra.parties.entries())if(p.kind==="Поставщик"){
   const {name,hidden,...attrs}=p;extra.parties[i]=attrs;
 }
 const stored=JSON.stringify({...extra,extras,supplierIds,counts});
 const [saved]=await tx.execute(sql`UPDATE stock_desk SET revision=revision+1,body=${stored}::jsonb WHERE singleton RETURNING revision`);
 await tx.execute(sql`INSERT INTO stock_desk_commits(token,employee,digest,revision,summary)
  VALUES(${token},${actor},${hash},${saved!.revision},${JSON.stringify({ops,items:items.length,documents:next.docs.length})}::jsonb)`);
}
export function registerDesk(app:FastifyInstance){
 const director=requireRole("director");
 app.get("/desk/version",{preHandler:director},async()=>db.transaction(async tx=>{
   await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`);
   return {version:(await snapshot(tx,true)).version};
 }));
 app.get("/desk",{preHandler:director},async()=>{
   return db.transaction(async tx=>{
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`);
    const {version,data,locations,parts}=await snapshot(tx);
    const actors=await tx.execute(sql`SELECT id::text,name FROM users WHERE id IN (SELECT employee FROM stock_desk_commits)`);
    const staff=Object.fromEntries(actors.map(a=>[String(a.id),String(a.name)]));
    return {version,data,staff,partIds:parts.map(p=>p.id),ids:locations.map(l=>l.id)};
   });
 });
 app.post("/desk",{bodyLimit:16*1024*1024,preHandler:director},async(req,reply)=>{
   const parsed=update.safeParse(req.body);
   if(!parsed.success)return reply.code(400).send({message:"Проверьте поля и целые количества · "+parsed.error.issues[0]?.path.join(".")});
   const {data,version,token}=parsed.data,hash=digest(req.body);
   try{return await db.transaction(async tx=>{
     await tx.execute(sql`SET LOCAL lock_timeout='3s'`);
     await tx.execute(sql`LOCK TABLE stock_desk,stock_parts,stock_moves,stock_locations,stock_location_balances,stock_part_photos,stock_supplier_directory IN SHARE ROW EXCLUSIVE MODE`);
     const [prior]=await tx.execute(sql`SELECT * FROM stock_desk_commits WHERE token=${token}`);
     const view=await snapshot(tx);
     if(!parsed.data.identifiers&&view.data.items.some((p:Row)=>p.code))
       throw new Conflict("Обновите приложение для работы с раздельными кодами");
     if(prior){
       check(prior.digest===hash&&Number(prior.employee)===req.user.userId,"Запрос уже обработан");
       return {reload:true};
     }
     check(view.version===version,"Склад уже изменился. Обновите данные перед повтором.");
     await commit(tx,view,data,req.user.userId,token,hash);
     return {version:(await snapshot(tx,true)).version};
   })}catch(e){
     if(e instanceof Conflict)return reply.code(409).send({message:e.message});
     if((e as any)?.cause?.code==="23505")return reply.code(409).send({message:"Код или название уже заняты"});
     throw e;
   }
 });
}
