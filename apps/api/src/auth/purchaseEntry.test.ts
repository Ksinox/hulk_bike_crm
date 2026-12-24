import Fastify from "fastify";
import {expect,it,vi} from "vitest";
import {registerRedaction} from "./redact.js";
import {effectivePermissions} from "./permissions.js";
vi.mock("../services/salesVisibility.js",()=>({salesAccess:vi.fn()}));

it("цена доходит до проверки при приёмке, но скрыта при чтении и редактировании",async()=>{
  for (const grant of [false,true]) {
    const app=Fastify();
    const seen:unknown[]=[];
    const perms=effectivePermissions("admin",{"fleet.purchaseEntry":grant});
    app.addHook("onRequest",async req=>{Object.assign(req,{perms,user:{role:"admin"}})});
    registerRedaction(app);
    for(const url of ["/api/scooters","/api/scooters/batch","/api/scooters/batch/edit"]){
      app.post<{Body:{purchasePrice?:number}}>(url,async req=>{
        seen.push(req.body.purchasePrice);
        return {items:[{id:2,purchasePrice:12345}]};
      });
    }
    try{
      for(const url of ["/api/scooters","/api/scooters/batch","/api/scooters/batch/edit"]){
        const res=await app.inject({method:"POST",url,payload:{purchasePrice:12345}});
        expect(res.json()).toEqual({items:[{id:2}]});
      }
      expect(seen).toEqual([12345,12345,undefined]);
    }finally{await app.close()}
  }
});
