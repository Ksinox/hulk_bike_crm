const fs=require('node:fs'),path=require('node:path')
const out=path.resolve(process.argv[2])
const {report,errors}=JSON.parse(fs.readFileSync(path.join(out,'audit','controls.json'),'utf8'))
const states={changed:'Отклик замечен',review:'Проверить вручную',repeat:'Повтор действия',field:'Поле',separate:'Отдельный сценарий',disabled:'Недоступно',dynamic:'Меняется'}
const esc=t=>String(t||'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const rows=report.flatMap(e=>e.controls)
const count=key=>rows.filter(r=>r.state===key).length
const page=`<!DOCTYPE html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Склад · Проверка экранов</title>
<style>*{box-sizing:border-box}body{max-width:890px;margin:auto;padding:20px 14px 90px;background:#f2f5fb;color:#142139;font:16px/1.48 system-ui,sans-serif}a{color:#164bc8;text-decoration:none}a:hover{text-decoration:underline}h1{font-size:clamp(23px,5vw,33px);letter-spacing:-.03em;margin:28px 0 8px}nav{display:flex;gap:18px;flex-wrap:wrap}form{position:sticky;top:0;background:#f2f5fb;display:flex;gap:10px;padding:12px 0;flex-wrap:wrap}input,select{flex:1 1 235px;min-width:0;background:white;min-height:46px;border:1px solid #becce3;color:inherit;border-radius:12px;padding:10px;font:inherit}select{flex-grow:.5}section{margin:14px 0;background:white;padding:0 16px 8px;border-radius:17px}h2{font-size:17px;margin:0;padding:16px 0}section div{display:flex;justify-content:space-between;align-items:center;gap:14px;border-top:1px solid #e8edf5;padding:11px 0;overflow-wrap:anywhere}small{color:#506178;flex-shrink:0;max-width:42%;text-align:right}p{color:#41526e;margin:7px 0}div[data-state=review] small{color:#9e4b07}div[data-state=changed] small{color:#02734e}[hidden]{display:none}:focus-visible{outline:2px solid #245ef1;outline-offset:3px}</style>
<nav><a href="Сверка.html">Эмуляторы ↗</a><a href="Сравнение.html">Открыть сравнение ↗</a></nav>
<h1>Проверка элементов склада</h1>
<p>В ${report.length} примерах найдено ${rows.length} элементов с повторами. Проверено нажатием ${count('changed')+count('review')} кнопок. Ошибок JavaScript при обходе — ${errors.length}.</p>
<p>Каждое нажатие проверялось на свежем примере макета. Отклик означает изменение экрана, фокуса или значения. Совпадение с оригиналом и правильность расчётов требуют отдельной проверки. Выберите название экрана, чтобы сравнить вручную.</p>
<form onsubmit="return false"><input type="search" aria-label="Поиск по экранам и действиям" placeholder="Найти экран или действие"><select aria-label="Результат проверки"><option value="">Все элементы</option>${Object.entries(states).map(([v,t])=>'<option value="'+v+'">'+t+' · '+count(v)+'</option>').join('')}</select></form>
<output aria-live="polite"></output>
${report.map(s=>'<section><h2><a href="Сравнение.html'+esc(s.key)+'">'+esc(s.name)+' ↗</a></h2>'+s.controls.map(c=>'<div data-state="'+c.state+'"><span>'+esc(c.caption||c.action||'Без подписи')+'</span><small>'+states[c.state]+'</small></div>').join('')+'</section>').join('')}
<script>
function apply(){const query=document.querySelector('input').value.toLowerCase().trim(),state=document.querySelector('select').value;let n=0
for(const section of document.querySelectorAll('section')){let show=false;const header=section.querySelector('h2').textContent.toLowerCase();for(const line of section.querySelectorAll('div')){line.hidden=!!((state&&line.dataset.state!==state)||!(header+' '+line.firstChild.textContent.toLowerCase()).includes(query));if(!line.hidden){show=true;n++}}section.hidden=!show}document.querySelector('output').textContent='Найдено элементов · '+n}
document.querySelector('form').oninput=apply;apply()
</script></html>`
fs.writeFileSync(path.join(out,'Проверка.html'),page)
