// Экраны терминала из prototypes/warehouse, 90c21102. Без локальной базы и учебных ролей.
const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)]
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x],
  )
const I = (n, s = 19) =>
  `<svg aria-hidden="true" class="ico" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${IC[n] || IC.Package}</svg>`
const btn = (a, t = '', ic = '', cl = 'btn', label = '') =>
  `<button type="button" class="${cl}" data-a="${esc(a)}"${label ? ' aria-label="' + esc(label) + '" title="' + esc(label) + '"' : ''}>${ic ? I(ic, cl.includes('quick') ? 24 : 19) : ''}${t}</button>`
const icon = (a, ic, t) => btn(a, '', ic, 'icbtn', t)
const primary = (a, t, ic) => btn(a, t, ic, 'btn primary full')
const tile = (ic, color = '') => `<span class="tile ${color}">${I(ic, 22)}</span>`
const row = (a, t, s = '', ic = '', right = '', c = '') =>
  `<${a ? 'button type="button" data-a="' + esc(a) + '"' : 'div'} class="line">${ic.startsWith('<') ? ic : ic ? tile(ic, c) : ''}<div class="grow"><b>${t}</b>${s ? `<small>${s}</small>` : ''}</div>${right ? `<div class="end">${right}</div>` : ''}${a ? I('ChevronRight', 16) : ''}</${a ? 'button' : 'div'}>`
const note = (s, c = '') =>
  `<div class="note ${c}">${I(c === 'good' ? 'CircleCheck' : 'CircleAlert', 18)}<div>${s}</div></div>`
const chip = (s, c = '') => `<span class="chip ${c}">${s}</span>`
const card = (s) => `<div class="card">${s}</div>`
const box = (s) => `<div class="card pad stack">${s}</div>`
const headline = (s, r = '') => `<div class="between"><h3>${s}</h3>${r}</div>`
const title = (t, sub = '', right = '') =>
  `<div class="title"><div><h1>${t}</h1>${sub ? `<small>${sub}</small>` : ''}</div>${right}</div>`
const num = (n) => (+n).toLocaleString('ru-RU', { maximumFractionDigits: 10 })
const bill = (arr) =>
  `<div class="bill">${arr
    .filter(Boolean)
    .map(([k, v, c]) => `<div class="between ${c || ''}"><span>${k}</span><b>${v}</b></div>`)
    .join('')}</div>`
const empty = (t, s = '', extra = '', ic = 'PackageOpen') =>
  `<div class="blank">${tile(ic)}<h3>${t}</h3>${s ? `<p>${s}</p>` : ''}${extra}</div>`
