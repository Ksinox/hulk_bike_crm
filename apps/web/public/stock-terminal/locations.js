'use strict'
// The selected id is a view preference only. Balances and rights come from the API.
let locationId=1, locations=[], reverseNames=false
const locationKey=()=> 'hulk-stock-location-'+me.id
const warehouse=()=>locations.find(l=>l.id===locationId)?.name||'Основной склад'
const locationButton=()=>btn('locations',esc(warehouse())+' ▾','','locationChip')
const itemById=pid=>db.items.find(p=>p.id===Number(pid))
const modal=document.createElement('dialog')
modal.className='stockSheet'
document.body.append(modal)
modal.addEventListener('close',()=>{if(!modal.open)modal.replaceChildren()})
function sheet(title,body){
  modal.innerHTML=title?'<div class="pad stack"><div class="between"><h2>'+esc(title)+'</h2>'+
    icon('dismiss','X','Закрыть')+'</div>'+body+'<div class="sheetError" role="alert"></div></div>':body
  if(!modal.open)modal.showModal()
}
modal.addEventListener('click',e=>{
  if(e.target===modal&&!pending)modal.close()
})
modal.addEventListener('cancel',e=>{if(pending)e.preventDefault()})

function locationPicker(directory=false){
  const list=[...locations].sort((a,b)=>a.name.localeCompare(b.name,'ru',{numeric:true})*(reverseNames?-1:1))
  const rows=list.map(l=>row('chooseLocation:'+l.id,esc(l.name),l.id===locationId?'Текущий склад':'',
    '<span class="storeDot" style="background:'+l.color+'"></span>',l.id===locationId?'✓':'')).join('')
  sheet(directory?'Склады':'Текущий склад',
    '<input id="placeSearch" type="search" placeholder="Поиск склада" aria-label="Поиск склада">'+
    (directory?btn('sortLocations',reverseNames?'От Я до А':'От А до Я'):'')+
    '<div id="places">'+rows+'</div><p id="noPlaces" hidden>Нет совпадений</p>'+
    (admin()?(directory?primary('createLocation','Добавить склад','Plus'):btn('directory','Склады','Package')):''))
  $('#placeSearch').oninput=e=>{
    const q=norm(e.target.value)
    for(const el of $$('#places button'))el.hidden=!norm(el.querySelector('b').textContent).includes(q)
    $('#noPlaces').hidden=!!$('#places button:not([hidden])')
  }
}
function newLocation(){
  sheet('Добавить склад',form(entry('name','Название','','required maxlength="90"')+
    inp('color','Цвет склада','#2156e5','','color')+submit('Добавить склад'),'location'))
}
async function switchLocation(value){
  if(!locations.some(l=>l.id===value))return
  pending=true
  try{
    modal.close()
    if(value===locationId)return
    await sync(true,value)
    if(locationId===value)alertUser('Текущий склад · '+warehouse())
    else alertUser('Склад не переключён. Проверьте соединение')
  }finally{pending=false}
}
async function saveLocation(fields){
  const result=await request('stock/locations',{name:fields.name.trim(),color:fields.color})
  await sync(true)
  if(!me)return
  locationPicker(true)
  alertUser('Склад создан · '+result.name)
}

async function showBalances(pid,dialog=false){
  const p=itemById(pid)
  if(!p)return
  if(dialog)sheet('Наличие на складах',headline(esc(p.name))+'<div id="byLocation">Загрузка…</div>')
  const target=$(dialog?'#byLocation':'#balances')
  if(!target||target.dataset.busy)return
  target.dataset.busy='1'
  try{
    const data=await request('stock/availability/'+p.id)
    if(!target.isConnected)return
    const serialized=JSON.stringify(data)
    if(target.dataset.last===serialized)return
    target.dataset.last=serialized
    target.innerHTML=data.locations.map(l=>row('chooseLocation:'+l.id,esc(l.name),
      l.id===locationId?'Текущий склад':'Перейти на склад','',num(l.quantity)+' шт.')).join('')
  }catch{
    delete target.dataset.last
    target.textContent='Остатки по складам недоступны'
  }finally{delete target.dataset.busy}
}

