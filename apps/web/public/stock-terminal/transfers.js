'use strict'
let testingMechanic=false
const isShop=()=>!!locations.find(l=>l.id===locationId)?.workshop
const shopReturn=()=>kind==='return'&&!admin()&&isShop()
const sourceRows=()=>db.origins?.filter(r=>r.part===id)||[]
const placeName=k=>locations.find(l=>l.id===+k)?.name||''
const moveOut=k=>['doc_out','issue','transfer_out','workshop_out'].includes(k)
const direction=m=>!m.other_location?m.location:moveOut(m.kind)?
  m.location+' → '+m.other_location:m.other_location+' → '+m.location
function modeButton(){
  return db.canSwitch?btn('testProfile',testingMechanic?'mechanic-demo · Вернуться к директору':'Проверить как механик',
    'UserRound','btn full testRole'+(testingMechanic?' asMechanic':'')):''
}
async function flipProfile(){
  if(!db.canSwitch||db.offline)return
  pending=true
  ++epoch
  requestKey=null
  modal.close()
  testingMechanic=!testingMechanic
  $('main').textContent='Переключаем профиль…'
  route='home';kind='';id=undefined;query='';journal=null;prior=''
  db.items=[];db.history=[];db.suppliers=[];db.origins=[];modal.supplierList=[]
  try{
    await sync(true)
    if(!db.offline&&me)alertUser(testingMechanic?'Проверка mechanic-demo · операции реальные':'Профиль директора')
  }finally{pending=false}
}
function moveFields(){
  if(kind==='transfer'){
    const targets=locations.filter(l=>l.id!==locationId)
    return '<p>Откуда · '+esc(warehouse())+'</p><label class="moveTarget">Куда<select required name="to">'+
      '<option value="">Выберите склад</option>'+targets.map(l=>'<option value="'+l.id+'">'+esc(l.name)+'</option>').join('')+'</select></label>'
  }
  if(!admin()&&kind==='issue')return '<p>'+esc(warehouse())+' → Мастерская</p>'
  if(shopReturn())return '<label class="moveTarget">Вернуть из мастерской на склад<select name="origin" required>'+
    sourceRows().map(r=>'<option value="'+r.origin+'">'+esc(placeName(r.origin))+' · у вас '+num(r.held)+' шт.</option>').join('')+'</select></label>'
  if(!admin()&&kind==='return')return '<p>Мастерская → '+esc(warehouse())+'</p>'
  return ''
}
function returnLimit(p){
  if(!shopReturn())return p.held
  const origin=Number($('[name=origin]')?.value)
  return Math.min(p.quantity,sourceRows().find(r=>r.origin===origin)?.held||0)
}