const localDateCaption = value => String(value||'').split('-').reverse().join('.') || 'Выберите дату'
const inp = (k, l, v = '', ph = '', t = 'text', extra = '') => {
  const field = `<input name="${k}" type="${t}" value="${esc(v)}" placeholder="${esc(ph)}" ${t === 'number' ? 'inputmode="decimal" step="any" min="0"' : ''} ${extra}>`
  if (t !== 'date' || k !== 'date') return `<label>${l}${field}</label>`
  return `<label>${l}<span class="stockDate">${field}<span aria-hidden="true">${esc(localDateCaption(v))}</span></span></label>`
}
function launchSymbol(k, fallback) {
  const boxShape =
    '<path d="M1 22 9 14 27 10 45 14 53 22 35 26 27 18 19 26ZM9 26 19.5 29 26 22V44L9 40ZM28 22 34.5 29 45 26V40L28 44Z"/>'
  const person =
    '<path d="M27 27c6 0 10-7 10-15Q37 1 27 1T17 12c0 8 4 15 10 15M2 49c2-10 9-14 21-16L24 25H30L31 29Q20 34 24 49Z"/>'
  const art = {
    catalog: boxShape,
    docs: '<g stroke="currentColor" fill="none" stroke-width="3"><path d="M12 5H45V49H12Z M20 13H36V20H20Z"/><path d="M16 12H10a4 4 0 0 0 0 8M16 24H10a4 4 0 0 0 0 8M16 36H10a4 4 0 0 0 0 8"/></g>',
    reports:
      '<path d="M6 39H12V49H6ZM17 32H23V49H17ZM28 20H34V49H28ZM39 30H45V49H39Z"/><g stroke="currentColor" stroke-width="2" fill="none"><path d="M4 28 9 31 20 21 31 12 42 21 51 24"/><circle cx="9" cy="31" r="2"/><circle cx="20" cy="21" r="2"/><circle cx="31" cy="12" r="2"/><circle cx="42" cy="21" r="2"/></g>',
    expenses:
      '<path d="M14 7H8V52H46V7H40V11H42V48H12V11H14ZM17 12V6H23A4 4 0 1 1 31 6H37V12Z" fill-rule="evenodd"/><circle cx="27" cy="6" r="1.5" fill="var(--blue)"/><path d="M32 23C30 18 21 19 21 25C21 31 33 27 33 34C33 40 23 41 21 36M27 16V21M27 39V44" fill="none" stroke="currentColor" stroke-width="4"/>',
    scan: '<path d="M0 2H5V50H0ZM9 2H12V37H9ZM9 41H15V48H9ZM16 2H22V24H16ZM25 2H29V22H25ZM33 2H38V25H33ZM41 2H45V37H41ZM49 2H54V50H49Z"/><g fill="none" stroke="currentColor" stroke-width="4"><circle cx="25" cy="36" r="9"/><path d="M32 43L43 53" stroke-width="6"/></g>',
    support:
      '<path fill-rule="evenodd" d="M4 9Q4 5 9 5H45Q50 5 50 10V36Q50 41 45 41H14L4 51ZM9 10V40L13 36H45V10ZM16 21H20V25H16ZM25 21H29V25H25ZM34 21H38V25H34Z"/>',
    suppliers:
      person +
      '<path d="M29 36H52V54H29ZM27 30H54V34H27Z"/><path d="M35 41H46" stroke="var(--blue)" stroke-width="3"/>',
    buyers:
      person +
      '<circle cx="40" cy="40" r="14"/><path d="M44 36C42 32 36 33 36 37S44 38 44 43C44 47 38 48 36 44M40 30V34M40 46V50" stroke="var(--blue)" stroke-width="3" fill="none"/>',
  }
  if (k === 'new:inc' || k === 'new:sale')
    art[k] =
      '<g transform="translate(2 0) scale(.9)">' +
      boxShape +
      '</g><circle cx="37" cy="40" r="11.5" stroke="var(--blue)" stroke-width="3"/><path d="M32 40H42' +
      (k === 'new:inc' ? 'M37 35V45' : '') +
      '" stroke="var(--blue)" stroke-linecap="round" stroke-width="3.5"/>'
  return art[k]
    ? '<svg aria-hidden="true" class="ico" viewBox="0 0 54 54" fill="currentColor">' + art[k] + '</svg>'
    : I(fallback, 32)
}
function boardHtml(data, wide, editing = false) {
  const choices = shortcuts()
  const items = active()
  const units = new Set(items.filter((p) => stock(p) !== 0).map((p) => p.unit))
  const notes = {
    catalog: units.size > 1 ? items.length + ' поз.' : qtyText(roundQty(items.reduce((a,p)=>a+stock(p),0)),[...units][0]),
    docs:
      myDocs().length +
      (db.drafts || []).filter((d) => inStore(d.wh) && permit(d.k)).length,
    basket: db.cart.length || '',
    history: myDocs().length,
  }
  const cells = data.map((k, i) => {
    const entry = choices.get(k)
    if (!entry && !editing) return ''
    const label = entry?.t || 'Назначить',
      amount = editing ? '' : (notes[k] ?? '')
    return btn(
      editing ? 'slot:' + i : k,
      launchSymbol(k, entry?.i || 'Plus') +
        '<span>' +
        label +
        '</span>' +
        (amount !== '' ? '<small>' + amount + '</small>' : '') +
        (editing ? I('Pencil', 15) : ''),
      '',
      'launch' + (!entry ? ' vacant' : ''),
      editing ? 'Плитка ' + (i + 1) + ' · ' + label : label + (amount !== '' ? ' · ' + amount : ''),
    )
  })
  const grid = (kind, parts) =>
    parts.some(Boolean) ? '<div class="' + kind + '">' + parts.join('') + '</div>' : ''
  return (
    '<div class="launchBoard' +
    (editing ? ' editing' : '') +
    '">' +
    grid('major', cells.slice(0, wide)) +
    grid('minor', cells.slice(wide)) +
    '</div>'
  )
}
function terminal(title, tools, body, fabs = '', summary = '', tabs = '', exit = '') {
  const controls = exit ? icon(exit, 'ArrowLeft', 'Назад') : icon('drawer', 'Menu', 'Меню')
  const label = '<strong>' + esc(title) + '</strong>'
  const location = exit && route!=='partyDocs'
    ? '<div class="launchPlace">' +
      label +
      (route === 'edit' || route === 'partyPick' ? '<span><span>' + esc(warehouse()) + '</span></span>' : '') +
      '</div>'
    : '<button class="launchPlace" data-a="locations">' +
      label +
      '<span><span>' +
      esc(warehouse()) +
      '</span>' +
      I('ChevronDown', 12) +
      '</span></button>'
  const bar = '<div class="launchHead">' + controls + location + tools + '</div>'
  $('main').innerHTML =
    '<div class="page terminal" data-route="' +
    route +
    '">' +
    bar +
    tabs +

    '<div class="body">' +
    body +
    '<div role="alert" class="error"></div></div>' +
    (summary || fabs
      ? '<div class="footline">' + summary + '<div class="floatActions">' + fabs + '</div></div>'
      : '') +
    '</div>'
}
const fab = (a, ic, t, c = '') => btn(a, '', ic, 'roundAdd ' + c, t)
// В карточке + и − создают документы. В строке документа меняют только его количество.
function countButtons(name, label, value, min, max, calc = false) {
  return (
    '<div class="countRow"><label>' +
    label +
    '<input type="number" step="any" inputmode="numeric" required name="' +
    name +
    '" value="' +
    value +
    '" data-min="' +
    min +
    '" min="' +
    min +
    '" max="' +
    max +
    '"></label>' +
    icon('upCount:' + name, 'Plus', 'Увеличить количество') +
    icon('downCount:' + name, 'Minus', 'Уменьшить количество') +
    (calc ? icon('moneyCalc', 'Calculator', 'Калькулятор количества') : '') +
    '</div>'
  )
}
function movementButtons(p) {
  const fresh = route === 'edit' && id < 0
  return (
    '<div class="countRow stockRow"><div class="grow"><small>Количество</small><strong>' +
    (fresh ? '0' : itemQty(p)) +
    '</strong></div>' +
    (permit('inc') ? icon('quick:inc', 'Plus', 'Принять товар') : '') +
    (permit('sale') ? icon('quick:sale', 'Minus', 'Выдать товар') : '') +
    '</div>'
  )
}
function goodsEntry(p) {
  const meta = [
    setting('sku') && esc(productCodes(p)),
    setting('code') && p.code && '<span class="codeNum">' + I('Barcode', 15) + esc(p.code) + '</span>',
    setting('tags') && pref.show_tags !== false && p.tags && tagsHTML(p.tags),
    setting('fit', false) && esc(p.note || ''),
  ].filter(Boolean)
  const right = selecting
    ? I(checked.has(p.id) ? 'CircleCheck' : 'CirclePlus', 23)
    : (stock(p)<0 || stock(p)<p.min ? '<strong class="qtyTone" style="--label:'+safeColor(pref.minColor||'#ba3444')+'">' : '<strong>') +
      itemQty(p) +
      '</strong>' +
      (pref.showMin
        ? '<small class="' + (p.min > stock(p) ? 'warn' : '') + '">Мин. ' + num(p.min) + '</small>'
        : '')
  return row(
    (copyMode ? 'duplicateItem' : selecting ? 'mark' : 'part') + ':' + p.id,
    esc(p.name),
    meta.join('<br>'),
    setting('img') ? art(p) : '',
    right,
  )
}
const entry = (k,t,v,attrs) => inp(k,t,v,'','text',attrs)

function productCodes(p){
 return [p.sku&&'Арт. '+p.sku,p.barcode&&'Штрихкод '+p.barcode].filter(Boolean).join(' · ')
}
