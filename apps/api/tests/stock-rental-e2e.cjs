// Run only with the disposable hb17 fixture and local API on port 45446.
// Requires psql on PATH, STOCK_QA_ACCOUNTS pointing to the fixture's JSON
// {pass,users:[{id,login},...]}, 1=director, 2/3=mechanics and 4=admin.
// Creates vehicles, rentals, repairs and stock operations in the fixture.
const assert=require("node:assert/strict");
const {pass,users}=JSON.parse(require("node:fs").readFileSync(process.env.STOCK_QA_ACCOUNTS,"utf8"));
const url="http://127.0.0.1:45446/api/";
const cookies={};
async function api(u,route,data,status=200){
 const response=await fetch(url+route,{method:data?"POST":"GET",redirect:"error",
   headers:{"X-Director-Approval":u===1?"self":"",cookie:cookies[u]||"","Content-Type":"application/json"},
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
 let client=+q("insert into clients(name,phone) values('Тест аренды "+k+"','79002"+k+"') returning id");
 const scooter=(n)=>+q("insert into scooters(name,model,base_status,rental_slot) select '"+n+" "+k+"','jog','rental_pool',coalesce(max(rental_slot),0)+1 from scooters returning id");
 const a=scooter('Vino'),b=scooter('Gear'),c=scooter('Dio');

 const rent=a=>+q("insert into rentals(client_id,scooter_id,tariff_period,rate,start_at,end_planned_at,days,sum,payment_method) values("+client+","+a+",'week',500,now()-interval '2 days',now()+interval '5 days',7,3500,'cash') returning id");
 const rental=rent(a);
 const list=async()=> (await api(1,"stock/tasks/rentals/"+client)).rentals;
 const tasks=async(n=1)=>(await api(n,"stock/tasks")).tasks.filter(t=>+t.rentalId===rental);
 const payload={token:randomUUID(),client,rental,scooter:a,complaint:'Шум при разгоне'};
 assert.equal(+(await list())[0].scooterId,a);
 await api(2,"stock/tasks/rentals/"+client,undefined,403);await api(2,"stock/tasks/rental",payload,403);
 await api(4,"stock/tasks/rental",{...payload,scooter:c},409)
 const created=await api(4,"stock/tasks/rental",payload);
 assert.equal((await api(4,"stock/tasks/rental",payload)).id,created.id);
 await api(1,"stock/tasks/rental",{...payload,token:randomUUID()},409)
 const [t]=await tasks(2);assert.equal(t.source,"rental");assert.equal(t.customerName,null);
 assert.equal(q("select base_status from scooters where id="+a),"rental_pool");
 const take={source:"rental",id:+t.id};await api(1,"stock/tasks/take",take,403);await api(2,"stock/tasks/take",take);await api(3,"stock/tasks/take",take,409)
 console.log("PASS pending idempotent and roles",rental)
 await api(1,"rentals/"+rental+"/swap-scooter",{newScooterId:b,reasonCategory:"breakdown",oldScooterStatus:"repair",breakdownReason:"Стучит вариатор"});
 assert.equal(+(await list())[0].scooterId,b);assert.equal((await tasks()).length,1)
 const [j]=await tasks(2);assert.equal(j.source,"fleet");assert.equal(+j.employee,2);assert.equal(+j.requestId,+t.id);assert.equal(+j.scooterId,a);assert(j.description.includes(payload.complaint)&&j.description.includes("вариатор"));assert(j.receivedAt&&j.reportedAt&&j.slot)
 assert.equal((await tasks(3)).length,0);assert.equal((await api(1,"repair-jobs/"+j.id)).rental.id,rental)
 console.log("PASS swap one job assigned",j.id)
 const timeline=async(e,i)=>(await api(1,"activity/timeline?entity="+e+"&id="+i)).items.filter(x=>x.action==="breakdown_registered");
 for(const [e,i,count] of [["client",client,1],["scooter",a,1],["scooter",b,0],["rental",rental,1]]){const events=await timeline(e,i);assert.equal(events.length,count,e+" timeline");if(count)assert.equal(+events[0].meta.scooterId,a)}
 console.log("PASS three timelines")
 const dateActual=q("select (now() at time zone 'Europe/Moscow')::date");
 await api(1,"rentals/"+rental+"/complete",{dateActual,conditionOk:true,equipmentOk:true,depositReturned:true,scooterNextStatus:"repair",breakdownReason:"Нет искры"});
 assert.equal((await tasks()).length,2);assert.equal((await timeline("client",client)).length,2);
 assert.equal((await timeline("scooter",a)).length,1);assert.equal((await timeline("scooter",b)).length,1);
 console.log("PASS return with no prior ticket");

 const preview=async(role,verb='GET',path='stock',u=1)=>fetch(url+path,{method:verb,headers:{cookie:cookies[u],'X-Stock-Preview':role}});
 const check=await preview("admin-demo");assert.equal(check.status,200);assert.equal((await check.json()).previewRole,'admin');
 assert.equal((await preview("admin-demo","GET","stock",2)).status,403);assert.equal((await preview("admin-demo","GET","stock/desk")).status,403);
 assert.equal((await preview("admin-demo","POST","stock")).status,403);
 console.log("PASS scoped admin read only");
 const third=rent(c);
 const ticket=await api(1,"stock/tasks/rental",{...payload,token:randomUUID(),rental:third,scooter:c});
 await api(1,"rentals/"+third+"/complete",{dateActual,conditionOk:true,equipmentOk:true,depositReturned:true,scooterNextStatus:"repair",breakdownReason:"Стучит"});
 const final=(await api(1,"stock/tasks")).tasks.filter(t=>+t.rentalId===third);
 assert.equal(final.length,1);assert.equal(final[0].source,"fleet");assert.equal(+final[0].requestId,+ticket.id);
 assert.equal((await timeline("scooter",c)).length,1);
 console.log("PASS return with pending service ticket");
 const warehouse=async(u=2)=>(await api(u,"stock/workshop")).lines;
 const shopId=+(await api(1,"stock")).locations.find(x=>x.workshop).id;
 const name="Кольца "+k;
 await api(1,"stock",{kind:"create",name,sku:"К"+k,amount:10,token:randomUUID()});
 const part=+(await api(1,"stock")).items.find(x=>x.name===name).id;
 const balance=async(loc)=>(await api(1,"stock?location="+loc)).items.find(x=>+x.id===part).quantity;
 await api(1,"stock",{kind:"receive",part,location:shopId,amount:5,token:randomUUID()},400);
 const order={location:1,lines:[{part,amount:10}],token:randomUUID()};
 await api(4,"stock/workshop/dispatch",order);await api(4,"stock/workshop/dispatch",order);
 const line=async()=> (await warehouse()).find(x=>+x.part===part);
 const act=async(u,action,amount,job,code)=>{const l=await line();return api(u,"stock/workshop/action",{token:randomUUID(),amount,movement:l.movement,revision:l.revision,job,action},code)};
 assert.equal((await line()).shared,true);
 assert.equal(await balance(1),0);assert.equal(await balance(shopId),10);
 const jobs=await api(1,"stock/jobs"),job=+jobs[0].id,second=+jobs[1].id;
 const old=(await api(1,"stock/workshop")).mode;
 try{
 await api(1,"stock/workshop/policy",{mode:"approval"});
 await act(2,"use",8,job);assert.equal(await balance(shopId),2);
 await api(1,"stock",{kind:"transfer",part,amount:5,location:shopId,to:1,token:randomUUID()},409);
 await act(2,"approve",8,job,403);
 await act(1,"approve",8,job);
 assert.equal(await balance(shopId),2);assert.equal((await line()).remaining,2);assert.equal((await line()).job,null);
 await api(1,"stock/workshop/policy",{mode:"own"});
 await act(2,"use",1,second);await act(2,"return",1);
 assert.equal(await balance(1),1);assert.equal(await balance(shopId),0);
 assert.equal(+q("select sum(amount) from stock_moves where kind='doc_out' and part="+part+" and payload->>'job'='"+job+"'"),8);
 console.log("PASS 10 - 8 = 2, second job 1, return 1, main 1 shop 0")
 }finally{await api(1,"stock/workshop/policy",{mode:old})}

}
run().catch(e=>{console.error(e);process.exitCode=1});
