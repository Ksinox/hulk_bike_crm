// Сборка из выборки prototypes/warehouse (90c21102) и готовых зависимостей warehouse-lab.
// node android-stock/build-desk.cjs <каталог исходников прототипа> <warehouse-lab>
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert')
const [src,lab]=process.argv.slice(2).map(p=>path.resolve(p))
const work=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'hb-desk-'))
const read=n=>fs.readFileSync(path.join(src,n),'utf8').replace(/\r\n/g,'\n')
const write=(n,s)=>fs.writeFileSync(path.join(work,n),s)
const replace=(s,a,b,val)=>{const i=s.indexOf(a),j=s.indexOf(b,i+1);assert(i>=0&&j>i,a);return s.slice(0,i)+val+s.slice(j)}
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
 if(n==='onboarding.js')s=s.split('function bootStock()')[0]
 if(n==='pictures.js')s=s.replace('securityRows() +', "'' +")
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
