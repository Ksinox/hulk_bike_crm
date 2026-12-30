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
  const op=(kind,part,location,amount=1)=>({kind,part,location,amount,token:crypto.randomUUID()})
  const list=await d()
  assert(list.canSwitch)
  const shop=list.locations.find(x=>x.workshop).id
  assert.equal((await m()).canSwitch,false)
  await m('',null,403,'mechanic-demo')
  await d('',null,403,'director')
  await demo('/suppliers',{name:tag},403)
  await demo('/locations',{name:tag,color:'#111aaa'},403)
  await demo('/edit',{},403)
  await demo('/archive',{},403)
  const b=(await d('/locations',{name:tag,color:'#555aaa'})).id
  await d('',{kind:'create',name:tag,sku:'00-'+tag,amount:5,token:crypto.randomUUID()})
  const part=(await d()).items.find(p=>p.name===tag).id
  const inspect=async loc=>(await d('?location='+loc)).items.find(p=>p.id===part).quantity
  const state=async()=>Promise.all([1,b,shop].map(inspect))
  const history=async(loc,actor=d)=>(await actor('/history?location='+loc+'&part='+part)).items
  const tx={...op('transfer',part,1,2),to:b}
  await d('',{...tx,to:1},409)
  await d('',{...tx,to:2147483647},409)
  await d('',{...tx,amount:6},409)
  await m('',tx,403)
  await demo('',tx,403)
  await demo('',op('receive',part,1),403)
  await Promise.all([d('',tx),d('',tx)])
  await d('',{...tx,to:shop},409)
  assert.deepEqual(await state(),[3,2,0])
  const aRows=await history(1),bRows=await history(b)
  assert.equal(aRows[0].kind,'transfer_out')
  assert.equal(bRows[0].kind,'transfer_in')
  assert(aRows[0].pair_id && aRows[0].pair_id===bRows[0].pair_id)
  assert.equal(aRows[0].other_location_id,b)
  assert.equal((await history(b,demo)).length,0)
  const take=op('issue',part,b)
  await Promise.all([demo('',take),demo('',take)])
  assert.deepEqual(await state(),[3,1,1])
  assert((await history(shop))[0].tested)
  assert.equal((await history(shop,demo))[0].kind,'workshop_in')
  assert.equal((await history(shop,m)).length,0)
  await m('',op('return',part,b),409)
  await demo('',op('return',part,1),409)
  await demo('',op('issue',part,shop),409)
  await demo('',op('return',part,b))
  assert.deepEqual(await state(),[3,2,0])
  const races=await Promise.allSettled([d('',{...op('transfer',part,b,2),to:1}),m('',op('issue',part,b,2))])
  assert.equal(races.filter(v=>v.status==='fulfilled').length,1)
  const balances=await state()
  assert.equal(balances.reduce((a,b)=>a+b),5)
  assert(balances.every(q=>q>=0))
  console.log('PASS transfer, double submit, pair, workshop, permissions, concurrent debit and return')
})().catch(err=>{console.error(err.message,err.stack.split('\n').slice(-2));process.exitCode=1})
