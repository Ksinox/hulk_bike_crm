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
  return async (path='',input,status=200)=>{
    const res=await fetch(root+'stock'+path,{redirect:'error',headers:{cookie,'Content-Type':'application/json'},
      ...(input?{method:'POST',body:JSON.stringify(input)}:{})})
    assert.equal(res.status,status,path+' '+res.status)
    return res.json()
  }
}
;(async()=>{
  const d=await client('director'),m=await client('mechanic')
  const op=(kind,part,location,amount=1)=>({kind,part,location,amount,token:crypto.randomUUID()})
  const supplier=await d('/suppliers',{name:'Поставка '+tag})
  await m('/suppliers',{name:tag},403)
  await d('/suppliers',{name:' ПОСТАВКА   '+tag.toLowerCase()},409)
  const lone={name:'Одна деталь '+tag,sku:'00-ONE-'+tag}
  await d('',{...lone,kind:'create',token:crypto.randomUUID(),amount:1,
    extra:{supplier:supplier.id,description:'Одна штука'}})
  const one=(await d()).items.find(p=>p.sku===lone.sku)
  assert.equal(one.supplier_ref,supplier.id)
  const archive={part:one.id,previous:lone,version:one.detail_version}
  await m('',op('issue',one.id,1))
  assert.equal((await m()).items.find(p=>p.id===one.id).held,1)
  assert.equal((await d()).items.find(p=>p.id===one.id).quantity,0)
  assert.match((await d('/archive',archive,409)).message,/выдачи/)
  await m('',op('return',one.id,1))
  assert.equal((await d()).items.find(p=>p.id===one.id).quantity,1)
  const historyOne='/history?part='+one.id+'&location=1'
  assert.deepEqual((await d(historyOne)).items.map(x=>x.kind),['return','issue','create'])
  assert.deepEqual((await m(historyOne)).items.map(x=>x.kind),['return','issue'])
  const update={id:supplier.id,version:supplier.version,hidden:true,name:'Скрыт '+tag}
  await m('/suppliers',update,403)
  await d('/suppliers',update)
  await d('/suppliers',update,409)
  assert.equal((await d()).items.find(p=>p.id===one.id).supplier_ref,supplier.id)
  await d('',{kind:'create',token:crypto.randomUUID(),amount:1,name:tag,sku:'hidden-'+tag,
    extra:{supplier:supplier.id,description:''}},409)
  assert(!(await d()).items.some(p=>p.sku==='hidden-'+tag))
  console.log('PASS supplier rights, uniqueness, hidden link, lone item held, archive blocked, return and history')
  const form={name:tag,color:'#1155aa'}
  await m('/locations',form,403)
  const b=(await d('/locations',form)).id
  await d('/locations',form,409)
  const previous={name:tag,sku:'00'+tag}
  const create={kind:'create',...previous,amount:5,token:crypto.randomUUID()}
  await m('',create,403)
  await Promise.all([d('',create),d('',create)])
  const matches=(await d()).items.filter(p=>p.sku===previous.sku)
  assert.equal(matches.length,1)
  const part=matches[0].id
  const inspect=async (location)=> (await d('?location='+location)).items.find(p=>p.id===part).quantity
  await d('',op('receive',part,b,2))
  await m('',op('receive',part,b),403)
  const issue=op('issue',part,b)
  await Promise.all([m('',issue),m('',issue)])
  await m('',{...issue,location:1},409)
  await m('',op('return',part,1),409)
  assert.equal(await inspect(1),5)
  assert.equal(await inspect(b),1)
  const history='/history?part='+part+'&location='+b
  assert.deepEqual((await m(history)).items.map(x=>x.kind),['issue'])
  assert.deepEqual((await d(history)).items.map(x=>x.kind),['issue','receive'])
  const extra={version:0,description:'Проверка',supplier:null}
  const edit={part,previous,...previous,extra}
  await m('/edit',edit,403)
  await d('/edit',{...edit,extra:{...extra,photo:'AQID'}},400)
  await d('/edit',{...edit,extra:{...extra,supplier:tag}},409)
  await d('/edit',edit)
  await d('/edit',edit,409)
  const saved=(await m()).items.find(p=>p.id===part)
  assert.equal(saved.description,extra.description)
  assert.equal(saved.supplier_ref,null)
  assert.equal(saved.detail_version,1)
  assert.deepEqual((await m()).suppliers,[])
  assert.equal(saved.quantity,5)
  await m('/archive',{part,previous,version:1},403)
  const stale=await d('/archive',{part,previous,version:0},409)
  assert.match(stale.message,/изменилась/)
  await d('/archive',{part,previous,version:1},409)
  await m('/edit',{part,previous,...previous},403)
  await d('/edit',{part,previous,...previous,quantity:100},400)
  await d('/history?before=9999999999999999999',null,400)
  await d('/history?part=-1',null,400)
  await d('/history?from=2025-01-02T00:00:00Z&until=2025-01-01T00:00:00Z',null,400)
  await m('/history?actor=1',null,400)
  for(let j=0;j<10;j++)await Promise.all(Array.from({length:10},()=>d('',op('receive',part,b))))
  const page=await d(history)
  assert.equal(page.items.length,50)
  await d('',op('receive',part,b))
  const page2=await d(history+'&before='+page.next)
  const page3=await d(history+'&before='+page2.next)
  const all=[...page.items,...page2.items,...page3.items]
  assert.equal(new Set(all.map(x=>x.id)).size,102)
  assert.equal(page3.next,null)
  assert(all.every(x=>x.part===part&&x.location_id===b))
  assert.equal((await m(history)).items.length,1)
  const result=await Promise.allSettled([m('',op('issue',part,b,102)),m('',op('issue',part,b,102))])
  assert.equal(result.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(await inspect(b),0)
  assert.equal(await inspect(1),5)
  await d('',op('issue',part,1,5))
  const blocked=await d('/archive',{part,previous,version:1},409)
  assert.match(blocked.message,/выдачи/)
  console.log('PASS',tag,'two locations, role and held scope, replay, nonnegative stock, archive guards, cursor 102/102')
})().catch(e=>{console.error(e.message,e.stack.split('\n').slice(-2));process.exitCode=1})
