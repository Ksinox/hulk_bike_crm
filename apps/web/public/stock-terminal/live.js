'use strict'
if(!['localhost','crm-preview.104-128-128-96.sslip.io'].includes(location.hostname))throw new Error('Только для Preview')
const api=location.hostname==='localhost'?'http://localhost:45439/api/':'https://api-preview.104-128-128-96.sslip.io/api/'
let me,route='home',id,query='',kind='',pending=false,requestKey,epoch=0,prior='',timer,scanLookup=false
const db={items:[],history:[],cart:[],offline:false},pref={},selecting=false,copyMode=false
const active=()=>db.items,myDocs=()=>db.history,stock=p=>p.quantity,itemQty=p=>num(p.quantity)+' шт.'
const roundQty=Math.round,qtyText=num,admin=()=>!testingMechanic&&['director','creator'].includes(me?.role)
const permit=k=>admin()||!['inc','sale'].includes(k),art=()=>'<span class="art noPicture">'+I('Package',24)+'</span>'
const setting=(key,def=true)=>def
const keys={transfer:'Перемещение',create:'Добавить товар',receive:'Новый приход',issue:'Взять со склада',return:'Возврат'}
const actions={transfer:'Переместить',create:'Добавить',receive:'Принять',issue:'Взять себе',return:'Вернуть'}
const shortcuts=()=>new Map(Object.entries({
  catalog:{t:'Товары',i:'Boxes'},docs:{t:admin()?'Журнал':'Мои выдачи',i:'History'},
  ...(admin()?{reports:{t:'Отчёты',i:'ChartNoAxesCombined'},create:{t:'Добавить товар',i:'Plus'},'new:inc':{t:'Новый приход',i:'Plus'}}:{}),
  ...(admin()||!isShop()?{'new:sale':{t:admin()?'Взять со склада':'Взять',i:'Minus'}}:{}),
  ...(admin()?{'new:move':{t:'Перемещение',i:'ArrowUpRight'}}:{}),scan:{t:'Сканировать',i:'ScanBarcode'},
  ...(!admin()&&!isShop()?{basket:{t:'Набор деталей'+(basket().lines.length?' · '+basket().lines.length:''),i:'Boxes'}}:{}),
  return:{t:'Возврат',i:'RotateCcw'}
}))
const part=()=>db.items.find(p=>p.id===id)
function alertUser(text){
  clearTimeout(timer);$('#notice').textContent=text
  timer=setTimeout(()=>$('#notice').textContent='',2200)
}
async function request(path,body){
  const res=await fetch(api+path,{credentials:'include',cache:'no-store',signal:AbortSignal.timeout(12000),
    headers:{...(body?{'Content-Type':'application/json'}:{}),
        ...(testingMechanic&&path.startsWith('stock')?{'X-Stock-Preview':'mechanic-demo'}:{})},
      ...(body?{method:'POST',body:JSON.stringify(body)}:{})})
  const data=await res.json()
  if(!res.ok)throw Object.assign(new Error(data.message||({401:'Проверьте профиль и пароль Preview',403:'Нет доступа к складу',429:'Слишком много попыток. Попробуйте позже'}[res.status]||'Не удалось выполнить операцию')),{status:res.status})
  return data
}
function go(next,op='',pid){
  const keep=next==='catalog'&&route==='part'||next==='part'&&route==='catalog'
  if(!keep){query='';scanLookup=false;if(next==='catalog')resetBrowse()}
  closeCamera();modal.close();journal=null;route=next;kind=op;id=pid
  if(route!=='home'&&!history.state?.terminal)history.pushState({terminal:true},'')
  if(route==='home'&&history.state?.terminal)history.back()
  render()
}
function login(tiles){
  const body=tiles.map(t=>row('user:'+t.id,esc(t.name),esc(t.login),'UserRound')).join('')
  terminal('Вход в склад','',card(body),'','','','retry')
  document.querySelectorAll('[data-a^="user:"]').forEach(el=>el.onclick=()=>{
    const t=tiles.find(t=>t.id===+el.dataset.a.split(':')[1])
    terminal('Вход в склад','',form(box(headline(esc(t.name))+inp('password','Пароль Preview','','','password','required autocomplete="current-password"')+submit('Войти')),'login'),'','','','retry')
    $('form').dataset.login=t.login;$('input').focus()
  })
}
async function init(){
  ++epoch;testingMechanic=false;db.canSwitch=false;db.origins=[];requestKey=null;me=null;journal=null;modal.close();resetBrowse();locations=[];locationId=1;prior='';closeCamera();db.items=[];db.history=[];db.suppliers=[];modal.supplierList=[];db.offline=false
  $('#status').textContent='';$('main').textContent='Открываем склад…'
  try{
    try{me=await request('auth/me')}catch(e){if(e.status!==401)throw e}
    if(!me){route='login';login((await request('auth/tiles')).items);return}
    if(me.mustChangePassword){location.replace('/#/account');return}
    if(!admin()&&me.role!=='mechanic'){
      terminal('Склад','',box(note('У этого профиля нет доступа к запчастям. Выберите директора или механика.')+primary('logout','Сменить профиль','UserRound')),'','','','logout')
      me=null;return
    }
    try{locationId=Number(new URLSearchParams(location.search).get('store'))||Number(localStorage.getItem(locationKey()))||1}catch{}
    route='home';kind='';id=undefined;query='';await sync(true)
    if(admin()&&location.hash==='#desk')void showDesk()
  }catch(e){offline()}
}
function offline(){
  db.offline=true
  $('#status').innerHTML='Нет связи со складом. '+btn('retry','Повторить')
  const button=$('main form button[type=submit]');if(button)button.disabled=true
}
async function sync(force=false,targetId=locationId){
  if(desk||!me || (pending&&!force))return
  const ticket=++epoch
  try{
    const next=await request('stock?location='+targetId)
    if(ticket!==epoch)return
    if(testingMechanic&&!next.demo)throw new Error('Проверка профиля недоступна')
    db.canSwitch=next.canSwitch;db.origins=next.origins||[]
    const data=JSON.stringify(next)
    const changed=prior!==data
    const wasOffline=db.offline;db.offline=false;$('#status').textContent=''
    if(!changed&&!force&&!wasOffline){
      if(route==='part')void showBalances(id)
      return
    }
    const switched=locationId!==next.location
    locations=next.locations;locationId=next.location
    try{localStorage.setItem(locationKey(),String(locationId))}catch{}
    prior=data;db.items=next.items.map(p=>({...p,unit:'шт.',min:0}));db.history=next.history;db.suppliers=next.suppliers
    if(route==='docs'&&journal){
      if(switched){journalPage(part());return}
      void loadJournal(false,true);return
    }
    if(route==='edit'&&kind!=='create'&&!part()){go('catalog');alertUser('Товар в архиве');return}
    if(!$('main form')){
      const top=$('.body')?.scrollTop||0
      if(!switched&&route==='catalog' && $('#results'))refreshList()
      else render()
      if($('.body'))$('.body').scrollTop=top
    }else{
      if(!pending&&$('main form button[type=submit]'))$('main form button[type=submit]').disabled=false
      updateQty()
    }
  }catch(e){if(ticket===epoch){if(e.status===401||e.status===403)return init()
    if(e.status===404&&targetId!==1&&targetId===locationId)return sync(true,1)
    offline()}}
}
function form(html,type='stock'){return '<form class="stack liveForm" data-type="'+type+'">'+html+'</form>'}
function submit(text){return '<button type="submit" class="btn full primary">'+text+'</button>'}
function search(){return '<div class="termQuery"><div class="search">'+I('Search')+'<input type="search" id="search" placeholder="Название или код" aria-label="Найти товар" value="'+esc(query)+'"></div>'+icon('scan','ScanBarcode','Сканировать')+'</div>'}
function docRows(pid){
  return db.history.filter(m=>!pid||m.part===pid).map(m=>row('',esc(m.name),esc(direction(m))+' · '+esc(m.employee)+(m.job?" · ремонт №"+esc(m.job):"")+(m.document?" · документ №"+esc(m.document):"")+(m.tested?' · тест':'')+'<br>'+new Date(m.created_at).toLocaleString('ru-RU'),moveOut(m.kind)?'ArrowUpRight':'ArrowDownLeft',esc(movementNames[m.kind])+' '+m.amount+'<small>Остаток '+m.balance+'</small>')).join('')||empty('Нет операций')
}
function render(){
  const p=part()
  if(route==='home'){
    const head='<div class="launchHead">'+icon('drawer','Menu','Меню')+'<button data-a="locations" class="launchPlace"><strong>Халк Байк · '+(admin()?'Директор':'Механик')+'</strong><span><span>'+esc(warehouse())+'</span>'+I('ChevronDown',12)+'</span></button>'+icon('profile','UserRound','Мой профиль')+'</div>'
    $('main').innerHTML='<div class="launchHome body" data-route="home"><div class="launchWidth">'+head+modeButton()+deskButton()+boardHtml([...shortcuts().keys()],10)+'</div></div>'
  }else if(route==='drawer'||route==='profile'){
    terminal('Халк Байк','',box(headline(esc(testingMechanic?'mechanic-demo':me.name),chip(admin()?'Директор':'Механик'))+modeButton()+
      (admin()?deskButton()+btn('extend:docs','Документы')+btn('extend:count','Инвентаризация')+btn('extend:orders','Заказы')+btn('extend:expenses','Затраты')+btn('extend:groups','Группы товаров')+btn('extend:setup','Настройки')+btn('directory','Склады','Package')+btn('suppliers','Поставщики','Users'):'')+[...shortcuts()].map(([k,v])=>btn(k,launchSymbol(k,v.i)+v.t,'','drawerItem')).join('')+btn('logout','Выйти','LogOut')),'','','','home')
  }else if(route==='catalog'){
    terminal(keys[kind]||'Товары',locationButton()+icon('sort','ArrowDownAZ','Сортировка'),catalogOptions()+'<div id="results" class="size0"></div>',admin()&&!kind?fab('create','Plus','Добавить товар'):'','<span id="goodsTotal"></span>',search(),'home')
    refreshList()
  }else if(route==='docs'){
    journalPage(p)
  }else if(route==='basket'&&!admin()&&!isShop()){basketPage()
  }else if(route==='reports'){
    terminal('Отчёты','',box(deskButton()+headline('Остатки')+bill([['Товаров',db.items.length],['В наличии',num(db.items.reduce((s,v)=>s+v.quantity,0))+' шт.']])+db.items.map(goodsEntry).join('')),'','','','home')
  }else if(route==='part'&&p){
    terminal('Товар',locationButton(),box(title(esc(p.name),esc(productCodes(p)))+(admin()?btn('editProduct','Редактировать','','btn full')+btn('openCard:'+p.id,'Поля, цены и метки','Boxes','btn full'):'')+partExtra(p)+movementButtons(p)+bill([['На складе «'+esc(warehouse())+'»',p.quantity+' шт.'],['Выдано вам без возврата',p.held+' шт.']])+
      (p.held?'<p>'+(admin()?'Вы взяли на руки. Возврат увеличит остаток этого склада.':isShop()?'Это ваши выдачи в общей мастерской.':'Ваши выдачи с этого склада учтены в мастерской.')+'</p>':'')+
      (admin()?btn('move:'+id,'Переместить','ArrowUpRight','btn full primary'):'')+
      (admin()||!isShop()?primary('quick:sale',admin()?'Взять себе':'Взять в мастерскую','Minus'):'')+(p.held?primary('quick:return','Вернуть','RotateCcw'):'')+
      (admin()?btn('quick:inc','Принять','Plus'):'')+btn('movement:'+id,'Движения товара','History')+
      headline('Наличие на складах')+'<div id="balances">Загрузка…</div>'+headline('Последние движения')+docRows(id)),'','','','catalog')
    void showBalances(id)
  }else if(route==='editProduct'&&p&&admin()){
    editProduct(p)
  }else if(route==='edit'&&(kind==='create'||p)){
    const creating=kind==='create'
    const start=creating?'<div class="createItem stack">'+
      entry('name','Название товара','','required maxlength="120"')+
      entry('sku','Артикул','','maxlength=64')+'<div>'+entry('barcode','Штрихкод','','maxlength="64" autocomplete="off" autocapitalize="off" spellcheck="false"')+
      btn('scanSku','Сканировать код','ScanBarcode','btn full codeAction')+'</div>'+extraFields():title(esc(p.name),esc(productCodes(p)))
    terminal(!admin()&&kind==='issue'?'Взять в мастерскую':keys[kind],'',form(box(start+moveFields()+
      (admin()&&kind==='issue'?'<p>Со склада «'+esc(warehouse())+'» на руки вам. Для отправки на другой склад используйте «Переместить».</p>':'')+
      countButtons('amount',creating?'Приход, шт.':'Количество, шт.',1,1,100000)+'<div id="balance"></div>'+(creating?photoFields():'')+submit(!admin()&&kind==='issue'?'Взять в мастерскую':actions[kind])+(!admin()&&kind==='issue'?btn('putInBasket','Добавить в набор','Plus','btn full'):'')+(creating?'</div>':''))),'','','',kind==='create'?'home':'catalog')
    updateQty()
  }else go('home')
}
function updateQty(){
  const el=$('[name=amount]');if(!el)return
  const p=part(),val=Number(el.value),max=kind==='return'?returnLimit(p):['issue','transfer'].includes(kind)?p.quantity:100000
  el.max=Math.min(100000,max);el.step='1'
  $('#balance').textContent=!el.checkValidity()?(val>max?'Доступно только '+max+' шт.':'Введите целое количество от 1 до '+el.max):p?'Остаток: '+p.quantity+' → '+(p.quantity+(['issue','transfer'].includes(kind)||shopReturn()?-val:val))+' шт.':''
  $('button[type=submit]').disabled=pending||db.offline||!el.checkValidity()||(kind==='transfer'&&!$('[name=to]')?.value)
}
function findCode(v,exact=false){
  const op=kind
  go('catalog',op);query=v.trim()
  scanLookup=exact||!db.items.some(p=>[p.sku,p.name].some(s=>s.toLowerCase().includes(query.toLowerCase())))
  $('#search').value=query;refreshList()
}
window.addEventListener('popstate',()=>{
  if(modal.open){modal.close();if(route!=='home')history.pushState({terminal:true},'');return}
  if(desk&&!scanner&&!closingScan){history.pushState({terminal:true},'');desk.port.postMessage({back:true});return}
  if(closingScan){closingScan=false;return}
  if(scanner){closeCamera(false);return}
  if(!me||route==='home')return
  if(pending){history.pushState({terminal:true},'');return}
  const back=$('.launchHead button')?.dataset.a
  if(back?.startsWith('part:'))return go('part','',+back.slice(5))
  go(back==='catalog'?'catalog':'home')
})
window.addEventListener('offline',offline)
window.addEventListener('online',()=>me?sync(true):init())
document.addEventListener('visibilitychange',()=>{if(document.hidden&&scanner)closeCamera();else if(!document.hidden)void sync()})
document.addEventListener('input',e=>{if(e.target.id==='search'){scanLookup=false;query=e.target.value;refreshList()}else if(e.target.name==='amount')updateQty()})
document.addEventListener('change',e=>{if(['origin','to'].includes(e.target.name))updateQty()})
document.addEventListener('click',async e=>{
  const action=e.target.closest('[data-a]')?.dataset.a
  if(!action||pending)return
  const [a,n]=action.split(':')
  if(a==='user')return
  if(a==='extend')return showDesk(n==='count'?'new:count':n)
  if(a==='desk')return showDesk(n?'doc:'+n:'')
  if(a==='openCard')return showDesk('item:'+n)
  if(a==='pickMore'&&!admin())return go('catalog','issue')
  if(a==='basketScan'&&!admin())return openScanner(code=>{
    const p=db.items.find(v=>skuKey(v.sku)===skuKey(code)||v.codes?.some(c=>skuKey(c)===skuKey(code)))
    if(p)go('edit','issue',p.id);else alertUser('Товар не найден')
  })
  if(a==='putInBasket')return addToBasket(Number($('[name=amount]').value))
  if(a==='dropLine'&&!admin()){
    const b=basket();b.lines=b.lines.filter(x=>x.part!==+n);b.token=null;saveBasket(b);return render()
  }
  if(a==='testProfile')return flipProfile()
  if(a==='move'&&admin())return go('edit','transfer',+n)
  if(a==='retry')return me?sync(true):init()
  if(a==='logout'){
    try{await request('auth/logout',{});await init()}catch{offline()}return
  }
  if(a==='suppliers'&&admin())return suppliersDialog()
  if(a==='newSupplier'&&admin())return supplierEditor()
  if(a==='supplierEdit'&&admin())return supplierEditor(modal.supplierList[+n])
  if(a==='dismiss')return modal.close()
  if(a==='locations')return locationPicker()
  if(a==='chooseLocation')return switchLocation(+n)
  if(a==='directory'&&admin())return locationPicker(true)
  if(a==='sortLocations'&&admin()){reverseNames=!reverseNames;return locationPicker(true)}
  if(a==='createLocation'&&admin())return newLocation()
  if(a==='actions')return actionsFor(itemById(n))
  if(a==='movement')return go('docs','',+n)
  if(a==='where')return showBalances(+n,true)
  if(a==='change'&&admin())return go('editProduct','',+n)
  if(a==='archiveHistory')return archiveHistory(+n)
  if(a==='archiveMore')return archiveHistory(+n,action.split(':')[2])
  if(['resolveReturn','resolveMove','resolveLoss'].includes(a))return resolveArchive(a,+n)
  if(a==='remove'&&admin())return confirmRemoval(itemById(n))
  if(a==='sort'){browse.sort=browse.sort==='name'?'new':'name';$('#sortBy').value=browse.sort;refreshList();return}
  if(a==='resetBrowse'){resetBrowse();query='';scanLookup=false;render();return}
  if(a==='older')return loadJournal(true)
  if(a==='refreshDocs')return loadJournal()
  if(a==='clearDocs'){$('.journalForm').reset();return filterJournal($('.journalForm'))}


  if(a==='upCount'||a==='downCount'){const el=$('[name=amount]');el.value=Math.max(1,+el.value+(a==='upCount'?1:-1));updateQty();return}
  if(a==='part'){return go(kind?'edit':'part',kind,+n)}
  if(a==='quick')return go('edit',({sale:'issue',inc:'receive',return:'return'})[n],id)
  if(a==='new'||a==='return')return go('catalog',a==='return'?'return':n==='inc'?'receive':n==='move'?'transfer':'issue')
  if(a==='scan')return openScanner()
  if(a==='takePhoto'&&admin())return takePhoto()
  if(a==='clearPhoto'&&admin())return setPhoto(null)
  if(a==='editProduct'&&admin())return go('editProduct','',id)
  if(a==='scanSku'&&admin()&&(kind==='create'||route==='editProduct'))return openScanner($('[name=barcode]'))
  if(a==='create'&&admin()){
    const code=scanLookup?query:''
    go('edit','create')
    if(code)$('[name=barcode]').value=code
    return
  }
  go(a,a==='scan'?kind:'')
})
document.addEventListener('submit',async e=>{
  e.preventDefault()
  if(pending)return
  const form=e.target,fields=Object.fromEntries(new FormData(form))
  if(form.dataset.type==='journal')return filterJournal(form)
  if(form.dataset.type==='scan')return acceptCode(fields.code)
  pending=true;++epoch
  const button=form.querySelector('button[type=submit]');button.disabled=true
  try{
    if(form.dataset.type==='login'){
      await request('auth/login',{login:form.dataset.login,password:fields.password,remember:true})
      await init();return
    }
    if(db.offline){offline();return}
    if(form.dataset.type==='basket')return await sendBasket(form)
    if(form.dataset.type==='supplier'&&admin())return await saveSupplier(form,fields)
    if(form.dataset.type==='location'&&admin())return await saveLocation(fields)
    if(form.dataset.type==='archive'&&admin())return await archiveProduct(form)
    if(form.dataset.type==='editProduct'&&admin())return await saveProduct(form,fields)
    if(kind==='create'&&!fields.sku.trim()&&!fields.barcode.trim())return alertUser('Укажите артикул или штрихкод')
    const input={kind,location:shopReturn()?Number(fields.origin):locationId,...(kind==='transfer'?{to:Number(fields.to)}:{}),amount:Number(fields.amount),...(kind==='create'?{sku:fields.sku.trim(),barcode:fields.barcode.trim(),name:fields.name.trim(),extra:productExtra(form,fields)}:{part:id})}
    const signature=JSON.stringify([me.id,testingMechanic,input])
    if(requestKey?.signature!==signature)requestKey={signature,token:crypto.randomUUID()}
    await request('stock',{...input,token:requestKey.token})
    requestKey=null;await sync(true);if(!me)return;go('catalog');alertUser((input.kind==='transfer'?'Перемещено · '+placeName(input.location)+' → '+placeName(input.to):!admin()&&input.kind==='issue'?'В мастерской':'Сохранено')+' · '+input.amount+' шт.')
  }catch(err){
    if(err.status===401&&me)return init()
    const msg=err.status?err.message:'Нет ответа. Повторите с теми же данными.'
    const out=modal.open?$('.sheetError'):$('.error');if(out)out.textContent=msg
    if(!modal.open)alertUser(msg)
  }finally{pending=false;button.disabled=db.offline;updateQty()}
})
setInterval(()=>{if(!document.hidden)void sync()},2500)
void init()
