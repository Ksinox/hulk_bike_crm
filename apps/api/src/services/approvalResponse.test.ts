import Fastify from "fastify";
import {expect,it,vi} from "vitest";
import {approvalsRoutes,requireDirectorApproval} from "../routes/approvals.js";

vi.mock("../db/index.js",()=>({db:{select:()=>({from:()=>({where:async()=>[]})})}}));

it("ожидает отправку запроса ключа и не отвечает повторно при медленном onSend",async()=>{
  const app=Fastify();
  Object.assign(app,{jwt:{sign:()=>"stub"}});
  app.addHook("onRequest",async req=>{Object.assign(req,{perms:{"data.profit":true},user:{userId:1,role:"director"}})});
  let calls=0;
  app.addHook("onSend",async(_req,_reply,payload)=>{
    calls++;
    await new Promise(resolve=>setTimeout(resolve,5));
    return payload;
  });
  await app.register(approvalsRoutes,{prefix:"/api/approvals"});
  app.post("/check",async(req,reply)=>{
    if(!await requireDirectorApproval(app,req,reply,"urgent_investment_remove"))return;
    return {ok:true};
  });
  try {
    for(const url of ["/api/approvals/reveal-profit","/check","/api/approvals/reveal-profit"]){
      const response=await app.inject({method:"POST",url,payload:{}});
      expect(response.statusCode).toBe(428);
      expect(response.json().error).toBe("director_key_required");
    }
    expect(calls).toBe(3);
  }finally{await app.close()}
});
