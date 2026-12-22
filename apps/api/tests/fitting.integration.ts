import Fastify from "fastify";
import assert from "node:assert/strict";
import { fittingRoutes, publicFitting } from "../src/routes/fitting.js";
import { closeDb } from "../src/db/index.js";

const app=Fastify();
await app.register(publicFitting,{prefix:"/api/public/fitting"});
let userId=1;
await app.register(async group=>{
  group.addHook("preHandler",async req=>{req.user={userId} as typeof req.user});
  await group.register(fittingRoutes,{prefix:"/api/fitting"});
});
const call=(method:"POST"|"GET"|"PATCH"|"DELETE",tail="",payload?:object)=>app.inject({method,url:"/api/fitting"+tail,payload});
const layer={wrap:7,size:100,x:0,y:0,angle:0};
const config={paint:"#ffffff",accent:"#a1ec06",number:"47",art:{Face:layer},under:{}};
const data={config,thumb:"data:image/webp;base64,AAAA",title:"Тест"};
try{
  assert.equal((await call("POST","",{...data,config:{...config,url:"https://example.org"}})).statusCode,400);
  assert.equal((await call("POST","",{...data,config:{...config,art:{Face:{...layer,wrap:12}}}})).statusCode,400);
  const post=await call("POST","",data);
  assert.equal(post.statusCode,201,post.body);
  const row=post.json();
  assert.equal(row.token,null);
  assert.ok((await call("GET")).json().some((v:{id:string})=>v.id===row.id));
  const path="/"+row.id;
  userId=2;
  assert.ok(!(await call("GET")).json().some((v:{id:string})=>v.id===row.id));
  assert.equal((await call("PATCH",path,{shared:true})).statusCode,404);
  assert.equal((await call("DELETE",path)).statusCode,404);
  userId=1;
  const share=async(shared:boolean)=>(await call("PATCH",path,{shared})).json().token;
  const token=await share(true);
  assert.equal(token,await share(true));
  const see=()=>app.inject({method:"GET",url:"/api/public/fitting/"+token});
  assert.deepEqual((await see()).json(),{title:data.title,config});
  await share(false);
  assert.equal((await see()).statusCode,404);
  assert.notEqual(await share(true),token);
  assert.equal((await call("DELETE",path)).statusCode,204);
  console.log("Примерка: сохранение, права, просмотр, отзыв и удаление проверены");
}finally{
  await app.close();
  await closeDb();
}
