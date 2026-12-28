// Снимки исходного мастера лежат в локальной папке проверки, в APK они не нужны.
const path = require('node:path'),
  fs = require('node:fs')
const out = path.resolve(process.argv[2])
const src = fs.readFileSync(path.join(out, 'Терминал.html'), 'base64')
const originals = Object.fromEntries(
  ['1', '2', '3', 'card', 'medium', 'large', '4', '5', '9', '11', '12', '14', '15'].map((k) => [
    k,
    'data:image/png;base64,' +
      fs.readFileSync(path.join(out, 'audit', 'learn-origRU' + k + '.png'), 'base64'),
  ]),
)
for (const key of [
  'afterPicSave',
  'tipsNext',
  'tipsDocs',
  'tipsOrder',
  'tipsOrderDraft',
  'tipsOrderDraftNext',
  'tipsPickAdd',
  'tipsOrderQ2',
]) {
  originals[key] =
    'data:image/png;base64,' + fs.readFileSync(path.join(out, 'audit', 'learn-orig' + key + '.png'), 'base64')
}
const html = `<!DOCTYPE html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Обучение · Халк Байк</title><style>
*{box-sizing:border-box}body{margin:0;color:#14203a;background:#eef3fb;font:15px system-ui}
header{margin:auto;display:flex;align-items:center;justify-content:space-between;padding:8px 14px;max-width:900px}
button{color:#1542b3;background:white;border:1px solid #dce5f6;cursor:pointer;font:inherit;font-weight:600;min-height:44px;border-radius:13px;padding:0 12px}
main{display:flex;justify-content:center;gap:20px;padding:0 12px 10px}
section{width:min(416px,47vw,calc((100dvh - 120px)*.486))}h2{font-size:15px;margin:6px 0 10px}
img,iframe{border-radius:16px;width:100%;aspect-ratio:540/1105;display:block;border:0;background:white;box-shadow:0 2px 12px #16367513}
img{object-fit:contain;background:#fff}#alternate{display:none}header strong{flex:1}
@media(max-width:740px){body{background:white}header{gap:6px;padding:6px 10px}header strong{font-size:14px}button{font-size:14px}#alternate{display:block}main{padding:0}section{width:100%}iframe,img{height:calc(100dvh - 56px);border-radius:0;box-shadow:none}h2,section:first-child,body.original section:last-child{display:none}body.original section:first-child{display:block}}
</style><header><strong>Обучение</strong><button id="alternate">Оригинал</button><button id="repeat">Сначала</button></header>
<main><section><h2>StoDo Simple · снимок Android</h2><img id="ref" alt="Мастер настройки StoDo"></section>
<section><h2>Халк Байк · интерактивный макет</h2><iframe title="Пройти обучение" id="live" allow="camera"></iframe></section></main>
<script>
const frames=${JSON.stringify(originals)}, ref=document.getElementById('ref'), live=document.getElementById('live')
const alternate=document.getElementById('alternate')
function swap(on){document.body.classList.toggle('original',on);alternate.textContent=on?'К макету':'Оригинал'}
alternate.onclick=()=>swap(!document.body.classList.contains('original'))
let watcher
function sync(){
 const d=live.contentDocument, panel=d.querySelector('.lessonStep')
 let key
 if(panel){
   key=String(Number(panel.className.match(/step(\\d+)/)[1])+1)
   if(key==='3' && d.querySelector('#lessonSize'))key=['card','medium','large'][Number(d.querySelector('#lessonSize').value)-1]
 }else if(d.querySelector('.lessonCoach')){
   key=({catalog:'9',folderAdd:'15',terminalMenu:'afterPicSave',edit:'11',operations:'tipsDocs',properties:'tipsOrderDraft',filters:'tipsPickAdd'})[d.querySelector('.lessonCoach').dataset.guide]
 }else if(d.querySelector('.itemEdit')) key='14'
 else if(d.querySelector('[data-route=catalog]'))key='12'
 else if(d.querySelector('.launchHome'))key='tipsNext'
 else key=({docs:'tipsOrder',editor:'tipsOrderDraftNext',choose:'tipsOrderQ2'})[d.querySelector('[data-route]')?.dataset.route]
 ref.style.visibility=key?'visible':'hidden'
 document.querySelector('section h2').textContent=key?'StoDo Simple · снимок Android':'Нет подтверждённого снимка StoDo'
 if(key && ref.dataset.slide!==key){ref.dataset.slide=key;ref.src=frames[key]}
}
live.onload=()=>{
 watcher?.disconnect()
 live.contentWindow.demo('lesson',2)
 sync()
 watcher=new MutationObserver(sync)
 watcher.observe(live.contentDocument.body,{childList:true,subtree:true})
}
document.getElementById('repeat').onclick=()=>{swap(false);live.contentWindow.demo('lesson',2)}
live.srcdoc=new TextDecoder().decode(Uint8Array.from(atob('${src}'),c=>c.charCodeAt(0)))
</script></html>`
fs.writeFileSync(path.join(out, 'Обучение.html'), html)
