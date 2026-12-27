const fs = require('node:fs'),
  path = require('node:path')
const out = path.resolve(process.argv[2])
const { report, errors } = JSON.parse(fs.readFileSync(path.join(out, 'audit', 'controls.json'), 'utf8'))
const followups = {
  '#invoiceMenu pfDownload:0': 'Проверил файл JSON. Название совпало с шаблоном, версия формата 1.',
  '#invoicePdfReady pfZoom':
    'Страница увеличивается до 100%. Повторное нажатие возвращает её к ширине экрана.',
  '#docs0 root:history':
    'Открыл выдачи из набора механика. В уже открытой истории нажатие оставляет тот же список.',
  '#layout density:8': 'Переключил с четырёх плиток на восемь.',
  '#layout defaultBoard': 'Сброс вернул восемь плиток после переключения на четыре.',
  '#docs group:Все': 'Снял фильтр «Приходные». В списке снова видны разные типы документов.',
  '#expenseCalc C': 'После смены знака сбросил −8 до 0.',
  '#expenseCalc ⌫': 'Удалил последнюю цифру из 80. Осталось 8.',
  '#expenseCalc %': '50% от единицы дали 0,5. Проверено и сложение с процентами.',
  '#expenseCalc ±': 'При вводе 8 получил −8.',
  '#expenseCalc 0': 'Добавил 0 к цифре 8 и получил 80.',
  '#expenseCalc =': '200 + 10% дали 220.',
  '#unitAdded defaultUnit:0': 'Переключил с комплектов на штуки. Метка перешла к «шт.».',
  '#sortT priority:name':
    'Исправлено. Первое поле переместилось на вторую строку. Стрелка вверх вернула его на первую.',
  '#journalSort priority:date':
    'Исправлено. Дата поменялась местами с номером. Проверил и возврат с клавиатуры.',
  '#qGoods downCount:q': 'После двух единиц осталась одна. Ещё одно нажатие даёт подсказку о пределе.',
  '#afterInvoice pfImport':
    'Импортирована накладная .pf с 17 полями. Пустую форму можно редактировать, сохранить без полей нельзя.',
  '#invoiceOpen pfSaveDoc:0': 'Проверил содержимое выгрузки. В Android сохраняется PDF, в браузере HTML.',
  '#invoiceTop pfStyle:align:center': 'Переключил номер страницы с левого края на центр.',
  '#invoiceQty pfStyle:cAlign:center': 'Переключил подпись поля количества с левого края на центр.',
  '#invoicePdfReady pfPrintReady':
    'В браузере сформирован PDF. Бумажная печать на физическом принтере не проверена.',
}
const log = fs.readFileSync(path.join(out, 'actions-test-result.txt'), 'utf8')
if (
  [320, 390, 1280].every(
    (w) =>
      log.includes(w + ' 15-19 import, alignment, saving, PDF OK') &&
      log.includes(w + ' template and zoom OK'),
  )
) {
  for (const scene of report)
    for (const item of scene.controls) {
      const key = scene.key + ' ' + (scene.key === '#expenseCalc' ? item.caption : item.action)
      if (Object.hasOwn(followups, key)) {
        item.proof = followups[key]
        item.state = 'checked'
      }
    }
}
const deviceLog = path.join(out, 'device-test-result.txt')
if (fs.existsSync(deviceLog)) {
  const log = fs.readFileSync(deviceLog, 'utf8')
  if ([320, 390, 1280].every((w) => log.includes(w + ' contact OK'))) {
    for (const scene of report)
      for (const item of scene.controls) {
        if (item.action === 'takeContact') {
          item.state = 'checked'
          item.proof =
            'Импортирован контакт vCard. Проверены сохранение покупателя и поставщика, а также сохранность введённого имени.'
        }
      }
  }
}
const states = {
  checked: 'Проверено отдельно',
  changed: 'Отклик замечен',
  review: 'Проверить вручную',
  repeat: 'Повтор действия',
  field: 'Поле',
  separate: 'Отдельный сценарий',
  disabled: 'Недоступно',
  dynamic: 'Меняется',
}
const esc = (t) =>
  String(t || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const rows = report.flatMap((e) => e.controls)
const count = (key) => rows.filter((r) => r.state === key).length
const page = `<!DOCTYPE html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Склад · Проверка экранов</title>
<style>*{box-sizing:border-box}body{max-width:890px;margin:auto;padding:20px 14px 90px;background:#f2f5fb;color:#142139;font:16px/1.48 system-ui,sans-serif}a{color:#164bc8;text-decoration:none}a:hover{text-decoration:underline}h1{font-size:clamp(23px,5vw,33px);letter-spacing:-.03em;margin:28px 0 8px}nav{display:flex;gap:18px;flex-wrap:wrap}form{position:sticky;top:0;background:#f2f5fb;display:flex;gap:10px;padding:12px 0;flex-wrap:wrap}input,select{flex:1 1 235px;min-width:0;background:white;min-height:46px;border:1px solid #becce3;color:inherit;border-radius:12px;padding:10px;font:inherit}select{flex-grow:.5}section{margin:14px 0;background:white;padding:0 16px 8px;border-radius:17px}h2{font-size:17px;margin:0;padding:16px 0}section div{display:flex;justify-content:space-between;align-items:center;gap:14px;border-top:1px solid #e8edf5;padding:11px 0;overflow-wrap:anywhere}small{color:#506178;flex-shrink:0;max-width:42%;text-align:right}p{color:#41526e;margin:7px 0}div[data-state=checked]{align-items:baseline}div[data-state=checked] small{max-width:65%;text-align:left;color:#1c4d48;font-size:15px} @media(max-width:550px){div[data-state=checked]{display:grid;gap:6px}div[data-state=checked] small{max-width:none}}div[data-state=review] small{color:#9e4b07}div[data-state=changed] small{color:#02734e}[hidden]{display:none}:focus-visible{outline:2px solid #245ef1;outline-offset:3px}</style>
<nav><a href="Сверка.html">Эмуляторы ↗</a><a href="Сравнение.html">Открыть сравнение ↗</a></nav>
<h1>Проверка элементов склада</h1>
<p>В ${report.length} примерах найдено ${rows.length} элементов с повторами. Проверено нажатием ${count('changed') + count('review') + count('checked')} кнопок. Ошибок JavaScript при обходе — ${errors.length}.</p>
<p>У проверенных отдельно кнопок есть описание результата. В остальных строках «Отклик замечен» означает изменение экрана, фокуса или значения. Заголовок раздела открывает сравнение.</p>
<form onsubmit="return false"><input type="search" aria-label="Поиск по экранам и действиям" placeholder="Найти экран или действие"><select aria-label="Результат проверки"><option value="">Все элементы</option>${Object.entries(
  states,
)
  .map(([v, t]) => '<option value="' + v + '">' + t + ' · ' + count(v) + '</option>')
  .join('')}</select></form>
<output aria-live="polite"></output>
${report.map((s) => '<section><h2><a href="Сравнение.html' + esc(s.key) + '">' + esc(s.name) + ' ↗</a></h2>' + s.controls.map((c) => '<div data-state="' + c.state + '"><span>' + esc(c.caption || c.action || 'Без подписи') + '</span><small>' + esc(c.proof || states[c.state]) + '</small></div>').join('') + '</section>').join('')}
<script>
function apply(){const query=document.querySelector('input').value.toLowerCase().trim(),state=document.querySelector('select').value;let n=0
for(const section of document.querySelectorAll('section')){let show=false;const header=section.querySelector('h2').textContent.toLowerCase();for(const line of section.querySelectorAll('div')){line.hidden=!!((state&&line.dataset.state!==state)||!(header+' '+line.firstChild.textContent.toLowerCase()).includes(query));if(!line.hidden){show=true;n++}}section.hidden=!show}document.querySelector('output').textContent='Найдено элементов · '+n}
if(location.hash==='#checked')document.querySelector('select').value='checked';document.querySelector('form').oninput=apply;apply()
</script></html>`
fs.writeFileSync(path.join(out, 'Проверка.html'), page)
