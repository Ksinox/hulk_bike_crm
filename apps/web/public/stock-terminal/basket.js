'use strict'
// Черновик ограничен профилем и складом. Сервер заново проверяет все строки при проведении.
const basketKey=()=>['hb.basket',me.id,testingMechanic,locationId].join('/')
let volatileCart={}
function basket(){
 try{return JSON.parse(localStorage.getItem(basketKey()))||{lines:[],memo:''}}
 catch{return volatileCart[basketKey()]||{lines:[],memo:''}}
}
function saveBasket(b){
 volatileCart[basketKey()]=b
 try{localStorage.setItem(basketKey(),JSON.stringify(b))}catch{alertUser('Набор сохранён только до закрытия')}
}
function addToBasket(q){
 if(admin()||isShop()||!part())return
 const b=basket(),line=b.lines.find(x=>x.part===id)
 if(!Number.isInteger(q)||q<1||q+(line?.amount||0)>part().quantity)return alertUser('Проверьте количество с учётом набора')
 if(line&&!confirm('Уже в наборе · '+line.amount+' шт. Добавить ещё '+q+'?'))return
 if(line)line.amount+=q;else b.lines.push({part:id,amount:q})
 b.token=null;saveBasket(b);go('basket')
}
function basketPage(){
 const b=basket()
 const lines=b.lines.map(l=>{
  const p=itemById(l.part),max=p?.quantity||0
  return box('<div class="stack"><b>'+esc(p?.name||'Позиция недоступна')+'</b>'+
   '<small>'+esc(p?productCodes(p):'')+' · доступно '+max+' шт.</small><label>Количество<input required inputmode="numeric" name="basketQty" data-id="'+l.part+'" type="number" step="1" min="1" max="'+max+'" value="'+l.amount+'"></label>'+
   btn('dropLine:'+l.part,'Убрать из набора','Trash2')+'</div>')
 }).join('')
 const body='<div class="stack"><b>'+esc(warehouse())+' → Мастерская</b>'+
   btn('pickMore','Добавить из каталога','Plus','btn full')+btn('basketScan','Сканировать','ScanBarcode','btn full')+
   (lines?lines+'<label>Ремонт<select name="job"><option value="">Без привязки</option></select></label>'+
    '<label>Примечание<input name="memo" maxlength="300" value="'+esc(b.memo)+'"></label>'+
    submit('Взять в мастерскую · '+b.lines.length+' поз.'):'<p>Пока пусто. Добавьте детали, затем проверьте количество.</p>')+'</div>'
 terminal('Набор деталей','',form(body,'basket'),'','','','home')
 const field=$('[name=job]')
 if(!field)return
 if(b.job)field.add(new Option('Ремонт №'+b.job,b.job,true,true))
 request('stock/jobs').then(list=>{
  if(!field.isConnected)return
  const chosen=field.value
  field.length=1
  for(const j of list)field.add(new Option('Ремонт №'+j.id+' · скутер №'+j.scooter_id,j.id))
  if(chosen&&!list.some(j=>j.id===chosen))field.add(new Option('Проверьте ремонт №'+chosen,chosen))
  field.value=chosen
 }).catch(()=>{if(field.isConnected)alertUser('Список ремонтов недоступен. Черновик сохранён')})
}
function cartChange(e){
 const t=e.target
 if(!t.closest('form[data-type=basket]'))return
 const b=basket()
 if(t.name==='basketQty')b.lines.find(x=>x.part===+t.dataset.id).amount=Number(t.value)
 else if(['job','memo'].includes(t.name))b[t.name]=t.value
 else return
 b.token=null;saveBasket(b)
}
document.addEventListener('input',cartChange)
document.addEventListener('change',cartChange)
async function sendBasket(form){
 if(admin()||isShop())return
 const b=basket()
 if(!b.lines.length)return
 const total=b.lines.reduce((a,l)=>a+l.amount,0)
 if(!confirm(warehouse()+' → Мастерская\n'+b.lines.length+' позиций, '+total+' шт.'+(b.job?' · ремонт №'+b.job:'')+'\nПодтвердить выдачу?'))return
 b.token??=crypto.randomUUID();saveBasket(b)
 form.inert=true
 try{
  await request('stock/basket',{token:b.token,location:locationId,lines:b.lines,memo:b.memo,...(b.job?{job:+b.job}:{})})
  saveBasket({lines:[],memo:''})
  await sync(true)
  if(me){go('docs');alertUser('В мастерской · '+total+' шт.')}
 }finally{form.inert=false}
}
