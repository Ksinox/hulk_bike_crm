'use strict'
// Общий журнал и журнал товара читают один и тот же разрешённый сервером срез.
let journal
const movementNames = {doc_in:'Приход по документу',doc_out:'Расход по документу', transfer_out:'Перемещение со склада',transfer_in:'Перемещение на склад',
  workshop_in:'В мастерскую',workshop_out:'Из мастерской',create: 'Новый товар', receive: 'Приход', issue: 'Выдача', return: 'Возврат' }

function journalPage(product) {
  const state = journal = { product, rows: [], params: new URLSearchParams({location:locationId}), seq: 0 }
  const types = Object.entries(movementNames)
    .filter(([k]) => admin() || ['issue','return','workshop_in','workshop_out'].includes(k))
    .map(([k, label]) => '<option value="'+k+'">'+label+'</option>').join('')
  const filters = '<details class="journalFilters"><summary>Период и вид операции</summary>'+
    '<div class="datePair"><label>С<input type="date" name="from"></label>'+
    '<label>По включительно<input type="date" name="until"></label></div>'+
    '<label>Операция<select name="kind"><option value="">Все операции</option>'+types+'</select></label></details>'
  const content = (admin()&&!product?deskButton():'')+(product ? headline(esc(product.name),chip(num(product.quantity)+' шт.'))+chip(esc(productCodes(product))) : '')+
    '<form data-type="journal" class="journalForm">'+
    '<label>Поиск<input type="search" name="q" maxlength="120" placeholder="'+
    (admin()?'Товар, код или сотрудник':'Название или код')+'"></label>'+filters+
    '<div class="journalButtons">'+submit('Найти')+btn('clearDocs','Сбросить')+'</div>'+
    '</form><div id="scope"></div><div id="journalHint" role="status"></div>'+
    '<div id="movements"></div><div id="older"></div>'
  terminal(product?'Движения товара':admin()?'Документы':'Мои выдачи', locationButton(), '<div class="journal">'+content+'</div>',
    '', '', '', product?'part:'+product.id:'home')
  if(product)state.params.set('part',product.id)
  void loadJournal()
}

function filterJournal(form) {
  const f = Object.fromEntries(new FormData(form))
  const params = new URLSearchParams({location:locationId})
  const labels = []
  if (f.from && f.until && f.from>f.until) {
    alertUser('Дата начала позже даты окончания')
    return
  }
  if(journal.product)params.set('part',journal.product.id)
  if(f.q.trim()){params.set('q',f.q.trim());labels.push('«'+f.q.trim()+'»')}
  if(f.kind){params.set('kind',f.kind);labels.push(movementNames[f.kind])}
  for(const key of ['from','until']){
    if(!f[key])continue
    const day = new Date(f[key]+'T00:00:00')
    labels.push((key==='from'?'с ':'по ')+day.toLocaleDateString('ru-RU'))
    // Конец выбранного дня по местному времени устройства, включая переходы на летнее время.
    if(key==='until')day.setDate(day.getDate()+1)
    params.set(key,day.toISOString())
  }
  journal.params=params
  form.querySelector('details').open=false
  $('#scope').textContent=labels.join(' · ')
  void loadJournal()
}

function movementCard(m) {
  const when=new Date(m.created_at).toLocaleString('ru-RU')
  const sign=moveOut(m.kind)?-1:1
  return '<details class="movement"><summary><span><b>'+esc(m.name)+'</b><small>'+esc(productCodes(m))+
    '</small><small>'+esc(direction(m))+' · '+when+'</small></span><strong>'+movementNames[m.kind]+'<br>'+
    (sign===1?'+':'−')+num(m.amount)+' шт.</strong></summary>'+
    (m.document&&admin()?btn('desk:'+m.document,'Документ №'+esc(m.document)):'')+bill([...(m.job?[['Ремонт','№'+esc(m.job)]]:[]),...(m.memo?[['Примечание',esc(m.memo)]]:[]),['Операция','№ '+esc(m.id)],['Склад',esc(m.location)],['Сотрудник',esc(m.employee)+(m.tested?' · тест':'')],...(m.pair_id?[['Связь',esc(m.pair_id.slice(0,8))]]:[]),
      ['Остаток',num(m.balance-sign*m.amount)+' → '+num(m.balance)+' шт.']])+
    (m.archived?chip('В архиве'):btn('part:'+m.part,'Открыть товар','Package'))+'</details>'
}

async function loadJournal(more=false, background=false) {
  const state=journal
  if(!state || route!=='docs' || (more && !state.next))return
  if(background && (state.busy || state.paged || $('.body').scrollTop>30 || $('.movement[open]'))){
    state.dirty=true
    $('#journalHint').innerHTML=btn('refreshDocs','Обновить список','History')
    return
  }
  const seq=++state.seq
  state.busy=true
  state.dirty=false
  const params=new URLSearchParams(state.params)
  if(more)params.set('before',state.next)
  else if(!background){
    state.rows=[];state.next=null;state.paged=false
    $('#movements').textContent=''
  }
  $('#older').textContent='Загружаем…'
  $('#journalHint').textContent=''
  try{
    const page=await request('stock/history?'+params)
    if(journal!==state || seq!==state.seq)return
    if(!more)$('#movements').textContent=''
    state.rows=more?state.rows.concat(page.items):page.items
    state.paged=more
    state.next=page.next
    $('#movements').insertAdjacentHTML('beforeend',page.items.map(movementCard).join('')||
      (state.rows.length?'':empty('Нет операций','Проверьте период и фильтры')))
    $('#older').innerHTML=state.next?btn('older','Показать ещё'):''
    if(state.dirty)$('#journalHint').innerHTML=btn('refreshDocs','Обновить список','History')
  }catch(e){
    if(journal!==state || seq!==state.seq)return
    if(e.status===401||e.status===403)return init()
    $('#older').innerHTML=note(esc(e.status?e.message:'Не удалось загрузить журнал'))+
      btn(more?'older':'refreshDocs','Повторить')
  }finally{
    if(state.seq===seq)state.busy=false
  }
}
