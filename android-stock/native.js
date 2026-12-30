'use strict'
// Only the bundled top-level document may request Android UI. No session data crosses this bridge.
;(()=>{
  const send = data => prompt('stock.android',JSON.stringify(data))
  let previous='',serial=0
  function reflect(){
    const board=document.querySelector('main [data-route=home]')
    const visible=board && me && !desk && !scanner && !modal.open && !$('#status').textContent && !$('#notice').textContent
    const model = visible?{title:warehouse(),role:testingMechanic?'Механик · тест':admin()?'Директор':'Механик',
      qty:db.items.reduce((s,p)=>s+p.quantity,0),items:db.items.length,
      buttons:[...board.querySelectorAll('button[data-a]')].map(b=>[b.dataset.a,b.title||b.innerText])}:null
    const key=JSON.stringify(model)
    if(key!==previous){previous=key;send({home:model})}
  }
  window.androidAction=a=>{
    const button=[...document.querySelectorAll('main [data-route=home] button[data-a]')].find(b=>b.dataset.a===a)
    if(button&&!button.disabled&&!desk&&!scanner&&!modal.open)button.click()
  }
  const fallback=readCamera
  readCamera=async session=>{
    session.native=++serial
    if(send({camera:serial})!=='ok')return fallback(session)
  }
  window.androidRead=(seq,result,code)=>{
    if(!scanner||scanner.native!==seq)return
    if(result==='manual')$('#manualScan').click()
    else if(result==='read')acceptCode(code)
    else if(result==='fallback')void fallback(scanner)
    else closeCamera()
  }
  new MutationObserver(reflect).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','inert']})
  reflect()
})()
