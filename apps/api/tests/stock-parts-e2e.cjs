// Run only with the disposable hb17 fixture and local API on port 45450.
// Requires psql on PATH, STOCK_QA_ACCOUNTS pointing to the fixture's JSON
// {pass,users:[{id,login},...]}, 1=director, 2/3=mechanics and 4=admin.
// Creates a repair, a service order and stock movements in the fixture.
const assert=require("node:assert/strict");
const {pass,users}=JSON.parse(require("node:fs").readFileSync(process.env.STOCK_QA_ACCOUNTS,"utf8"));
const url="http://127.0.0.1:45450/api/";
const cookies={};
async function api(u,route,data,status=200){
 const extra=typeof u==="string"?{"X-Stock-Preview":u+"-demo"}:{};
 if(typeof u==="string")u=1;
 const response=await fetch(url+route,{method:data?"POST":"GET",redirect:"error",
   headers:{...extra,"X-Director-Approval":u===1?"self":"",cookie:cookies[u]||"","Content-Type":"application/json"},
   body:JSON.stringify(data)});
 const result=await response.json();
 assert.equal(response.status,status,route+" "+(result.message||""));
 if(route==="auth/login")cookies[u]=response.headers.get("set-cookie").split(";")[0];
 return result;
}
async function run(){
 const {execFileSync}=require("child_process"), {randomUUID}=require("crypto"), k=String(Date.now()).slice(-6);
 function q(sql){return execFileSync("psql",["-X","-qAt","-h","127.0.0.1","-p","55439","-w","-U","stock","-d","hb17","-v","ON_ERROR_STOP=1","-f","-"],{input:sql,encoding:"utf8",env:{...process.env,PGCLIENTENCODING:"UTF8"}}).trim()}
 assert.equal(q("select current_database()"),"hb17");
 assert.equal(q("select count(*) from users where id in (1,2,3,4) and role in ('mechanic','admin','director')"),"4");
 for(const u of users)await api(+u.id,"auth/login",{login:u.login,password:pass,remember:true});

 const vehicle="Vino "+k,name="Фильтр "+k;
 const create=async()=>api(4,"service-orders",{customerName:"Иван",vehicle,complaint:"Проверить двигатель"},201);
 await create();
 const tasks=async u=>(await api(u,"stock/tasks")).tasks;
 const service=(await tasks("mechanic")).find(t=>t.vehicle===vehicle);
 assert.ok(service);
 const pick={source:"service",id:+service.id};
 await api(1,"stock/tasks/take",pick,403);await api(4,"stock/tasks/take",pick,403);
 await api("mechanic","stock/tasks/take",pick);await api("mechanic","stock/tasks/take",pick);
 await api(3,"stock/tasks/take",pick);await api(2,"stock/tasks/take",pick,409);
 assert.ok((await tasks("admin")).find(t=>+t.id===pick.id&&t.source==="service").assignee);
 const fetchDetails=u=>api(u,"stock/tasks/service/"+pick.id+"/detail");
 assert.equal((await fetchDetails("mechanic")).installed.length,0);
 console.log("PASS Preview take as mechanic only, assignment visible in admin, initial no parts");
 await api(1,"stock",{kind:"create",name,sku:"W"+k,amount:10,token:randomUUID()});
 const part=+(await api(1,"stock")).items.find(x=>x.name===name).id;
 const wait={source:"service",task:pick.id,part,amount:8,token:randomUUID()};
 const request="stock/part-requests";
 await api(1,request,wait,403);await api(2,request,wait,403);
 await api("mechanic",request,wait);
 await api("mechanic",request,wait);
 await api("mechanic",request,{...wait,token:randomUUID()},409);
 const pending=(await api("admin",request)).items.filter(x=>+x.part===part);
 assert.equal(pending.length,1);assert.equal(pending[0].available,10);
 const decision={id:+pending[0].id,approve:true};
 await api(2,request+"/decision",decision,403);
 await Promise.all(["admin",1].map(u=>api(u,request+"/decision",decision)));
 await api(4,request+"/decision",{...decision,approve:false},409);
 let d=await fetchDetails("mechanic");
 assert.equal(d.waiting[0].amount,8);
 assert.equal(d.installed.length,0);
 const old=(await api(1,"stock/workshop")).mode;
 try{
 await api(1,"stock/workshop/policy",{mode:"approval"});
 const apply=async()=>{
   let item=(await fetchDetails("mechanic")).choices.find(x=>+x.part===part);
   assert.ok(item.assigned);
   const op={movement:item.movement,amount:3,revision:item.revision,action:"use",service:pick.id,token:randomUUID()};
   await api("mechanic","stock/workshop/action",op);
   await api("mechanic","stock/workshop/action",op);
   const list=await fetchDetails(1);return list.pending.find(x=>+x.part===part);
 };
 const respond=(row,action)=>api(1,"stock/workshop/action",{movement:row.movement,revision:row.revision,amount:3,action,token:randomUUID()});
 await respond(await apply(),"reject");assert.equal((await fetchDetails(4)).waiting[0].amount,8);
 await respond(await apply(),"approve");
 d=await fetchDetails("mechanic");assert.equal(d.waiting[0].amount,5);assert.equal(d.installed[0].amount,3);
 assert.equal(+q("select quantity from stock_parts where id="+part),2);
 assert.equal(+q("select sum(quantity) from stock_location_balances where part="+part+" and location_id<>1"),5);
 console.log("PASS one authorized transfer despite concurrent decisions; reject, approve, bound remainder: 2+5+3=10");
 }finally{await api(1,"stock/workshop/policy",{mode:old})}
 const user=(await api(1,"stock/staff-icons")).items.find(x=>+x.id===2);
 await api(4,"stock/staff-icons",{id:2,icon:"Monitor"},403);
 await api("mechanic","stock/staff-icons",undefined,403);
 await api(1,"stock/staff-icons",{id:2,icon:"bad"},400);
 await api(1,"stock/staff-icons",{id:2,icon:"Hammer"});
 assert.equal((await api(2,"auth/me")).stockIcon,"Hammer");
 assert.equal((await api(1,"auth/tiles")).items.find(x=>+x.id===2).stockIcon,"Hammer");
 await api(1,"stock/staff-icons",{id:2,icon:user.stockIcon||"Wrench"});
 console.log("PASS icons, permissions and persistence");
}
run().catch(e=>{console.error(e.message.slice(0,170),e.stack.split("\n").filter(x=>x.includes("at run")).slice(0,2));process.exitCode=1});
