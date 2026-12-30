// Сборка из выборки prototypes/warehouse (90c21102) и готовых зависимостей warehouse-lab.
// node android-stock/build-desk.cjs <каталог исходников прототипа> <warehouse-lab>
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert')
const [src,lab]=process.argv.slice(2).map(p=>path.resolve(p))
const work=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'hb-desk-'))
const read=n=>fs.readFileSync(path.join(src,n),'utf8').replace(/\r\n/g,'\n')
const write=(n,s)=>fs.writeFileSync(path.join(work,n),s)
const replace=(s,a,b,val)=>{const i=s.indexOf(a),j=s.indexOf(b,i+1);assert(i>=0&&j>i,a);return s.slice(0,i)+val+s.slice(j)}
// Внутри WebView жест должен прийти до обработчиков строк и прокрутки.
const captureSwipe=(s,el,end)=>{
  const start='  '+el+'.ontouchstart = ',i=s.indexOf(start),j=s.indexOf(end,i)
  assert(i>0&&j>i,el)
  const gesture=s.slice(i,j).trim().split('\n  '+el+'.on')
  assert.equal(gesture.length,3)
  return s.slice(0,i)+gesture.map((body,n)=>{
    const type=['touchstart','touchcancel','touchend'][n]
    const handler=body.slice(body.indexOf(' = ')+3).trim()
    return '  '+el+".addEventListener('"+type+"', "+handler+", {capture:true, passive:false})"
  }).join('\n')+'\n'+s.slice(j)
}
for(const n of fs.readdirSync(src).filter(n=>/\.(css|js)$/.test(n)||['appearance.cjs','icons.txt'].includes(n))){
 let s=read(n)
 if(n==='app.js'){
  s=s.replace("  const codes = codeList(p)", "  p.sku=(p.code||'').trim();p.code='';p.alt=''; if(!p.sku)return fail('Укажите артикул или штрихкод'); const codes=codeList(p)")
  s=s.replace('name="unique" ', 'name="unique" disabled checked ').replace("pref.uniqueBarcodes = f.unique === 'on'","pref.uniqueBarcodes = true")
  s=s.split('window.demo =')[0].replaceAll('staff[d.who]',"(d.employee?esc(window.hbInput.staff[d.employee]||'Директор'):staff[d.who])")
  s=s.replace(/^[ ]*\['(rights|backup|equip)',.*$/gm,'').replace(/^[ ]*row\('(backup|rights)',.*$/gm,'')
  s=s.replace('function validQty(p, v) {','function validQty(p, v) { if(!Number.isInteger(+v))return false;')

  s=replace(s,'const jobs =','let db = initial()', 'const jobs=[],initial=()=>window.hbInput.data\n')
  s=replace(s,'const user =','const roleName','const user=()=>esc(window.hbInput.actor)\n')
  s=replace(s,'const staff =','function newDoc',"const staff=['Механик','Администратор',user()]\n")
  s=replace(s,"    case 'reset':","    case 'locations':","    case 'profile':return go('setup')\n")
  s=replace(s,"    case 'login':","    case 'home':","    case 'login':return root('home')\n")
  s=replace(s,'function scanner(open)','\n}',"function scanner(open){return '<div class=\"actions\">'+primary('camera','Сканировать','ScanBarcode')+btn('manual','Ввести код','Keyboard')+'</div>'")
  s=replace(s,'async function camera(','function changeQty(', "async function camera(forProduct=false,trial=false){window.hbScan={forProduct,trial}; window.hbPort.postMessage({type:'scan'})}\n")
  s=s.replace('role = 0,','role = 2,').replace("function doAction(value) {","function doAction(value) {"+fs.readFileSync(path.join(__dirname,'desk-actions.inc'),'utf8'))
  s=s.replace("toast(order(d.k) ? 'Заказ сохранён' : 'Остатки обновлены')","toast('Проверяем документ в CRM…')")
 }
 if(n==='intro.js'){
  // Только иллюстрации для обучения. Они не попадают в db, каталоги и движения.
  s=replace(s,'    button.ontouchstart =','    button.addEventListener(',
    "    button.addEventListener('touchstart', e=>{press=e.touches.length===1?e.touches[0]:null},true)\n"+
    "    button.addEventListener('touchcancel', ()=>{press=null},true)\n")
  s=`function lessonExamples(){
    return [
      ['Свеча зажигания NGK','4627102211058',12,'шт.'],
      ['Колодки передние','4627102211065',2,'шт.'],
      ['Ремень вариатора','4627102211072',0,'шт.'],
      ['Масло 4Т 10W-40','4627102211089',8,'л'],
      ['Фильтр','4627102211096',2,'шт.'],
      ['Подшипник','4627102211102',1,'шт.']
    ].map(([name,code,count,unit],img)=>({name,code,stock:[count],unit,img}))
  }\n`+s.replace('seed().items','lessonExamples()')
    .replace('Печать и копии','Печатные формы')
    .replace('Печатайте этикетки и накладные. Сохраните копию склада для переноса данных.','Откройте CRM в браузере, чтобы сохранить или распечатать этикетки и накладные.')
    .replace('Копия сохранена','Пример накладной')
    .replace('Сегодня, 14:30','Печатная форма')
    .replace('Склад → Мастерская','Между складами')
 }
 if(n==='onboarding.js'){
  s=s.split('function bootStock()')[0]
    .replace(/seed\(\)\s*\.items\.slice/,'lessonExamples().slice')
    .replace('digits: pref.qtyDigits ?? (db.log.length ? 3 : 0)','digits: 0')
  s=replace(s,"'<label>Знаков после запятой в количестве", "\n      )", "'<p>В CRM количество указывается целыми единицами.</p></div>'")
    .replace("if (t.id === 'lessonDigits') lesson.digits = Number(t.value)","")
 }
 if(n==='intro.js'||n==='onboarding.js')assert(!/\bseed\(|lessonDigits/.test(s),n)
 if(n==='intro.js')s=captureSwipe(s,'node',"  $('.introCopy h1')")
 if(n==='onboarding.js')s=captureSwipe(s,'el',"  const heading = $('.lesson h1')")
 if(n==='pictures.js')s=s.replace('securityRows() +', "'' +")
 // В stock_parts одно поле SKU. Выгрузка, поиск и печать читают его и после перезагрузки.
 if(n==='workshop.js')s=s.replace("['movement:' + id, 'Движения товара', 'History'],",
   "['movement:' + id, 'Движения товара', 'History'], ...(dir()?[[ 'shelve:'+id,'Удалить','Trash2']]:[]),")
 if(n==='warehouse-ui.js'){
  s+='\n'+fs.readFileSync(path.join(__dirname,'desk-grid.inc'),'utf8').replace(/\r\n/g,'\n')
  s=replace(s,"    case 'shelve':","    case 'archived':",`
    case 'shelve':
    case 'restoreitem':
      if (!dir() || !p) return deny()
      shut()
      return window.hbPort.postMessage({type:a==='shelve'?'archive':'archiveHistory',index:n})
`)
  s=s.replaceAll("'shelve' + k, 'В архив'","'shelve' + k, 'Удалить'")
    .replace("'Вернуть в каталог', 'RotateCcw'", "'История товара', 'History'")
 }
 if(n==='goods-search.js')s=s.replaceAll('codeList(p)','[p.sku || p.code].filter(Boolean)')
 if(n==='printing.js'){
  s=s.replace('barcode: p.code,','code: p.sku || p.code, barcode: p.sku || p.code,')
    .replace('qr: p.code,','qr: p.sku || p.code,')
  assert(s.includes('code: p.sku || p.code, barcode:'))
 }
 if(n==='terminal.js')s=s.replace('p.name, p.sku, p.code, stock(p)','p.name, p.sku, p.sku || p.code, stock(p)')
 if(n==='app.js'){
  s=s.replace("['Гайка М6', 'MT006', '4600000000000', 'Ходовая']", "['Гайка М6', 'MT006', '', 'Ходовая']")
    .replace("sku:'MT006',code:'4600000000000'","sku:'MT006',code:'MT006'")
    .replace('p.sku,\n      p.code,\n      folderPath','p.sku,\n      p.sku || p.code,\n      folderPath')
 }
 if(n==='exchange.js'){
  // Артикул и штрихкод в этой CRM обозначают один и тот же уникальный ключ.
  // Не показывать успешный импорт, если запись заведомо отвергнет сервер.
  s=replace(s,'    const { name, code =', '    if (!name || name.length',`
    const { name, wh = '', cat = '', unit = '', expiry = '' } = data
    const sku = data.sku || data.code || ''
    if (!crmKey(sku)) {
      error('Укажите артикул или штрихкод')
      continue
    }
    if (data.code && data.sku && crmKey(data.code) !== crmKey(data.sku)) {
      error('У товара разные артикул и штрихкод. Выберите один столбец кода.')
      continue
    }
    if (sku.length > 64 || (data.note || '').length > 2000) {
      error('Код до 64 символов, описание до 2000')
      continue
    }
    const invalid = ['sku','code'].some(k=>{
      const v = row[map.indexOf(k)]
      return typeof v === 'number' && !Number.isSafeInteger(v)
    })
    if (invalid) {
      error('Задайте код текстом, чтобы сохранить все цифры')
      continue
    }
`)
  s=replace(s,"    if (code && !/","    if (keys.some((k) => folderCodes.has(k)))",
    "    const keys = [crmKey(sku)]\n")
    .replace('  const existing = new Map()',String.raw`  const crmKey = s => String(s || '').normalize('NFKC').toLowerCase().replace(/\s/g,'')
  const existing = new Map()`)
    .replace("k==='cat' ? folderPath(p.cat)", "k==='code' || k==='sku' ? (p.sku || p.code || '') : k==='cat' ? folderPath(p.cat)")
    .replace('...codeList(p)].map(norm)','...codeList(p)].map(crmKey)')
    .replace('.map((f) => norm(f.code))','.map((f) => crmKey(f.code))')
    .replace('name.length > 200','name.length > 120')
    .replace("        code,\n        cat:", "        code: '',\n        cat:")
    .replace("return toast('Добавлено ' + plan.newItems.length", "return toast('Проверяем в CRM · ' + plan.newItems.length")
  s=replace(s,"        (sku && p.sku && norm(sku)", "        (unit && unit !== p.unit)",'')
  s=replace(s,"    if (!keys.length) found.push", "    if (found.length > 1", '')
  assert(s.includes('const crmKey')&&s.includes("code: '',\n        cat:"))
 }
 if(n==='pictures.js'){
  s=s.replace("'Закрытый период',","'Закрытый период документов',")
    .replace("'Запретить изменения',","'Закрыть документы по дату',")
    .replace("'Включая выбранный день',","'Включая выбранный день. Только внутри «Все разделы склада». Быстрые выдачи, возвраты и другие операции вне редактора остаются доступны.',")
    .replace("'Запретить изменения по дату',","'Последний закрытый день документов',")
    .replace("'Запрет изменений по '","'Закрытие документов по '")
 }
 if(n==='quantity.js')s=s.replace('if (result >= 0 || change >= 0) return true','return result >= 0')
 if(n==='workshop.js')s=s.replace("entry('sku', 'Артикул', p.sku) +","").replace("entry('code', 'Штрих-код', p.code)","entry('code', 'Артикул или штрихкод', p.sku||p.code, 'required maxlength=64')").replace("inp('alt', 'Дополнительные коды', p.alt, 'Через запятую') +","")
 if(n==='warehouse-ui.js')s=s.replace("  sku: 'Артикул',","").replace("  alt: 'Дополнительные коды',","").replace("  code: 'Штрихкод',","")
 if(n==='reader.js')s=s.replace('if (window.WarehousePreview) return camera()', 'return camera()')
 if(n==='quantity.js')s=s.replace('function quantitySheet() {', 'function quantitySheet() {return sheet("Количество",note("CRM принимает только целые количества. Отрицательный остаток запрещён."));')
 if(n==='warehouse-ui.js')s=s.replace("'scan',\n  'support',","'scan',\n  'new:count',")
 if(n==='nested.js')s=s.replace('Для макета выберите','Выберите')
 if(n.endsWith('.js'))s=s.replaceAll("localStorage.setItem('hb-stock-model-v1',","window.hbSave(")
 write(n,s)
}
let build=read('build.cjs').split("fs.writeFileSync(path.join(out, 'Терминал.html')")[0]
build=build.replace("+ '\\nbootStock()'", "+ '\\nwindow.hbAccept=scanned;window.hbBack=()=>route===\"home\"&&!document.querySelector(\"dialog[open]\")?window.hbPort.postMessage({type:\"leave\"}):back();render(); startDevice();if(window.hbInput.open)doAction(window.hbInput.open)'")
assert(!build.includes('bootStock'))
write('build.cjs',build+"\nfs.writeFileSync(path.join(__dirname,'desk.src'),src)")
require('node:child_process').execFileSync(process.execPath,[path.join(work,'build.cjs'),lab])
const raw=fs.readFileSync(path.join(work,'desk.src'),'utf8').replace(/\r\n/g,'\n')
const code=raw.slice(raw.indexOf('<script>')+8,raw.lastIndexOf('</script>'))
const wrapper=fs.readFileSync(path.join(__dirname,'desk-frame.inc'),'utf8').replace(/\r\n/g,'\n').replace('/*STOCK*/',()=>code)
const hash=crypto.createHash('sha256').update(wrapper).digest('base64')
const csp="default-src 'none'; script-src 'sha256-"+hash+"'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src blob:; base-uri 'none'; form-action 'none'"
const html=raw.split('<script>')[0].replace('<meta charset="utf-8">','<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+csp+'">')+'<script>'+wrapper+'</script></body></html>'
assert(html.includes('http-equiv="Content-Security-Policy"'))
fs.writeFileSync('apps/web/public/stock-terminal/desk.html',html)
console.log('Готово',html.length)
