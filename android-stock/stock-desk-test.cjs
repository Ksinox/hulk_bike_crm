// Run with Node 22 against an isolated, disposable development database and seeded roles.
// Never point these tests at Preview. The loopback address and port are intentionally fixed.
const assert = require('node:assert/strict')
const root = 'http://127.0.0.1:45439/api/'
const password = process.env.LOCAL_QA_PW
assert(password, 'Set LOCAL_QA_PW for the local director and mechanic fixtures')
const tag = 'QA-'+Date.now()
async function client(login){
  const r = await fetch(root+'auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({login,password,remember:false})})
  assert.equal(r.status,200)
  const cookie=r.headers.get('set-cookie').split(';')[0]
  return async (path='',input,status=200,preview)=>{
    const res=await fetch(root+'stock'+path,{redirect:'error',headers:{cookie,...(preview?{'X-Stock-Preview':preview}:{}),'Content-Type':'application/json'},
      ...(input?{method:'POST',body:JSON.stringify(input)}:{})})
    assert.equal(res.status,status,path+' '+res.status)
    return res.json()
  }
}
;(async()=>{
 const d=await client('director'),m=await client('mechanic')
 const demo=(path,input,status)=>d(path,input,status,'mechanic-demo')
 await m('/desk',null,403);await demo('/desk',null,403)
 await m('/desk',{},403);await demo('/desk',{},403)
 const token=()=>crypto.randomUUID()
 const write=(view)=>({identifiers:2,token:token(),data:view.data,version:view.version})
 const load=()=>d('/desk')
 const post=(body,status=200)=>d('/desk',body,status)
 const create=async n=>{
  await d('',{kind:'create',token:token(),sku:tag+n,name:tag+n,amount:6})
  return (await d()).items.find(p=>p.sku===tag+n).id
 }
 const make=(sku,barcode)=>({kind:'create',token:token(),sku,barcode,name:tag+' id',amount:3})
 const first=make('','00z-'+tag)
 await d('',first);await d('',first)
 await d('',make(first.barcode.toUpperCase(),''),409)
 await d('',make('other'+tag,' '+first.barcode+' '),409)
 await d('',make('',''),409)
 await m('',make('','000'+tag),403)
 const hit=(await d()).items.filter(p=>p.barcode===first.barcode)
 assert.equal(hit.length,1);assert.equal(hit[0].quantity,3);assert.equal(hit[0].sku,'')
 const collision='shared-'+tag
 const race=await Promise.allSettled([d('',make(collision,'')),d('',make('SKU'+tag,collision))])
 assert.equal(race.filter(r=>r.status==='fulfilled').length,1)
 assert.equal((await d()).items.filter(p=>p.sku===collision||p.barcode===collision).length,1)
 console.log('PASS barcode-only, normalized collisions, retry, race, permissions')
 const a=await create('a'),b=await create('b')
 const shop=(await d()).locations.find(x=>x.workshop).id
 const inspect=async(loc)=>(await d('?location='+loc)).items.filter(x=>[a,b].includes(x.id)).sort((x,y)=>x.id-y.id).map(x=>x.quantity)
 let v=await load()
 const i=v.partIds.indexOf(a), j=v.partIds.indexOf(b)
 const basket={token:token(),location:1,memo:'Набор '+tag,lines:[{part:a,amount:1},{part:b,amount:2}]}
 await d('/basket',basket,403)
 await demo('/basket',{...basket,lines:[...basket.lines,{part:a,amount:3}]},400)
 await demo('/basket',{...basket,job:999999999},409)
 await demo('/basket',{...basket,lines:[basket.lines[0],{part:b,amount:22}]},409)
 assert.deepEqual(await inspect(1),[6,6])
 await Promise.all([demo('/basket',basket),demo('/basket',basket)])
 assert.deepEqual(await inspect(1),[5,4]);assert.deepEqual(await inspect(shop),[1,2])
 assert((await demo('/history?part='+b)).items[0].memo===basket.memo)
 await post(write(v),409)
 v=await load()
 v.data.items[i].stock[0]=100
 await post(write(v),409)
 assert.deepEqual(await inspect(1),[5,4])
 v=await load()
 const code='000'+Date.now()
 v.data.items[i].code=code
 {
 const settings=write(v)
 await post(settings);await post(settings)
 await d('',{kind:'create',token:token(),sku:code,name:'collision',amount:3},409)
 assert((await m()).items.find(p=>p.id===a).codes.includes(code))
 }
 const w=(await load()).ids.indexOf(shop)
 const document=async(k,lines,expect=200)=>{
  const view=await load(),data=view.data
  const doc={k,id:data.next++,date:new Date().toISOString().slice(0,10),time:"12:00",wh:0,to:w,who:2,paid:0,party:-1,discount:0,total:0,lines}
  for(const l of lines){
   const item=data.items[l.p]
   l.price=l.buy=0
   if(k==='count'){l.before=item.stock[0];item.stock[0]=l.q}
   else if(k==='move'){item.stock[0]-=l.q;item.stock[w]+=l.q}
   else if(k==='kit')item.stock[0]+=l.output?l.q:-l.q
   else if(k==='loss')item.stock[0]-=l.q
  }
  data.docs.unshift(doc)
  await post(write(view),expect)
 }
 await document('count',[{p:i,q:8},{p:j,q:3}])
 assert.deepEqual(await inspect(1),[8,3])
 await document('move',[{p:i,q:1},{p:j,q:1}])
 assert.deepEqual(await inspect(shop),[2,3])
 await document('kit',[{p:i,q:1,output:true},{p:j,q:1}])
 assert.deepEqual(await inspect(1),[8,1])
 await document('loss',[{p:i,q:3}])
 v=await load()
 v.data.docs[0].cancel='Тест отмены';v.data.items[i].stock[0]+=3
 await post(write(v));assert.deepEqual(await inspect(1),[8,1])
 v=await load()
 v.data.docs[0].lines[0].q=4
 await post(write(v),409)
 const a1=write(await load()),a2=write(await load())
 const results=await Promise.allSettled([post(a1),post(a2)])
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
 const z=await create('archive')
 const archiveInfo='/archive/'+z
 const archive={part:z,previous:{name:tag+'archive',sku:tag+'archive'},version:(await d(archiveInfo)).item.detail_version}
 await m(archiveInfo,null,403);await demo(archiveInfo,null,403)
 await m('/archive',archive,403);await demo('/archive',archive,403)
 await d('/archive',archive,409)
 await d('',{token:token(),kind:'issue',part:z,amount:6,location:1})
 const outstanding=await d(archiveInfo)
 assert.equal(outstanding.balances.length,1);assert.equal(outstanding.balances[0].quantity,6);assert.equal(outstanding.issues.length,0)
 await d('/archive',archive,409)
 const row=(await d('/workshop')).lines.find(l=>l.part===z)
 await d('/workshop/action',{token:token(),action:'return',movement:row.movement,revision:row.revision,amount:6})
 const zi=(await load()).partIds.indexOf(z)
 await document('loss',[{p:zi,q:6}])
 const prior=(await d('/history?part='+z)).items.map(m=>m.id)
 assert.equal(prior.length,4) // Global journal collapses the two sides of each transfer.
 assert.equal((await d('/history?part='+z+'&location='+shop)).items.length,2)
 await Promise.all([d('/archive',archive),d('/archive',archive)])
 assert.equal((await d(archiveInfo)).item.archived,true)
 assert.deepEqual((await d('/history?part='+z)).items.map(m=>m.id),prior)
 assert(!(await m()).items.some(x=>x.id===z))
 console.log('PASS archive, active workshop balance, return, write-off, history, retries, director and mechanic')
 console.log('PASS roles, basket rollback and retry, SKU policy, reconciliation, transfer, assembly, reversal, ledger, stale version')
})().catch(err=>{console.error(err.message,err.stack.split('\n').slice(-3));process.exitCode=1})
