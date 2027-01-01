// Isolated fixture only. Never run against shared Preview.
const assert=require("node:assert/strict")
const uuid=()=>crypto.randomUUID()
const password=process.env.LOCAL_QA_PW
const base="http://127.0.0.1:45439/api/"
async function login(login){
 const r=await fetch(base+"auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({login,password})})
 assert.equal(r.status,200,login)
 const me=await r.json(),cookie=r.headers.get("set-cookie").split(";")[0]
 const api=async(path,data,status=200)=>{
  let res=await fetch(base+"stock"+path,{method:data?"POST":"GET",headers:{cookie,"Content-Type":"application/json"},body:data?JSON.stringify(data):undefined})
  const result=await res.json()
  assert.equal(res.status,status,path+" · "+(result.message||res.status))
  return result
 }
 return api
}
;(async()=>{
 const d=await login("director"),a=await login("qa_admin5"),m=await login("mechanic")
 const view=await d("/workshop"),job=+(await a("/jobs"))[0].id
 const recipient=+(await (await fetch(base+"auth/tiles")).json()).items.find(t=>t.login==="mechanic").id
 const policy=mode=>d("/workshop/policy",{mode})
 const name="Кольца "+Date.now()
 await d("",{kind:"create",name,sku:"0"+Date.now(),amount:70,token:uuid(),location:1})
 const stock=await d("?location=1"),id=stock.items.find(x=>x.name===name).id,shop=stock.locations.find(x=>x.workshop).id
 const qty=async loc=>(await d("?location="+loc)).items.find(x=>x.id===id).quantity
 const line=async api=>(await api("/workshop")).lines.find(x=>x.part===id)
 const issue=()=>({lines:[{part:id,amount:10}],recipient,location:1,job,memo:"QA",token:uuid()})
 const act=(l,action="use",amount=8)=>({amount,action,revision:l.revision,movement:l.movement,token:uuid()})
 await a("/desk",null,403);await a("/workshop/policy",{mode:"staff"},403);await m("/workshop/policy",{mode:"approval"},403)
 await a("",{kind:"receive",part:id,amount:10,token:uuid()},403)
 await m("/workshop/dispatch",{...issue(),recipient:99999999},403)
 await policy("own")
 const input=issue()
 await Promise.all([a("/workshop/dispatch",input),a("/workshop/dispatch",input)])
 assert.equal(await qty(1),60);assert.equal(await qty(shop),10)
 let row=await line(m);assert.equal(+row.job,job);assert.equal(row.issuer,"QA Admin")
 await m("/workshop/action",act(row,"use",11),409)
 let use=act(row);await Promise.all([m("/workshop/action",use),m("/workshop/action",use)])
 assert.equal(await qty(shop),2);assert.equal((await line(d)).used,8)
 await a("/workshop/action",act(row),409)
 await m("/workshop/action",act(await line(m),"return",2))
 assert.equal(await qty(1),62);assert.equal(await qty(shop),0)
 console.log("PASS admin → mechanic · 10 → 8 used, 2 left → 2 returned · no duplicate")
 await policy("staff");await d("/workshop/dispatch",issue());row=await line(m)
 await m("/workshop/action",act(row),403);await a("/workshop/action",act(row))
 assert.equal(await qty(shop),2);console.log("PASS staff")
 await policy("approval");await a("/workshop/dispatch",issue());row=await line(m)
 const pending=await m("/workshop/action",act(row));assert.equal(pending.outcome,"pending")
 assert.equal(await qty(shop),12);row=await line(d)
 await a("/workshop/action",act(row,"approve"),403)
 await m("/workshop/action",act(row,"approve"),403)
 await d("/workshop/action",act(row,"reject"));assert.equal(await qty(shop),12)
 await m("/workshop/action",act(await line(m)));row=await line(d)
 await d("/workshop/action",act(row,"approve"));assert.equal(await qty(shop),4)
 assert.equal((await line(d)).used,8);console.log("PASS approval, reject, resubmit, approve")
 await policy("own");await d("",{kind:"issue",part:id,amount:1,token:uuid(),location:1})
 assert.equal(await qty(shop),5);assert.equal((await d("?location=1")).items.find(x=>x.id===id).held,0)
 await m("/workshop/action",act(await line(d),"use",1),403)
 console.log("PASS director paired issue, role isolation")
})().catch(e=>{console.error(e);process.exitCode=1})