function actionsFor(p){
  if(!p)return
  const k=':'+p.id
  sheet('','<div class="holdActions">'+btn('movement'+k,'Движения товара')+
    btn('where'+k,'Наличие на складах')+(admin()?btn('move'+k,'Переместить'):'')+(admin()?btn('remove'+k,'Удалить'):'')+'</div>')
}
function confirmRemoval(p){
  if(!admin()||!p)return
  sheet('Удалить товар?',form(headline(esc(p.name))+'<p>'+esc(p.sku)+'</p>'+
    '<p>Товар уйдёт в архив на всех складах. История сохранится. При остатке или незакрытой выдаче удалить нельзя.</p>'+
    btn('dismiss','Отмена')+submit('Удалить'),'archive'))
  modal.querySelector('form').original={part:p.id,version:p.detail_version,previous:{name:p.name,sku:p.sku}}
}
async function archiveProduct(form){
  await request('stock/archive',form.original)
  modal.close()
  await sync(true)
  if(me){go('catalog');alertUser('Товар в архиве')}
}

function interactiveRow(p){
  if(kind)return goodsEntry(p)
  return '<div class="gesture" data-item="'+p.id+'"><div class="behind" inert>'+
    icon('movement:'+p.id,'History','Движения товара')+
    (admin()?btn('change:'+p.id,'✎','','icbtn','Редактировать'):'')+
    '</div><div class="face">'+goodsEntry(p)+
    btn('actions:'+p.id,'•••','','icbtn','Действия · '+p.name)+'</div></div>'
}


// Adapted from warehouse-ui.js (90c21102), 520 ms hold and 38 px swipe.
function reveal(el) {
  for (const g of $$('.gesture.open')) {
    g.classList.remove('open')
    g.querySelector('.behind').inert = true
  }
  if (el) {
    const area = el.querySelector('.behind')
    el.style.setProperty('--shift', -area.offsetWidth + 'px')
    el.classList.add('open')
    area.inert = false
  }
}
let touch = null,
  swallow = null
document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.gesture')
  if (!el || !el.classList.contains('open')) reveal()
  if (!el || e.button !== 0 || !e.target.closest('.face .line')) return
  const t = { el, x: e.clientX, y: e.clientY, id: e.pointerId }
  touch = t
  t.timer = setTimeout(() => {
    if (touch !== t || !el.isConnected) return
    swallow = el
    touch = null
    actionsFor(itemById(+el.dataset.item), true)
  }, 520)
})
document.addEventListener('pointermove', (e) => {
  if (!touch || e.pointerId !== touch.id) return
  const x = e.clientX - touch.x,
    y = e.clientY - touch.y
  if (Math.hypot(x, y) > 9) clearTimeout(touch.timer)
  if (Math.abs(y) > 14 && Math.abs(y) > Math.abs(x)) touch = null
})
document.addEventListener('pointerup', (e) => {
  if (!touch || e.pointerId !== touch.id) return
  const { x, y, timer, el } = touch
  clearTimeout(timer)
  touch = null
  const dx = e.clientX - x
  if (Math.abs(dx) > Math.max(38, Math.abs(e.clientY - y)) || el.classList.contains('open')) {
    swallow = el
    reveal(dx < -38 ? el : null)
  }
})
document.addEventListener('pointercancel', () => {
  clearTimeout(touch?.timer)
  touch = null
})
document.addEventListener(
  'pointerdown',
  () => {
    swallow = null
  },
  true,
)
document.addEventListener(
  'click',
  (e) => {
    // После удержания под пальцем уже может оказаться действие открывшегося меню.
    if (swallow && e.detail) {
      e.stopImmediatePropagation()
      e.preventDefault()
    }
    swallow = null
  },
  true,
)
document.addEventListener('contextmenu', (e) => {
  const el = e.target.closest('.gesture')
  if (el) {
    e.preventDefault()
    if (swallow === el) return
    clearTimeout(touch?.timer)
    touch = null
    swallow = el
    actionsFor(itemById(+el.dataset.item))
  }
})
