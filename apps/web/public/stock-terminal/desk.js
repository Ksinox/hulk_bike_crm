'use strict'
// Редактор в изолированном фрейме. Только оболочка имеет доступ к сессии CRM.
let desk=null
function deskButton(){
 return admin()?btn('desk','Все разделы склада','Boxes','btn full deskOpen'):''
}
function leaveDesk(){
 if(!desk)return
 if(desk.writing)return alertUser('Дождитесь сохранения')
 if(desk.failure&&!confirm('Закрыть без сохранения последних изменений?'))return
 clearInterval(desk.monitor);desk.port.close();desk.panel.remove();desk=null
 $('main').inert=false;prior='';void sync(true)
}
async function showDesk(open=''){
 if(desk||!admin()||pending)return
 const panel=document.createElement('section'),ch=new MessageChannel(),port=ch.port1
 const d=desk={panel,port}
 panel.className='deskPane'
 panel.innerHTML='<header><button class="btn" type="button" id="deskExit">‹ Склад</button><span role="status">Загрузка…</span><button class="btn" id="deskReload">Обновить</button></header><iframe title="Документы склада" sandbox="allow-scripts allow-forms allow-downloads allow-modals"></iframe>'
 if(!history.state?.terminal)history.pushState({terminal:true},'')
 document.body.append(panel);$('main').inert=true
 const label=panel.querySelector('span'),frame=panel.querySelector('iframe')
 $('#deskExit').onclick=leaveDesk
 $('#deskReload').onclick=()=>{leaveDesk();if(!desk)void showDesk()}
 function fail(message){
  if(d!==desk)return
  d.failure=true;frame.inert=true
  label.textContent=message
  label.setAttribute('role','alert')
  label.style.color='#9f241b'
 }
 async function flush(){
  if(d!==desk||!d.queue||d.writing||d.failure)return
  d.writing=true;frame.inert=true
  const body=d.queue;d.queue=null;body.version=d.version;body.identifiers=2
  label.textContent='Сохранение…'
  try{
   const result=await request('stock/desk',body)
   if(result.reload||!result.version)return fail('Запись принята. Обновите склад.')
   d.version=result.version;label.textContent='В CRM ✓'
  }catch(e){
   if(e.status===401||e.status===403){d.writing=false;leaveDesk();return init()}
   fail(e.status?e.message:'Связь прервана. Проверьте запись после обновления.')
   if(!e.status){
    const retry=document.createElement('button');retry.className='btn';retry.textContent='Повторить'
    retry.onclick=()=>{retry.remove();d.failure=false;frame.inert=false;label.style.color='';d.queue=body;void flush()}
    panel.querySelector('header').append(retry)
   }
  }finally{d.writing=false;if(!d.failure){frame.inert=false;void flush()}}
 }
 try{
  const [view,src]=await Promise.all([request('stock/desk'),fetch('desk.html?v=20',{cache:'no-store'}).then(r=>r.text())])
  if(d!==desk)return
  d.version=view.version
  if(open.startsWith('item:'))open='edit:'+view.partIds.indexOf(+open.split(':')[1])
  if(open.startsWith('lossItem:'))open='archiveLoss:'+view.partIds.indexOf(+open.split(':')[1])
  view.data.wh=Math.max(view.ids.indexOf(locationId),0)
  port.onmessage=({data})=>{
   if(d!==desk||!admin()||d.failure)return
   if(data.type==='archive'||data.type==='archiveHistory'){
    if(d.writing||d.queue||!Number.isInteger(data.index))return
    return void request('stock/desk').then(current=>{
      if(d!==desk||d.failure||d.writing)return
      const id=current.partIds[data.index],item=current.data.items[data.index]
      if(!id||!item||d.version!==current.version)return fail('Обновите редактор. Склад изменился.')
      if(data.type==='archiveHistory')return archiveHistory(id)
      return confirmRemoval({id,name:item.name,sku:item.sku})
    }).catch(()=>alertUser('Не удалось получить товар. Обновите склад.'))
   }
   if(data.type==='leave')return leaveDesk()
   if(data.type==='save'){
    d.queue={data:JSON.parse(data.json),token:crypto.randomUUID()}
    void flush()
   }else if(data.type==='scan')openScanner(code=>port.postMessage({code}))
   else if(data.type==='photo')void takePhoto()
   else if(data.type==='ready'){d.ready=true;if(!d.writing)label.textContent='Из CRM'}
   else if(data.type==='fail')fail('Ошибка редактора')
  }
  frame.onload=()=>{frame.onload=null;frame.contentWindow.postMessage({data:view.data,staff:view.staff,actor:me.name,open},'*',[ch.port2])}
  frame.srcdoc=src
  d.monitor=setInterval(async()=>{
   if(desk!==d||!d.ready||d.writing||d.failure||document.hidden)return
   const v=d.version
   try{
    const current=await request('stock/desk/version')
    if(desk===d&&!d.writing&&!d.failure&&v===d.version&&v!==current.version){
      label.textContent='Склад изменён. Обновите'
      label.style.color='#984600'
    }
   }catch(e){
    if(desk!==d||d.writing)return
    if([401,403].includes(e.status)){d.failure=false;leaveDesk();void init()}
    else if(!d.failure)label.textContent='Нет связи'
   }
  },15000)
  setTimeout(()=>{if(!d.ready)fail('Обновите редактор')},10000)
 }catch(e){fail(e.message)}
}
window.addEventListener('beforeunload',e=>{if(desk?.writing||desk?.failure){e.preventDefault();e.returnValue=''}})
