const JsBarcode = require('jsbarcode')
const readExcel = require('read-excel-file')
const writeExcel = require('write-excel-file')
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
const money = (n) => formatValue(n, 'screen')
const num = (n) => (+n).toLocaleString('ru-RU', { maximumFractionDigits: 10 })
const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100
const day = (delta = 0) => {
  let d = new Date()
  d.setDate(d.getDate() + delta)
  return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
const date = (t) =>
  new Date(t + 'T12:00')
    .toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' })
    .replace(' г.', '')
const time = () => new Date().toTimeString().slice(0, 5)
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
function updateDateCaption(e) {
  if (e.target.matches('.stockDate input')) e.target.nextElementSibling.textContent = localDateCaption(e.target.value)
}
document.addEventListener('input',updateDateCaption)
document.addEventListener('change',updateDateCaption)
const sel = (k, l, arr, v) =>
  `<label>${l}<select name="${k}">${arr
    .map((x) => {
      let [id, txt] = Array.isArray(x) ? x : [x, x]
      return `<option value="${esc(id)}" ${String(id) === String(v) ? 'selected' : ''}>${esc(txt)}</option>`
    })
    .join('')}</select></label>`
const filter = (arr, k, v) =>
  `<div class="filter">${arr.map(([id, n]) => btn(k + ':' + id, esc(n), '', String(v) === String(id) ? 'on' : '')).join('')}</div>`
const bar = (v, c = '') =>
  `<div class="stat ${c}"><div style="width:${Math.max(0, Math.min(v, 100))}%"></div></div>`
const art = (p) => {
  if (p?.photo)
    return `<span class="art"><img src="${esc(p.photo)}" style="width:100%;height:100%;border-radius:13px;object-fit:cover"></span>`
  if (p?.img == null)
    return '<span class="art noPicture">' + I(p?.kit?.length ? 'Boxes' : 'Package', 24) + '</span>'
  const g = 'paint' + ++serial,
    m = `url(#${g})`,
    rib = (y, n, w, x = 43) =>
      Array.from(
        { length: n },
        (_, i) => `<rect x="${x}" y="${y + i * 4}" width="${w}" height="3" rx="1.5" fill="#546275"/>`,
      ).join('')
  const paths = [
    `<g transform="rotate(39 50 50)"><rect x="44" y="1" width="12" height="90" rx="4" fill="${m}"/><rect x="40" y="15" width="20" height="42" rx="4" fill="#fafafa" stroke="#b3bfce" stroke-width="2"/>${rib(18, 5, 24, 38)}<rect x="40" y="42" width="20" height="6" fill="#e05237"/><path fill="${m}" d="M37 53H63L70 60L64 68H36L30 60Z"/><rect x="32" y="67" width="36" height="6" fill="#34485c"/><rect x="41" y="73" width="18" height="18" fill="${m}"/>${rib(74, 5, 20, 40)}<path d="M58 90V97H50" stroke="#424c5d" stroke-width="4" fill="none"/></g>`,
    `<g transform="rotate(-32 50 50)">${[5, 43].map((x) => `<g transform="translate(${x} 3)"><path d="M8 16h31l6 19-4 42H5L0 29Z" fill="#252f3f"/><rect x="8" y="28" width="30" height="43" rx="7" fill="#9d7050" stroke="#cf9769" stroke-width="2"/><path stroke="#543d2f" stroke-width="3" d="M8 51h30"/><circle cx="23" cy="21" r="3" fill="#e6ebf2"/></g>`).join('')}</g>`,
    `<g transform="rotate(35 50 50)"><ellipse cx="50" cy="51" rx="27" ry="48" stroke="#202a36" stroke-width="10" fill="none"/><ellipse cx="50" cy="51" rx="21" ry="42" stroke="#485669" stroke-width="6" stroke-dasharray="3 3" fill="none"/><ellipse cx="50" cy="48" rx="28" ry="46" stroke="#708092" stroke-width="2" fill="none"/></g>`,
    `<path d="M33 8h29v13l14 18v48q0 7-7 7H29q-9 0-9-7V38l13-17" fill="#24364a"/><rect x="31" y="5" width="32" height="12" rx="3" fill="#d64c24"/><path fill="#f37129" d="M21 39h54v32H21z"/><path fill="#fff" d="M21 54h54v12H21z"/><text x="48" y="51" text-anchor="middle" fill="white" font-weight="900" font-size="12">4T</text><text x="48" y="63" text-anchor="middle" fill="#24364a" font-size="9">10W-40</text>`,
    `<g transform="rotate(25 50 50)"><rect x="15" y="12" width="70" height="76" rx="16" fill="#30495a"/><rect x="22" y="19" width="56" height="62" rx="8" fill="#efa045"/>${rib(24, 14, 46, 27)}</g>`,
    `<circle cx="50" cy="50" r="42" fill="${m}" stroke="#516479" stroke-width="2"/><circle cx="50" cy="50" r="33" fill="#203545"/><circle cx="50" cy="50" r="21" fill="${m}"/><circle cx="50" cy="50" r="14" fill="#f2f6fb"/>`,
    `<path d="M8 57Q8 10 54 12Q94 14 92 62L81 84H26L9 73Z" fill="#26324a"/><path d="M38 43Q47 27 88 34L94 56 48 59Z" fill="#9fbadb"/><path d="M13 44Q30 18 62 19L45 25Q26 28 13 44Z" fill="#fce20d"/>`,
    `<path d="M10 28L46 9L90 27V75L51 94L10 75Z" fill="#c59057"/><path d="M10 28L50 49L90 27L46 9Z" fill="#e7be89"/><path d="M10 28L50 49V94L10 75Z" fill="#d5aa74"/><path d="M30 18L70 38V58" stroke="#a06c32" stroke-width="9" fill="none"/>`,
  ]
  return `<span class="art"><svg viewBox="0 0 100 100"><defs><linearGradient id="${g}"><stop stop-color="#637182"/><stop offset=".35" stop-color="#fff"/><stop offset=".7" stop-color="#7d8c9a"/><stop offset="1" stop-color="#344357"/></linearGradient></defs>${paths[p?.img] || paths[7]}</svg></span>`
}
function barcode(code, format = 'CODE128') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  try {
    JsBarcode(svg, String(code), { format, width: 2, height: 58, margin: 6, fontSize: 18 })
    return svg.outerHTML
  } catch {
    return `<b>${esc(code)}</b>`
  }
}
function scene() {
  const label = barcode('4627102211058')
    .replace('<svg ', '<svg x="116" y="89" preserveAspectRatio="none" ')
    .replace(/width="[^"]+"/, 'width="208"')
    .replace(/height="[^"]+"/, 'height="69"')
  return `<svg class="env" viewBox="0 0 440 230" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="kraft" x1="0" y1="0" x2="1" y2=".6"><stop stop-color="#ac7844"/><stop offset=".6" stop-color="#d0a474"/><stop offset="1" stop-color="#b48250"/></linearGradient><filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".67" numOctaves="3"/></filter></defs><rect width="440" height="230" fill="#283549"/><g transform="rotate(-7 200 95)"><path d="M-20 1H460V42H-20" fill="#6b7781"/><path d="M0 50h450v9H0" fill="#ed8138"/><path d="M10 64h58v140H10M370 60h100v141H370" fill="#a96c3a"/></g><g transform="rotate(-4 220 119)"><rect x="59" y="25" width="322" height="220" rx="7" fill="#101620" opacity=".6"/><path d="M62 35L89 -5H336L378 35" fill="#e5be91"/><rect x="60" y="34" width="320" height="204" rx="5" fill="url(#kraft)"/><path d="M185 0H229L235 36V238H178V36" fill="#916634" opacity=".32"/><path d="M62 36H378" stroke="#684933" stroke-width="3"/><rect width="440" height="250" filter="url(#grain)" opacity=".2"/><rect x="102" y="58" width="236" height="120" rx="6" fill="white"/><text x="116" y="80" fill="#1d2735" font-size="12" font-weight="800">HB  /  CR7HSA</text><text x="320" y="80" text-anchor="end" fill="#384458" font-size="11">A-03 · 2</text>${label}<path d="M116 162H324" stroke="#b5bdc8"/><path d="M78 204h24m-20-4v-14l-4 5m4-5l4 5m11 9v-14l-4 5m4-5l4 5" stroke="#53391d" stroke-width="2" fill="none"/></g></svg>`
}

let serial = 0,
  role = 0,
  route = 'home',
  id = 0,
  trail = [],
  query = '',
  group = 'Все',
  sort = 'name',
  filterBy = 'Все',
  dt = 'all',
  report = 'turn',
  start = day(-29),
  end = day(),
  doc = null,
  part = 0,
  qty = 1,
  stream = null,
  scanToken = 0,
  modal = '',
  pending = 0,
  toastId,
  person = 0,
  archive = false,
  editor = null,
  checked = new Set(),
  locked = false,
  previewFile = null,
  batch = false,
  searchKey = 'all',
  scanMode = '',
  template = 'Накладная'
const user = () => ['Артём Соколов', 'Ирина Волкова', 'Руслан Орлов'][role]
const roleName = () => ['Механик', 'Администратор', 'Директор'][role]
const types = {
  issue: ['Выдача механику', 'Wrench', -1],
  inc: ['Приход', 'ArrowDownLeft', 1],
  sale: ['Продажа', 'ShoppingCart', -1],
  move: ['Перемещение', 'ArrowLeftRight', -1],
  kit: ['Сборка комплекта', 'Boxes', 0],
  count: ['Инвентаризация', 'ClipboardCheck', 0],
  back: ['Возврат покупателя', 'Undo2', 1],
  vendor: ['Возврат поставщику', 'Truck', -1],
  loss: ['Списание', 'CircleMinus', -1],
  order: ['Заказ поставщику', 'ClipboardList', 0],
  quote: ['Заказ покупателя', 'ShoppingBag', 0],
}
const jobs = [
  'Yamaha Jog №46 · Ремонт №184',
  'Yamaha Gear №18 · Ремонт №182',
  'Honda Dio №13 · ТО №179',
  'Расходники мастерской',
]
function seed() {
  const parts = [
    [
      'Свеча зажигания NGK',
      'CR7HSA',
      '4627102211058',
      0,
      'Двигатель',
      'А-03 · 2',
      12,
      4,
      5,
      220,
      370,
      'Yamaha Jog, Gear',
    ],
    ['Колодки передние', 'FA054', '4627102211065', 1, 'Тормоза', 'Б-02 · 1', 2, 3, 4, 540, 850, 'Yamaha Jog'],
    [
      'Ремень вариатора',
      '3KJ-17641',
      '4627102211072',
      2,
      'Трансмиссия',
      'Б-04 · 3',
      0,
      2,
      2,
      890,
      1450,
      'Yamaha Jog',
    ],
    [
      'Масло 4Т 10W-40',
      'MOT-1040',
      '4627102211089',
      3,
      'Расходники',
      'В-01 · 1',
      8,
      6,
      6,
      720,
      1050,
      '4-тактные двигатели',
    ],
    [
      'Фильтр воздушный',
      'JOG-3KJ',
      '4627102211096',
      4,
      'Расходники',
      'А-01 · 1',
      3,
      1,
      5,
      180,
      320,
      'Yamaha Jog',
    ],
    [
      'Подшипник колеса',
      '6201-2RS',
      '4627102211102',
      5,
      'Ходовая',
      'Г-03 · 1',
      16,
      8,
      6,
      240,
      390,
      'Honda Dio, Yamaha Gear',
    ],
    [
      'Шлем открытый · M',
      'HB-M',
      '4627102211119',
      6,
      'Экипировка',
      'Стойка 1',
      6,
      1,
      3,
      1700,
      2500,
      'Прокат',
    ],
    [
      'Свеча зажигания Denso',
      'U22FS-U',
      '4627102211126',
      0,
      'Двигатель',
      'А-03 · 3',
      5,
      0,
      3,
      260,
      440,
      'Honda Dio',
    ],
  ]
  const items = parts.map(([name, sku, code, img, cat, place, n, m, min, buy, sell, fit], i) => ({
    id: i,
    name,
    sku,
    code,
    img,
    cat,
    place,
    stock: [n, m],
    min,
    buy,
    sell,
    fit,
    unit: i === 1 ? 'компл.' : i === 3 ? 'л' : 'шт.',
    expiry: i === 3 ? day(27) : '',
    note: '',
    tags: '',
    field: '',
    equipment: i === 6,
    issued: i === 6 ? 4 : 0,
  }))
  const mk = (n, k, d, t, rows, party = 0, paid = 0, who = 1, job = '') => {
    const lines = rows.map(([p, q]) => ({
      p,
      q,
      price: items[p][k === 'sale' ? 'sell' : 'buy'],
      buy: items[p].buy,
    }))
    return {
      id: n,
      k,
      date: day(d),
      time: t,
      lines,
      wh: 0,
      to: 1,
      party,
      paid,
      who,
      job,
      note: '',
      discount: 0,
      total: lines.reduce((s, l) => s + l.q * l.price, 0),
    }
  }
  return {
    items,
    groups: [...new Set(items.map((p) => p.cat))],
    places: ['Основной склад', 'Мастерская'],
    wh: 0,
    docs: [
      mk(
        128,
        'issue',
        0,
        '11:42',
        [
          [1, 1],
          [0, 1],
        ],
        0,
        0,
        0,
        jobs[0],
      ),
      mk(
        127,
        'inc',
        0,
        '09:18',
        [
          [0, 10],
          [3, 4],
        ],
        0,
        4000,
      ),
      mk(126, 'issue', -1, '17:25', [[5, 2]], 0, 0, 0, jobs[1]),
      mk(
        125,
        'sale',
        -1,
        '13:48',
        [
          [3, 2],
          [4, 1],
        ],
        1,
        2000,
      ),
      mk(124, 'move', -2, '10:25', [[7, 1]]),
      mk(
        123,
        'sale',
        -5,
        '12:40',
        [
          [0, 3],
          [1, 1],
        ],
        1,
        1960,
      ),
      mk(
        122,
        'inc',
        -8,
        '15:20',
        [
          [1, 2],
          [4, 5],
        ],
        2,
        1980,
      ),
      mk(121, 'order', -9, '14:00', [[2, 4]], 0),
    ],
    parties: [
      { name: 'МотоПартс', kind: 'Поставщик', tel: '+7 900 000-00-01', discount: 0 },
      { name: 'Сервис «Юг»', kind: 'Покупатель', tel: '+7 900 000-00-02', discount: 5 },
      { name: 'Скутер Про', kind: 'Поставщик', tel: '+7 900 000-00-03', discount: 0 },
    ],
    expenses: [{ name: 'Доставка запчастей', cat: 'Логистика', amount: 450, date: day(-2), wh: 0 }],
    settings: {
      vibrate: false,
      sound: true,
      delay: 0,
      above: true,
      hideZero: false,
      grid: false,
      weighted: false,
      auto: false,
      price: true,
      mayStock: true,
      canCount: true,
      cost: false,
      canFiles: false,
      company: 'Халк Байк',
      tax: '',
      field: 'Партия',
      docField: 'Номер накладной',
      theme: 'Стандартный',
      showMin: false,
      quick: ['inc', 'sale', 'move', 'count'],
      stars: [],
    },
    log: [],
    offline: false,
    cart: [],
    job: '',
    memo: '',
    next: 129,
  }
}
const initial = () => {
  try {
    return JSON.parse(localStorage.getItem('hb-stock-model-v1')) || seed()
  } catch {
    return seed()
  }
}
let db = initial(),
  pref = db.settings
const save = () => {
  try {
    localStorage.setItem('hb-stock-model-v1', JSON.stringify(db))
  } catch {
    toast('Данные сохранятся до закрытия страницы')
  }
}
const admin = () => role > 0,
  dir = () => role === 2,
  canCost = () => dir() || (role === 1 && pref.cost),
  canEdit = () => dir() || (role === 1 && pref.mayStock),
  canFiles = () => dir() || (role === 1 && pref.canFiles)
const product = (i) => db.items.find((p) => p.id === Number(i))
let allStores = false
const aggregate = () => admin() && allStores
const inStore = (w) => aggregate() || w === db.wh
const warehouse = () => (aggregate() ? 'Все склады' : db.places[db.wh])
const stock = (p, w) =>
  w === undefined && aggregate()
    ? roundQty(p.stock.reduce((q, x) => q + (x || 0), 0))
    : p.stock[w ?? db.wh] || 0
const available = (p, w = db.wh) =>
  stock(p, w) - db.cart.filter((l) => l.p === p.id && l.wh === w).reduce((s, l) => s + l.q, 0)
const itemQty = (p, q = stock(p)) => `${qtyText(q,p.unit)} ${esc(p.unit)}`
const active = () =>
  db.items.filter((p) => !p.hidden && !p.equipment && (aggregate() || !p.only || p.only.includes(db.wh)))
const low = () => active().filter((p) => stock(p) < p.min)
const expires = () => active().filter((p) => p.expiry && p.expiry <= day(30) && stock(p) > 0)
const myDocs = () =>
  db.docs.filter(
    (d) =>
      !d.removed && (inStore(d.wh) || (d.k === 'move' && d.to === db.wh)) && (admin() || (d.k === 'issue' && d.who === 0)),
  )
const posted = (d) => !d.cancel && !['order', 'quote'].includes(d.k)
const payable = (k) => ['inc', 'sale', 'back', 'vendor'].includes(k)
const partnerType = (k) => (['inc', 'vendor', 'order'].includes(k) ? 'Поставщик' : 'Покупатель')
const debt = (d) => (posted(d) && payable(d.k) ? Math.max(0, round(d.total - d.paid)) : 0)
const sum = (list, fn) => round(list.reduce((s, l) => s + fn(l), 0))
const volume = (d) => (d.k === 'kit' ? d.lines[0].q : roundQty(d.lines.reduce((a, l) => a + l.q, 0)))
const cashVisible = (k) =>
  ['sale', 'quote', 'back'].includes(k) ? (admin() && pref.price) || dir() : canCost()
const permit = (k) =>
  k === 'kit'
    ? canEdit() && canCost()
    : k === 'issue'
      ? !role
      : k === 'count'
        ? dir() || (role === 1 && pref.canCount)
        : admin() &&
          (['sale', 'quote', 'back'].includes(k)
            ? cashVisible(k)
            : !['inc', 'vendor', 'order', 'loss'].includes(k) || canCost())
const partRow = (p, a = 'part', right = null) =>
  row(
    a + ':' + p.id,
    esc(p.name),
    esc(p.sku) + ' · ' + esc(p.place) + (p.tags && pref.show_tags !== false ? '<br>' + tagsHTML(p.tags) : ''),
    art(p),
    right ??
      `<strong style="${pref.showMin && stock(p) < p.min && pref.minColor ? 'color:' + safeColor(pref.minColor) : ''}" class="${stock(p)<=0 ? 'bad' : p.min > stock(p) && pref.showMin ? 'warn' : ''}">${itemQty(p)}</strong>${p.equipment ? `<small>Выдано ${p.issued}</small>` : p.min > stock(p) && pref.showMin ? `<small>${stock(p) ? 'Мин. ' + num(p.min) : 'Нет в наличии'}</small>` : ''}`,
  )
function docNumber(d) {
  return '№' + (d.customNo ?? String(d.serialNo ?? d.id).padStart(6, '0'))
}
function docLabel(d) {
  return (d.k === 'sale' ? 'Расход' : types[d.k][0]) + ' ' + docNumber(d)
}
const docRow = (d) =>
  row(
    'doc:' + d.id,
    docLabel(d),
    `${d.date === day() ? 'Сегодня' : date(d.date)} · ${d.time} · ${esc(d.k === 'issue' ? d.job : d.k === 'move' ? db.places[d.to] : payable(d.k) || !posted(d) ? db.parties[d.party]?.name || '' : d.note || 'Склад')}`,
    stockDocIcon(d.k),
    `<b>${(payable(d.k) || d.k === 'order' || d.k === 'quote') && cashVisible(d.k) ? money(d.total) : d.lines.length + ' поз.'}</b>${d.cancel ? chip('Отменено') : d.fulfilled ? chip('Выполнен', 'good') : debt(d) && cashVisible(d.k) ? `<small class="warn">Долг ${money(debt(d))}</small>` : !posted(d) ? chip('В работе') : ''}`,
    d.k === 'inc' ? 'good' : '',
  )
const navM = [
  ['home', 'Выдача', 'ScanBarcode'],
  ['catalog', 'Детали', 'Boxes'],
  ['basket', 'Набор', 'ShoppingBasket'],
  ['history', 'История', 'History'],
]
const navA = [
  ['home', 'Обзор', 'LayoutGrid'],
  ['catalog', 'Товары', 'Boxes'],
  ['docs', 'Документы', 'FileText'],
  ['reports', 'Отчёты', 'ChartColumn'],
  ['more', 'Ещё', 'Menu'],
]
const other = [
  ['stock', 'Склады', 'Warehouse'],
  ['equip', 'Экипировка', 'HardHat'],
  ['groups', 'Группы товаров', 'Folder'],
  ['reorder', 'Нужно заказать', 'ShoppingBag'],
  ['expiry', 'Истекает срок', 'CalendarDays'],
  ['orders', 'Заказы', 'ClipboardList'],
  ['people', 'Контрагенты', 'Users'],
  ['debt', 'Взаиморасчёты', 'HandCoins'],
  ['expenses', 'Затраты', 'Wallet'],
  ['prices', 'Прайс-лист', 'Tags'],
  ['labels', 'Этикетки', 'Barcode'],
  ['files', 'Импорт и экспорт', 'FileSpreadsheet'],
  ['backup', 'Резервные копии', 'RotateCcw'],
  ['audit', 'Журнал действий', 'History'],
  ['setup', 'Настройки', 'Settings'],
  ['rights', 'Права сотрудников', 'ShieldCheck'],
]
const menu = () =>
  other.filter(
    ([a]) =>
      !(
        (['backup', 'rights'].includes(a) && !dir()) ||
        (['debt', 'expenses'].includes(a) && !canCost()) ||
        (a === 'files' && !canFiles()) ||
        (a === 'prices' && !cashVisible('sale'))
      ),
  )
function toast(t) {
  clearTimeout(toastId)
  $('#toast').textContent = t
  toastId = setTimeout(() => ($('#toast').textContent = ''), 2900)
}
function record(t) {
  db.log.unshift({ who: user(), t, at: date(day()) + ' · ' + time() })
  save()
}
function shut() {
  delete $('dialog').contactTarget
  delete $('dialog').bindingHost
  if(modal==='arcConfirm')stockImport=null
  if (modal === 'readProduct' || modal === 'photoCapture') stop()
  $('dialog').removeAttribute('aria-label')
  if ($('dialog').open) $('dialog').close()
  $('dialog').innerHTML = ''
  modal = ''
  if ($('#wireCode')) queueMicrotask(wireInput)
}
function sheet(t, html, m = '') {
  leaveCoach(false)
  shut()
  modal = m
  $('dialog').innerHTML =
    `<div class="top between"><h2>${t}</h2>${icon('shut', 'X', 'Закрыть')}</div><div class="pad stack">${html}<div role="alert" class="error"></div></div>`
  const settingsPage =
    (route === 'setup' || (route === 'scan' && t === 'Сканирование штрихкодов')) &&
    [
      'Общие',
      'Внешний вид',
      'Поля товаров',
      'Сканирование штрихкодов',
      'Минимальный остаток',
      'Дополнительные поля',
      'Мои реквизиты',
      'Настройки сканера',
      'Доп. поля в документах',
      'Создать своё поле',
      'Изменить поле',
      'Единицы измерения',
    ].includes(t)
  $('dialog').classList.toggle('settingPage', settingsPage)
  if (settingsPage)
    $('dialog .top').innerHTML = icon('shut', 'ArrowLeft', 'Назад') + '<h2 class="grow">' + t + '</h2>'
  $('dialog').setAttribute('aria-label', $('dialog h2').textContent)
  const editor = $('dialog [data-form="party"],dialog [data-form="storeInfo"]')
  if (editor) {
    editor.id = editor.dataset.form==='party' ? 'partyEdit' : 'storeEdit'
    editor.querySelector('[type=submit]').remove()
    initBoundForm(editor)
    $('dialog .top').innerHTML =
      icon('shut', 'ArrowLeft', 'Назад') +
      '<h2 class="grow">' +
      t +
      '</h2>' +
      (editor.id==='partyEdit' ? icon('partyHistory','History','Документы контрагента') : '') +
      '<button class="icbtn" form="' + editor.id + '" aria-label="Сохранить" type="submit">' +
      I('Check') +
      '</button>'
  }
  $('dialog').showModal()
  $('dialog').scrollTop = 0
  let field = $('dialog input:not([type=checkbox])')
  if (field && innerWidth > 700 && !settingsPage) field.focus()
}
function fail(t) {
  let n = $('dialog[open] .error') || $('main .error')
  if (!n) return toast(t)
  n.textContent = t
  n.scrollIntoView({ block: 'nearest' })
}
function stop() {
  scanToken++
  if (stream) stream.getTracks().forEach((t) => t.stop())
  $('.scene.live video')?.remove()
  $('.stockViewfinder')?.remove()
  $('.scene.live')?.classList.remove('live')
  stream = null
}
function go(next, nextId = 0, replace = false) {
  if (next === 'home') resetTerminal()
  if (!replace && route !== next) trail.push({ route, id, y: $('.body')?.scrollTop || 0, q: query, g: group, journalCriteria, journalScroll, scannedRate })
  scannedRate = false
  route = next
  journalCriteria = {}
  journalScroll = new Map()
  id = nextId
  query = ''
  group = 'Все'
  render()
}
function root(next = 'home') {
  trail = []
  selecting = false
  filterBy = 'Все'
  checked.clear()
  doc = null
  scanMode = ''
  go(next, 0, true)
}
function back() {
  if ($('dialog').open) return shut()
  if (!trail.length) return root()
  let item = trail.pop()
  route = item.route
  id = item.id
  scannedRate = !!item.scannedRate
  journalCriteria = item.journalCriteria || {}
  journalScroll = item.journalScroll || new Map()
  query = item.q
  group = item.g
  if (item.partyDraft) doc = item.partyDraft
  render(item.y)
  if (item.partyHost) resumeParty(item.partyHost)
  if ('previousPartySearch' in item) {
    searchIn = item.previousPartySearch
    $('main [data-a=pickParty]')?.focus({preventScroll:true})
  }
  if (route === 'doc' && item.openedKitRows?.length && permit('kit')) {
    item.openedKitRows.forEach(expandKit)
    const pane = $('.body')
    if (pane) pane.scrollTop = item.y
  }
}
function refresh() {
  render($('.body')?.scrollTop || 0)
}
function dock(t) {
  return `<div class="dock">${t}</div>`
}
function actionRow(t) {
  return `<div class="actions">${t}</div>`
}
function shell(body, d = '', light = false) {
  if (
    admin() &&
    !['scan', 'basket', 'review', 'success'].includes(route) &&
    body.startsWith('<div class="title">')
  )
    return secondaryScreen(body, d)
  let nav = admin() ? navA : navM
  const current = nav.some(([k]) => k === route)
    ? route
    : ['editor', 'doc'].includes(route)
      ? admin()
        ? 'docs'
        : 'history'
      : ['edit', 'part', 'choose'].includes(route)
        ? 'catalog'
        : admin()
          ? 'more'
          : 'home'
  const navbutton = ([k, t, i]) =>
    btn(
      'root:' + k,
      t + (k === 'basket' && db.cart.length ? ' · ' + db.cart.length : ''),
      i,
      current === k ? 'on' : '',
    )
  const brand = `<img src="${logo}" alt="Халк Байк">`
  const extra = admin()
    ? menu().filter(([k]) => ['orders', 'stock', 'people', 'expenses', 'setup'].includes(k))
    : [['profile', 'Мой профиль', 'UserRound']]
  const rail = `<aside class="workspace"><div class="brand">${brand}Халк Байк</div><div class="caption">${admin() ? 'Склад' : 'Терминал механика'}</div>${nav.map(navbutton).join('')}<div class="caption">Быстрый доступ</div>${extra.map(([a, t, i]) => btn(a, t, i, '')).join('')}<div class="sep"></div>${btn('login', 'Сменить роль', 'LogOut', '')}</aside>`
  const head = `<header>${d || trail.length || !nav.some(([k]) => k === route) ? icon('back', 'ArrowLeft', 'Назад') : `<span class="mob">${brand}</span>`}<button class="grow" data-a="locations" style="text-align:left;justify-content:start"><div class="grow"><b>${esc(warehouse())} ${I('ChevronDown', 15)}</b><small>${roleName()} · ${user().split(' ')[0]}</small></div></button>${admin() ? icon('scan', 'ScanBarcode', 'Найти по коду') : icon('setup', 'SlidersHorizontal', 'Параметры сканера')}${btn(
    'profile',
    user()
      .split(' ')
      .map((x) => x[0])
      .join(''),
    '',
    'avatar' + (db.offline ? ' off' : ''),
    'Профиль и смена роли',
  )}</header>`
  $('main').innerHTML =
    `<div class="page" data-route="${route}">${rail}${head}${db.offline ? btn('online', 'Нет связи · Восстановить', 'WifiOff', 'offline') : ''}<div class="body ${light ? 'narrow' : ''}">${body}<div class="error" role="alert"></div></div>${d ? dock(d) : `<nav class="nav">${nav.map(navbutton).join('')}</nav>`}</div>`
}
const search = (ph = 'Название, артикул или код') =>
  `<div class="search">${I('Search')}<input type="search" aria-label="${route==='docs'||route==='orders'?'Поиск документов':inPartyList()?ph:'Найти товар'}" id="search" placeholder="${ph}" value="${esc(query)}">${btn('mic', '', 'Mic', '', 'Голосовой поиск')}</div>`
const goLink = (a, t) => btn(a, t, '', 'link')
function scanner(open) {
  return `<section class="scanpiece"><div class="scene ${pref.framing === 'Широкая' ? 'wideframe' : pref.framing === 'Узкая' ? 'slimframe' : ''}">${scene()}<div class="reticle" style="inset:${(100 - (pref.frameHeight || 77)) / 2}% ${(100 - (pref.frameWidth || 93)) / 2}%"><i></i><i></i><i></i><i></i><div class="beam"></div></div><div class="demo">${I('Barcode', 16)}Пример · свеча NGK</div>${open ? icon('torch', 'Flashlight', 'Фонарик') : ''}</div><div class="actions">${btn('example', 'Считать пример', 'ScanBarcode', 'btn primary')}${icon('camera', 'Camera', 'Открыть камеру')}${icon('manual', 'Keyboard', 'Ввести код')}</div></section>`
}
function basketSummary() {
  return `<button class="lead full between" data-a="basket"><div style="text-align:left"><b>Набор · ${db.cart.length} поз.</b><small>${esc(db.job || 'Проверить и забрать')}</small></div>${I('ArrowRight', 22)}</button>`
}
function scanPage() {
  if (pref.mode === 'Внешний сканер') return wireScreen()
  if (window.WarehousePreview) {
    shell(
      title(scanMode === 'doc' ? 'Добавить товар' : admin() ? 'Найти товар' : 'Сканирование') +
        ('<section class="scanpiece activeScan"><div class="scene"><div class="reticle" style="inset:' +
            (100 - (pref.frameHeight || 77)) / 2 +
            '% ' +
            (100 - (pref.frameWidth || 93)) / 2 +
            '%"><i></i><i></i><i></i><i></i></div><div class="demo">Наведите на штрихкод</div>' +
            icon('torch', 'Flashlight', 'Фонарик') +
            '</div>' +
            btn('camera', 'Включить камеру', 'Camera', 'btn full startCamera') +
            '</section>') +
        (!admin() || scanMode === 'doc'
          ? btn(
              'batch',
              batch ? 'Пакетный режим включён' : 'Пакетное сканирование',
              'Layers',
              batch ? 'btn primary' : 'btn white',
            )
          : '') +
        (!admin() && db.cart.length ? basketSummary() : ''),
      btn('manual', 'Ввести код', 'Keyboard', 'btn') +
        primary(
          scanMode === 'doc' || scanMode === 'rate' ? 'back' : admin() ? 'catalog' : 'basket',
          scanMode === 'doc' ? 'К документу' : scanMode === 'rate' ? 'К прайс-листу' : admin() ? 'Каталог' : 'К набору',
        ),
      true,
    )
    $('main .page').classList.add('handScan')
    $('main header').innerHTML =
      icon('back', 'X', 'Закрыть') +
      '<b class="grow">' +
      'Сканирование' +
      '</b>' +
      icon('scanSettings', 'Settings', 'Настройки сканера')
    return
  }
  shell(
    `${title(scanMode === 'doc' ? 'Добавить товар' : admin() ? 'Найти товар' : 'Сканирование')}${scanner(true)}
 ${!admin() || scanMode === 'doc' ? btn('batch', batch ? 'Пакетный режим включён' : 'Пакетное сканирование', 'Layers', batch ? 'btn primary' : 'btn white') : ''}
 ${!admin() && db.cart.length ? basketSummary() : ''}${headline('Проверить другой код')}${card([1, 2, 4].map(product).filter((p) => p?.code && active().includes(p)).map((p) => partRow(p, 'sample')).join('') + row('unknown', 'Неизвестный штрихкод', '4600000000000', 'Barcode'))}`,
    btn('manual', 'Ввести код', 'Keyboard', 'btn') +
      primary(
        scanMode === 'doc' || scanMode === 'rate' ? 'back' : admin() ? 'catalog' : 'basket',
        scanMode === 'doc'
          ? 'К документу' + (doc?.lines.length ? ' · ' + doc.lines.length : '')
          : scanMode === 'rate' ? 'К прайс-листу' : admin()
            ? 'Каталог'
            : 'К набору' + (db.cart.length ? ' · ' + db.cart.length : ''),
      ),
    true,
  )
}
const form = (a, html, caption = 'Сохранить') =>
  `<form class="form" data-form="${a}">${html}<button class="btn primary full" type="submit">${caption}</button></form>`
function pick(i, q = 1) {
  const p = product(i)
  if (!p) return unknown(i)
  if (scanMode === 'doc' && doc) {
    if(doc.returnPool)return scanReturn(p)
    const repeated = doc.lines.some((l) => l.p === p.id)
    addLine(p.id)
    const formEl = $('[data-form="line"]')
    if (!formEl) return
    if (repeated) {
      formEl.insertAdjacentHTML(
        'beforebegin',
        note('Уже в документе. Проверьте общее количество по этой позиции.', 'warn'),
      )
      return
    }
    if (doc.k === 'count') return
    formEl.elements.q.value = q
    calcLine()
    if (batch && !(doc.k==='sale' && q>stock(p,doc.wh)) && (pref['auto' + role] ?? pref.auto) && !formEl.querySelector('[type=submit]').disabled)
      formEl.requestSubmit()
    return
  }
  if (admin()) return go('part', i)
  part = p.id
  qty = q
  const max = available(p)
  if (q > max && max > 0 && !wholeUnits(p.unit)) q = qty = max
  if (max <= 0) {
    sheet(
      stock(p) > 0 ? 'Уже в наборе' : 'Нет на складе',
      `${row('', esc(p.name), esc(p.sku), art(p))}${stock(p)>0 ? note('Весь доступный остаток уже в вашем наборе.') + primary('basket', 'Проверить набор') : note('Забрать эту деталь здесь нельзя.', 'warn') + bill(db.places.map((n, j) => [esc(n), itemQty(p, stock(p, j))])) + primary('catalog', 'Найти другую деталь')}`,
    )
    return
  }
  const existing = db.cart.find((l) => l.p === i)
  sheet(
    existing ? 'Деталь уже в наборе' : 'Добавить в набор',
    `${row('', esc(p.name), esc(p.sku) + ' · ' + esc(p.fit), art(p))}
 ${bill([['Ячейка', esc(p.place)], ['В наличии', itemQty(p)], existing && ['В наборе', itemQty(p, existing.q)]])}
 ${existing ? note('Повторный код. Укажите, сколько добавить ещё.', 'warn') : ''}
 ${step(q)}<div id="after" class="between"><span>Останется на складе</span><b>${itemQty(p, max - q)}</b></div>${primary('add', 'Добавить ' + itemQty(p, q), 'Plus')}`,
    'qty',
  )
}
function step(n) {
  return `<div class="qtyTools"><div class="step">${icon('minus', 'Minus', 'Уменьшить')}<input aria-label="Количество" id="qty" inputmode="decimal" value="${n}">${icon('plus', 'Plus', 'Увеличить')}</div>${icon('calc', 'Calculator', 'Посчитать количество')}</div>`
}
function checkQty() {
  const p = product(part),
    max = modal === 'qty' ? available(p) : modal === 'editqty' ? stock(p) : Infinity
  const v = Number($('#qty').value.replace(',', '.'))
  const good = enteredQty(p, v) && v <= max
  qty = v
  let b = $('dialog .primary')
  b.disabled = !good
  const m = $('dialog .error')
  m.textContent = !good
    ? v > max
      ? 'Можно взять только ' + itemQty(p, max)
      : 'Укажите ' +
        (wholeUnits(p.unit) ? 'целое количество от 1' : 'количество больше нуля. Знаков после запятой до ' + (pref.qtyDigits ?? 3))
    : ''
  if ($('#after')) $('#after b').textContent = good ? itemQty(p, max - v) : '—'
  if (modal === 'qty') b.innerHTML = I('Plus') + ' Добавить' + (good ? ' ' + itemQty(p, v) : '')
}
function enteredQty(p, v) {
  return validQty(p, v) && qtyScaleOK(v,stockDigits())
}
function validQty(p, v) {
  return (
    Number.isFinite(v) &&
    v > 0 &&
    v <= 999999 &&
    (p.unit === 'шт.' || p.unit === 'компл.'
      ? Number.isInteger(v)
      : qtyScaleOK(v,10))
  )
}
function putCart(p, q) {
  let l = db.cart.find((l) => l.p === p.id)
  if (l) l.q = roundQty(l.q + q)
  else db.cart.push({ p: p.id, q, wh: db.wh })
  save()
}
const roundQty = (n) => Number(n.toFixed(10))
function basket(review = false) {
  const ok = db.cart.every((l) => l.q <= stock(product(l.p)) && l.wh === db.wh)
  const items = db.cart.map((l) => {
    let p = product(l.p),
      v = stock(p) - l.q
    return row(
      review ? '' : 'editqty:' + l.p,
      esc(p.name),
      v < 0 ? 'Доступно только ' + itemQty(p) : `Остаток ${num(stock(p))} → ${itemQty(p, roundQty(v))}`,
      art(p),
      `<b class="${v < 0 ? 'bad' : ''}">${itemQty(p, l.q)}</b>`,
    )
  })
  shell(
    title(review ? 'Проверить выдачу' : 'Мой набор', db.cart.length ? 'Позиций · ' + db.cart.length : '') +
      (!items.length
        ? card(
            empty(
              'Набор пуст',
              'Добавьте детали по штрихкоду или из каталога.',
              primary('scan', 'Сканировать', 'ScanBarcode'),
            ),
          )
        : (ok ? '' : note('Остаток изменился. Уменьшите количество или удалите позицию.', 'bad')) +
          card(items.join('')) +
          (review
            ? box(
                bill([
                  ['Получатель', user()],
                  ['Склад', esc(warehouse())],
                  ['Для чего', esc(db.job)],
                  db.memo && ['Примечание', esc(db.memo)],
                ]),
              ) + note('После подтверждения остатки уменьшатся. Выдача сохранится в истории.')
            : card(
                row('job', db.job ? esc(db.job) : 'Для какого ремонта?', 'Основание выдачи', 'Wrench') +
                  row('memo', db.memo ? esc(db.memo) : 'Добавить комментарий', '', 'Pencil'),
              ) +
              actionRow(
                btn('scan', 'Ещё деталь', 'ScanBarcode', 'btn white grow') + goLink('clear', 'Очистить'),
              ))),
    items.length
      ? review
        ? primary('issue', db.offline ? 'Сохранить черновик' : 'Подтвердить выдачу', 'Check')
        : primary(ok ? 'review' : 'resolve', ok ? 'Проверить выдачу' : 'Исправить количество', 'ArrowRight')
      : '',
    true,
  )
}
function unknown(code = '4600000000000') {
  sheet(
    'Код не найден',
    `${empty(esc(code), 'Проверьте код или найдите товар по названию.', '', 'Barcode')}${primary('catalog', 'Найти в каталоге', 'Search')}${canEdit() ? btn('register:' + code, 'Создать товар', 'Plus') : ''}${goLink('scan', 'Сканировать ещё раз')}`,
  )
}
function chooseJob() {
  sheet(
    'Основание выдачи',
    card(
      jobs
        .map((j, i) =>
          row(
            'jobset:' + i,
            j,
            i === 3 ? 'Без привязки к скутеру' : 'Открытый заказ-наряд',
            i === 3 ? 'Warehouse' : 'Bike',
            j === db.job ? I('Check') : '',
          ),
        )
        .join(''),
    ),
  )
}
function confirmIssue() {
  if (role || locked || !db.cart.length) return
  if (!db.job) return chooseJob()
  if (db.offline) {
    save()
    sheet(
      'Набор сохранён',
      note('Выдача не проведена. После подключения проверьте остаток и подтвердите выдачу.', 'warn') +
        primary('online', 'Восстановить связь') +
        goLink('shut', 'Вернуться'),
    )
    return
  }
  if (db.cart.some((l) => l.wh !== db.wh || l.q > stock(product(l.p)) || !validQty(product(l.p), l.q)))
    return go('basket', 0, true)
  locked = true
  const d = {
    id: db.next++,
    k: 'issue',
    date: day(),
    time: time(),
    who: 0,
    wh: db.wh,
    job: db.job,
    note: db.memo,
    lines: db.cart.map((l) => ({ ...l, buy: product(l.p).buy, price: 0 })),
    total: 0,
    paid: 0,
  }
  if (!apply(d)) {
    db.next--
    locked = false
    return fail('Остатки изменились. Проверьте набор.')
  }
  db.docs.unshift(stampDocument(d))
  db.cart = []
  db.job = ''
  db.memo = ''
  record('Получены детали · ' + docNumber(d))
  locked = false
  trail = []
  go('success', d.id, true)
}

const block = (h, html, a = '') => `<div class="group">${headline(h, a)}${card(html)}</div>`
const metric = (a, n, t, h, c = '') =>
  btn(a, `<b>${t}</b><span class="display ${c}">${n}</span><small>${h}</small>`, '', 'card metric')
const ops = () => Object.keys(types).filter((k) => k !== 'kit' && permit(k))
const selectOp = () => operationMenu()
const restricted = () =>
  shell(
    box(
      empty(
        'Доступ ограничен',
        'Права на эту операцию задаёт директор.',
        primary('root:home', 'К началу'),
        'Lock',
      ),
    ),
    '',
    true,
  )
const deny = () => toast('Нужны права директора')
const noRows = () => empty('Здесь пока пусто', 'Измените фильтр или добавьте запись.')
const noMatch = () =>
  empty(
    'Ничего не найдено',
    'Проверьте запрос или фильтры.',
    goLink('resetfilter', 'Сбросить фильтры'),
    'Search',
  )
let view = 'all',
  choosing = false,
  codeFor = '',
  labels = [],
  printBody = '',
  lastScan = '',
  tempPhoto = '',
  period = '30',
  selecting = false,
  linked = null
function filtered() {
  if (route === 'catalog' && query && id?.scanned === query && group === 'Все' && view === 'all')
    return scanMatches(query).matches
  const matches = lookupPredicate()
  const scope = lookupScope()
  return (route === 'equip' ? db.items.filter((p) => p.equipment) : active())
    .filter(
      (p) =>
        (route === 'catalog'
          ? inCatalog(p, scope)
          : (route !== 'choose' || aggregate() || folderVisible(p.cat)) && belongsToFolder(p.cat, scope)) &&
        (!pref.hideZero || stock(p) > 0) &&
        (view === 'all' ||
          (view === 'fav' && pref.stars.includes(p.id)) ||
          (view === 'low' && stock(p) < p.min) ||
          (view === 'empty' && stock(p)<=0) ||
          (view === 'expiry' && expires().includes(p))) &&
        matches(p),
    )
    .sort((a, b) =>
      ['catalog', 'choose'].includes(route) && pref['goodsSort' + role]
        ? compareFields(a, b, 'goods')
        : sort === 'qty'
          ? stock(a) - stock(b)
          : sort === 'new'
            ? b.id - a.id
            : a.name.localeCompare(b.name, 'ru'),
    )
}
function results() {
  const products = filtered()
  return products.length
    ? `<div class="catalog ${route === 'catalog' && setting('mode', 0) ? 'gridmode' : 'card'}${products.length > 48 ? ' manyGoods' : ''}">${products.map(catalogEntry).join('')}</div>`
    : route === 'catalog' && view==='all' && ((!query && folderParent()) || folderList()) ? ''
    : route === 'catalog' && !active().length && !query
      ? box(empty('На складе пока нет товаров', canEdit() ? 'Создайте первую карточку товара.' : 'Товары появятся после добавления на склад.', canEdit() ? goLink('edit', 'Создать товар') : '', 'Package'))
      : box(noMatch())
}
function catalog() {
  checkMinimum()
  if (route === 'catalog') return goodsScreen()
  if (choosing) return chooseScreen()
  let equip = route === 'equip'
  shell(
    title(
      equip ? 'Экипировка' : choosing ? 'Добавить товары' : admin() ? 'Товары' : 'Детали',
      '',
      `<div class="flex">${!equip ? icon('grid', pref.grid ? 'List' : 'LayoutGrid', 'Вид каталога') : ''}${canEdit() && !choosing && !equip ? icon('edit', 'Plus', 'Создать товар') : ''}</div>`,
    ) +
      `<div class="flex"><div class="grow">${search()}</div>${icon('filters', 'ListFilter', 'Фильтры и сортировка')}</div>` +
      (!equip
        ? filter(
            [['Все', 'Все'], ...goodsGroups()],
            'group',
            group,
          )
        : '') +
      (view !== 'all' ? btn('resetfilter', 'Сбросить отбор', 'X', 'link') : '') +
      `<div id="results">${results()}</div>`,
    choosing
      ? primary('editor', 'В документ · ' + doc.lines.length, 'Check')
      : selecting
        ? btn('multi', 'Отмена') + primary('bulk', 'Выбрано · ' + checked.size, 'Check')
        : canEdit() && !equip
          ? btn('multi', 'Выбрать', 'CheckCheck', 'btn grow') + primary('scan', 'Сканировать', 'ScanBarcode')
          : !admin() && db.cart.length
            ? primary('basket', 'В набор · ' + db.cart.length, 'ShoppingBasket')
            : '',
  )
}
const codeList = (p) => [p.code, ...(p.alt || '').split(/[,\s]+/)].filter(Boolean)
function detail(p) {
  const ds = myDocs().filter((d) => d.lines.some((l) => l.p === p.id))
  const star = pref.stars.includes(p.id)
  const info = bill([
    ['Артикул', esc(p.sku)],
    ['Группа', esc(folderPath(p.cat))],
    ['Ячейка', esc(p.place)],
    ['Совместимость', esc(p.fit)],
    pref.minCard !== false && ['Минимум', itemQty(p, p.min)],
    canCost() && ['Закупка', money(p.buy)],
    canCost() &&
      stock(p) > 0 &&
      (p.kit?.length || db.valuation?.[stockKey(p, db.wh)] != null) && [
        'Себестоимость единицы',
        money(costOnHand(p) / stock(p)),
      ],
    cashVisible('sale') && ['Продажа', money(p.sell)],
    p.expiry && ['Годен до', date(p.expiry)],
    p.tags && pref.show_tags !== false && ['Метки', tagsHTML(p.tags)],
    p.field && [esc(pref.field), esc(p.field)],
    ...columnPairs('goods', p),
    p.note && ['Описание', esc(p.note)],
  ])
  shell(
    title(
      esc(p.name),
      esc(p.sku),
      `<div class="flex">${icon('star', 'Star', star ? 'Убрать из избранного' : 'В избранное')}${canEdit() ? icon('edit:' + p.id, 'Pencil', 'Изменить') : ''}</div>`,
    ) +
      `<div class="split"><div class="stack">${box(`<div class="bigpart">${pictureCover(p)}</div>` + (canEdit() && !p.equipment ? movementButtons(p) : headline('На складе', chip(itemQty(p), stock(p) < p.min ? 'warn' : 'good'))) + row('movement:' + p.id, 'Движение товара', '', 'History', itemQty(p)) + bill(db.places.map((n, w) => [esc(n), itemQty(p, stock(p, w))]).concat(p.equipment ? [['В прокате', p.issued]] : [])))}${box(info)}</div><div class="stack">${box(
        headline('Штрихкоды', goLink('label:' + p.id, 'Этикетка')) +
          codeList(p)
            .map((c) => `<div class="ticket">${barcode(c)}</div>`)
            .join(''),
      )}${block('Движение', ds.map(docRow).join('') || empty('Нет движения'))}</div></div>`,
    p.equipment
      ? primary('equip', 'В раздел экипировки', 'HardHat')
      : btn('label:' + p.id, 'Печать', 'Printer') + primary('partop', 'Операция', 'Plus'),
  )
}
const required = 'required maxlength="90"'
const number = (k, l, v = '', min = 0, max = 99999999) =>
  inp(k, l, v, '', 'number', `required max="${max}" ${min ? 'data-min="' + min + '"' : ''}`)
function editProduct() {
  const p = (id === -2 ? cloneSource : product(id)) || {
    sku: '',
    code: codeFor || '',
    unit: id === NEW_KIT ? 'компл.' : pref.unit || 'шт.',
    min: 1,
    buy: 0,
    sell: 0,
    cat: db.groups.includes(trail.at(-1)?.g) && trail.at(-1).route==='catalog' ? trail.at(-1).g : (goodsGroups()[0]?.[0] || 'Без группы'),
  }
  startGallery(p)
  productEditor(p)
  if(editPhotos.length>1 && $('.picFrame'))bindPhotoSwipe($('.picFrame'), dir=>galleryAction(dir===1?'picGNext':'picGPrev'))
  updateFieldVisibility()
}
function storeProduct(f, quick = null) {
  const old = product(id)
  if (!canEdit()) return deny()
  let p = {
    ...(old || { id: db.items.length, img: null, stock: db.places.map(() => 0), sell: 0, buy: 0 }),
    ...f,
    photo: tempPhoto,
    gallery: editPhotos.slice(1),
  }
  for (let k of ['min', 'buy', 'sell']) p[k] = Number(p[k] ?? 0)
  if (p.cat && p.cat !== old?.cat && !goodsGroups(!!p.equipment).some(([k]) => k === p.cat))
    return fail('Выберите доступную группу товара.')
  const codes = codeList(p)
  if (!p.name || codes.some((c) => !/^[\x20-\x7E]{1,48}$/.test(c)))
    return fail('Проверьте название, артикул и штрихкод. Для кода нужны цифры или латиница.')
  if (
    Object.values(db.folderInfo || {}).some((g) => g.code && (codes.includes(g.code) || g.code.toUpperCase() === p.sku?.toUpperCase())) ||
    new Set(codes).size !== codes.length ||
    db.items.some(
      (x) =>
        x.id !== p.id &&
        ((p.sku && x.sku.toLowerCase() === p.sku.toLowerCase()) ||
          (pref.uniqueBarcodes !== false && codeList(x).some((c) => codes.includes(c) && !(old && codeList(old).includes(c))))),
    )
  )
    return fail('Такой код или артикул уже есть в каталоге.')
  if (p.min && !validQty(p, p.min)) return fail('Проверьте минимальный остаток и единицу измерения.')
  if (
    old &&
    old.unit !== p.unit &&
    (old.stock.some(Boolean) || db.docs.some((d) => d.lines.some((l) => l.p === id)))
  )
    return fail('Единицу нельзя изменить после начала учёта.')
  if (quick) return saveQuickProduct(p, quick)
  const firstProduct = !old && id === -1 && dir() && pref.stockGuide === 'waiting' && trail.at(-1)?.route === 'catalog'
  const next = { ...db, items: db.items.slice(), settings: { ...pref } }
  if (firstProduct) next.settings.stockGuide = 'folderAdd'
  next.items[p.id] = p
  next.log = [{who:user(),t:(old ? 'Изменён' : 'Создан') + ' товар · ' + p.name,at:date(day()) + ' · ' + time()}, ...db.log]
  try {
    localStorage.setItem('hb-stock-model-v1', JSON.stringify(next))
  } catch {
    return fail('Не хватает места. Товар не сохранён. Уменьшите размер фото или освободите место.')
  }
  if(firstProduct) pref.stockGuide = 'folderAdd'
  db.items = next.items
  db.log = next.log
  codeFor = ''
  if (firstProduct) return back()
  const addParts = id === NEW_KIT && permit('kit')
  go('part', p.id, true)
  if (addParts) openComposition(p.id)
}

const findDoc = (i) => db.docs.find((d) => d.id === Number(i))
const order = (k) => k === 'order' || k === 'quote'
const priced = (k) => payable(k) || order(k)
// Во всех формах сначала округляем стоимость товаров, затем применяем скидку.
const discountedAmount = (value, discount = 0) => round(round(value) * (1 - discount / 100))
const total = (d) => discountedAmount(sum(d.lines, (l) => l.q * l.price), d.discount)
const partnerOptions = (k) =>
  db.parties.flatMap((p, i) => (!p.hidden && p.kind === partnerType(k) ? [[i, p.name]] : []))
const options = (arr) => arr.map((t, i) => [i, t])
const staff = ['Артём Соколов', 'Ирина Волкова', 'Руслан Орлов']
function newDoc(k, p = null) {
  if (!permit(k) || k === 'kit') return deny()
  if (aggregate()) return chooseWarehouse(k, () => newDoc(k, p))
  if (k === 'move' && !db.places.some((_, i) => i !== db.wh && !db.placeInfo?.[i]?.hidden))
    return toast('Нужен второй доступный склад')
  let party = -1
  doc = {
    k,
    ...(['sale', 'quote'].includes(k) ? { tariff: assignedRate(db.wh) } : {}),
    date: day(),
    folded: k==='count'||pref.foldHeaders === true && ['inc', 'sale', 'quote', 'order', 'back', 'vendor'].includes(k),
    wh: db.wh,
    to: db.places.findIndex((_, i) => i !== db.wh && !db.placeInfo?.[i]?.hidden),
    party,
    discount: 0,
    note: '',
    ref: '',
    paid: 0,
    ...(startFullyPaid(k) ? {fullPayment:true} : {}),
    lines: [],
    who: role,
  }
  go('editor')
  if (p != null) addLine(p)
}
function addLine(i, srcId=doc?.origin) {
  if (!doc) return
  const p = product(i),
    k = doc.k,
    old = sourcePart(doc,srcId,i)
  const issue = types[k][2] === -1
  returnOrigin=srcId
  const src = sourceRow(doc,i)
  if((doc.returnPool||srcId) && !src)return toast('Этого товара нет в исходном документе')
  const prev = stock(p, doc.wh)
  const maxQty=srcId?sourceLimit(doc,i):issue&&!allowDeficit(k)?prev:999999
  if(srcId && !maxQty)return toast('Нет доступного количества для возврата')
  if (issue && prev<=0 && !allowDeficit(k))
    return sheet(
      'Недостаточно товара',
      row('', esc(p.name), prev<0?'Остаток · '+itemQty(p,prev):'Нет на этом складе', art(p)) + primary('shut', 'Выбрать другой товар'),
    )
  part = i
  const q = old?.q ?? (k === 'count' ? Math.max(prev,0) : doc.returnPool ? maxQty : Math.min(maxQty, 1))
  sheet(
    esc(p.name),
    row('', esc(p.sku), srcId?'Можно вернуть':esc(p.place), art(p), `<b>${itemQty(p, srcId?maxQty:prev)}</b>`) +
      form(
        'line',
        countButtons(
          'q',
          (k === 'count' ? 'По факту' : 'Количество') + ', ' + esc(p.unit),
          q,
          k === 'count' ? 0 : 1e-10,
          maxQty,
          true,
        ) +
          (src ? bill([['Цена по документу',money(src.price)]]) : priced(k) && cashVisible(k)
            ? number(
                'price',
                currencyLabel('Цена за единицу'),
                old?.price ?? (partnerType(k) === 'Поставщик' ? p.buy : linePrice(p, doc.tariff || 0)),
              )
            : '') +
          columnInputs('docs', { k, ...(src && !old?documentLineFields(findDoc(srcId),src,k):documentLineFields(doc, old)) }) +
          `<div id="calc"></div>`,
        old ? 'Сохранить' : 'Добавить в документ',
      ) +
      (old ? goLink('delline', 'Удалить позицию') : ''),
    'line',
  )
  calcLine()
}
function calcLine() {
  const f = $('[data-form="line"]'),
    v = +f.elements.q.value,
    p = product(part),
    k = doc.k
  const otherQty=doc.returnPool?doc.lines.reduce((a,l)=>l.p===part&&l.sourceDoc!==returnOrigin?a+l.q:a,0):0
  let after = k === 'count' ? v : roundQty(stock(p) + types[k][2] * (v+otherQty))
  const missingPrice =
    ['sale', 'quote'].includes(k) && doc.tariff && f.elements.price && !(Number(f.elements.price.value) > 0)
  const exceeds=returnOrigin && v>sourceLimit(doc,part)
  const ok =
    !exceeds && !missingPrice && f.elements.q.value !== '' && ((k === 'count' && v === 0) || enteredQty(p, v)) && enoughGoods(k,p,v+otherQty,doc.wh)
  f.querySelector('[type=submit]').disabled = !ok
  $('#calc').innerHTML = ok
    ? bill([
        !order(k) && [after<0?'Остаток уйдёт в минус':'Останется', itemQty(p, after),after<0?'bad':''],
        returnOrigin ? ['К возврату',money(discountedAmount(v * sourceRow(doc,part).price, findDoc(returnOrigin).discount))] : f.elements.price && [
          doc.discount ? 'Со скидкой ' + num(doc.discount) + '%' : 'Сумма',
          money(discountedAmount(v * f.elements.price.value, doc.discount)),
        ],
      ])
    : note(
        exceeds ? 'Можно вернуть до '+itemQty(p,sourceLimit(doc,part)) : missingPrice
          ? doc.tariff===-2 ? 'Для новой позиции укажите цену или выберите действующий прайс-лист.' :
            'В этом прайс-листе нет цены. Укажите её для документа.'
          : after < 0 && !allowDeficit(k)
            ? 'Доступно только ' + itemQty(p)
            : wholeUnits(p.unit)|| !stockDigits() ? 'Введите целое количество.' :
            'Проверьте количество. Допустимо знаков после запятой — ' + stockDigits() + '.',
        'bad',
      )
}
function lineRows(d) {
  return d.lines
    .map((l) => {
      const p = product(l.p)
      return row(
        '',
        esc(p.name),
        (d.k === 'kit'
          ? d.cancel
            ? l.output
              ? 'Выпуск отменён'
              : 'Списание отменено'
            : l.output
              ? 'Собрано'
              : 'Списано'
          : l.sourceDoc ? esc(docNumber(findDoc(l.sourceDoc)))+' · '+itemQty(p,l.q)+' × '+money(l.price) : d.k === 'count'
            ? esc(p.sku||p.code)
            : esc(p.sku) +
              (!d.opening && priced(d.k) && cashVisible(d.k) ? ' · ' + itemQty(p, l.q) + ' × ' + money(l.price) : '')) + lineFieldText(d, l) + (modifiedDate(l) ? '<span class="changedAt">Изм. ' + modifiedDate(l) + '</span>' : ''),
        art(p),
        `<b>${!d.opening && priced(d.k) && cashVisible(d.k) ? money(l.q * l.price) : d.k === 'count' ? num(l.before)+' → '+itemQty(p, l.q) : itemQty(p, l.q)}</b>`,
      )
    })
    .join('')
}
function editorPage() {
  choosing = false
  scanMode = ''
  const d = doc,
    k = d.k,
    kind = types[k][0]
  const props =
    '<div class="card docHeader">' +
    btn(
      'properties',
      '<span class="grow">Свойства документа</span>' + I(d.folded ? 'ChevronDown' : 'ChevronUp'),
      'FileText',
      'line',
    ) +
    '<div class="pad stack" ' +
    (d.folded ? 'hidden' : '') +
    '>' +
    '<div class="docLine docDate">' +
    inp('date', 'Дата', d.date, '', 'date', `max="${day()}" required`) +
    numberInput(d) +
    '</div>' +
    (priced(k)
      ? d.origin ? bill([[partnerType(k),esc(db.parties[d.party]?.name)]]) : partyField(d)
      : '') +
    (k === 'move'
      ? sel(
          'to',
          'Куда',
          options(db.places).filter(([w]) => w !== db.wh && !db.placeInfo?.[w]?.hidden),
          d.to,
        )
      : '') +
    (['sale', 'quote'].includes(k) && cashVisible(k)
      ? rateSelector(d)
      : '') +
    '<div class="docLine">' +
    inp('note', k === 'loss' ? 'Причина списания' : 'Примечание', d.note, 'Добавьте комментарий') +
    (d.photo
      ? icon('photo', 'Images', 'Фото документа')
      : '<label class="docClip">' +
        I('Paperclip') +
        '<input aria-label="Фото документа" type="file" id="attachment" accept="image/*"></label>') +
    '</div>' +
    (d.photo ? goLink('unphoto', 'Убрать фото') : '') +
    inp('ref', esc(pref.docField), d.ref) +
    columnInputs('docs', d) +
    '</div></div>'
  const rows =
    (d.lines.length
      ? card(editLines(d))
      : btn('additems', '<span>Добавьте товары</span>', 'PackageOpen', 'startLines')) +
    (d.lines.length && priced(k) && cashVisible(k)
      ? box(
          (d.origin ? (d.discount ? bill([['Скидка',num(d.discount)+'%']]) : '') : partnerType(k) === 'Покупатель' ? '' : number('discount', 'Скидка, %', d.discount, 0, 100)) +
            (payable(k)
              ? paidInput(d)
              : '') +
            `<div id="docsum"></div>`,
        )
      : '')
  terminal(
    k === 'sale' ? 'Расход' : kind,
    icon('searchLines', 'Search', 'Найти товар') +
      icon('docscan', 'ScanBarcode', 'Сканировать в документ') +
      icon('editMenu', 'EllipsisVertical', 'Действия с документом'),
    '<div class="docLayout"><div>' + props + '</div><div class="stack">' + rows + '</div></div>',
    '<button type="button" class="btn primary" data-a="verify" ' +
      (d.lines.length ? '' : 'hidden disabled') +
      '>Проверить</button>' +
      fab('additems', 'Plus', 'Добавить товары'),
    pref.showTotals === false
      ? ''
      : '<span class="docVolumes">' +
          (k === 'count' && d.lines.length && new Set(d.lines.map(l => product(l.p).unit)).size === 1
            ? d.lines.length + ' поз. · ' : '') +
          esc(volumeLabel([d])) +
          (priced(k) && cashVisible(k) ? ' · <b id="docAmount">' + money(total(d)) + '</b>' : '') +
          (payable(k) && cashVisible(k) ? '<small id="docPaidState"></small>' : '')+
          '</span>',
    '',
    'back',
  )
  syncDoc()
}
function syncDoc() {
  for (const x of columnList('docs')) {
    const t = $('main [name=' + x.id + ']')
    if (t) doc[x.id] = t.value.trim()
  }
  for (let n of ['date', 'party', 'ref', 'note', 'to', 'paid', 'discount']) {
    let el = $('main [name="' + n + '"]')
    if (el) doc[n] = ['party', 'to', 'paid', 'discount'].includes(n) ? Number(el.value) : el.value.trim()
  }
  doc.total = total(doc)
  const invalidPaid=syncPaidInput(doc)
  if ($('#docAmount')) $('#docAmount').textContent = money(doc.total)
  if ($('#docPaidState')) $('#docPaidState').textContent = invalidPaid ? 'Проверьте оплату' :
    doc.total && doc.paid ? (doc.paid===doc.total ? 'Оплачено' : 'Частично') : ''
  if ($('#docsum'))
    $('#docsum').innerHTML = invalidPaid ? note(doc.paid>doc.total ? 'Можно оплатить до '+money(doc.total) : 'Введите сумму от нуля до '+money(doc.total)+'.','warn') : bill([
      ['Итого', money(doc.total)],
      payable(doc.k) && ['Останется оплатить', money(doc.total - doc.paid)],
    ])
}
function validate(d) {
  if(serialIssue(d))return serialIssue(d)
  if (d.k === 'move' && d.to === d.wh) return 'Укажите склад назначения.'
  if (!d.lines.length) return 'Добавьте хотя бы один товар.'
  if (!permit(d.k)) return 'Нет доступа к операции.'
  if (d.wh !== db.wh || (d.k === 'move' && d.to === d.wh)) return 'Проверьте выбранный склад.'
  if (!d.date || d.date > day()) return 'Укажите дату не позднее сегодняшней.'
  if (pref.closed && d.date <= pref.closed) return 'Этот период уже закрыт директором.'
  if (d.source && findDoc(d.source)?.fulfilled) return 'Этот заказ уже выполнен.'
  if(d.returnPool&&!d.origin)return 'Выберите товар по исходному документу.'
  if (d.origin) {
    for(const l of d.lines){
      const ref=l.sourceDoc||d.origin, base=findDoc(ref)
      if(!base||base.cancel||base.opening||base.k!==sourceKind(d.k)||base.wh!==d.wh||base.party!==d.party||base.date>d.date||base.discount!==d.discount)
        return 'Проверьте дату и контрагента исходного документа.'
      const src=base.lines.find(x=>x.p===l.p)
      if(!src||src.price!==l.price||d.lines.filter(x=>originLine(d,x,ref,l.p)).length!==1)return 'Проверьте позиции и цены исходного документа.'
      if(returnFree(d,ref,l.p)<l.q)return 'Нельзя вернуть больше, чем осталось по документу '+docNumber(base)
    }
  }
  if (d.tariff && ['sale', 'quote'].includes(d.k)) {
    const missing = d.lines.find((l) => !(l.price > 0))
    if (missing) return 'Не указана цена · ' + product(missing.p).name
  }
  if (d.k === 'loss' && !d.note) return 'Укажите причину списания.'
  if (d.discount < 0 || d.discount > 100 || !Number.isFinite(d.paid) || d.paid < 0 || round(d.paid) !== d.paid || d.paid > d.total)
    return 'Проверьте скидку и оплату. Введите сумму до копеек в пределах итога документа.'
  for (let l of d.lines) {
    const p = product(l.p)
    if (d.k === 'count' && l.before !== stock(p))
      return 'Остаток изменился. Уточните факт по позиции «' + p.name + '».'
    if (!(((d.k === 'count' || (d.k === 'inc' && d.opening)) && l.q === 0) || validQty(p, l.q)) || !enoughGoods(d.k,p,l.q,d.wh))
      return 'Проверьте количество · ' + p.name
  }
}
function verify() {
  syncDoc()
  const payment=$('main [name=paid]')
  if(payment?.getAttribute('aria-invalid')==='true'){
    payment.focus()
    return
  }
  if(!checkNumber())return
  if (priced(doc.k) && !partnerOptions(doc.k).some(([i]) => i === doc.party)) {
    doc.folded = false
    refresh()
    const field = $('main [data-a=pickParty]')
    field?.focus()
    field?.setAttribute('aria-invalid', 'true')
    return toast(partnerType(doc.k) === 'Поставщик' ? 'Выберите поставщика' : 'Выберите покупателя')
  }
  const e = validate(doc)
  if (e) return fail(e)
  const d = doc
  sheet(
    types[d.k][0] + (d.customNo ? ' ' + docNumber(d) : ''),
    bill([
      ['Дата', date(d.date)],
      ['Склад', esc(warehouse())],
      d.k === 'move' && ['Куда', esc(db.places[d.to])],
      priced(d.k) && [partnerType(d.k), esc(db.parties[d.party].name)],
      d.tariff && cashVisible(d.k) && ['Прайс-лист', esc(documentRate(d))],
      priced(d.k) && cashVisible(d.k) && ['Сумма', money(d.total)],
      payable(d.k) && cashVisible(d.k) && ['Оплачено', money(d.paid)],
      payable(d.k) && cashVisible(d.k) && ['К оплате', money(debt(d))],
    ]) +
      (d.k==='count'&&d.lines.some(l=>l.q===0&&l.before>0)?note('При проведении обнулится остаток по следующим позициям · '+d.lines.filter(l=>l.q===0&&l.before>0).length,'warn'):'')+
      (order(d.k)
        ? note('Заказ не меняет остатки до отгрузки или приёмки.')
        : headline('Остатки после операции')) +
      card(
        returnSummaryLines(d)
          .map((l) => {
            const p = product(l.p)
            return row(
              '',
              esc(p.name),
              order(d.k) ? esc(p.sku) : 'Сейчас ' + itemQty(p),
              art(p),
              `<b class="${!order(d.k)&&roundQty(stock(p)+lineDelta(d,l))<0?'bad':''}">${itemQty(p, order(d.k) ? l.q : roundQty(stock(p)+lineDelta(d,l)))}</b>`,
            )
          })
          .join(''),
      ) +
      (d.k==='sale'&&d.lines.some(l=>stock(product(l.p),d.wh)<l.q)
        ? note('После продажи на складе будет отрицательный остаток. Проверьте количество и склад.', 'warn') : '') +
      primary('post', order(d.k) ? 'Оформить заказ' : 'Провести документ', 'Check') +
      goLink('shut', 'К редактированию'),
  )
}
function apply(d, sign = 1) {
  const delta = (l) => lineDelta(d, l)
  for (const l of returnSummaryLines(d)) {
    const p = product(l.p)
    if (p.hidden && delta(l) !== 0) return false
    if (
      !stockChangeAllowed(d,p,d.wh,sign*delta(l),sign) ||
      (d.k === 'move' && !stockChangeAllowed(d,p,d.to,-sign*delta(l),sign))
    )
      return false
  }
  if (!applyBasis(d, sign)) return false
  for (const l of d.lines) {
    const p = product(l.p)
    p.stock[d.wh] = roundQty(stock(p, d.wh) + sign * delta(l))
    if (d.k === 'move') p.stock[d.to] = roundQty(stock(p, d.to) - sign * delta(l))
  }
  return true
}
function post() {
  if (!doc || locked) return
  if (db.offline) return fail('Нет связи. Вернитесь к документу и сохраните черновик.')
  let e = validate(doc)
  if (e) return fail(e)
  // Документ, оплата и остатки сохраняются вместе. При отказе записи
  // возвращаем исходную модель и оставляем экран проверки открытым.
  const before = db
  db = structuredClone(before)
  pref = db.settings
  const d = { ...structuredClone(doc), id: db.next, time: time(), who: role }
  if (!apply(d)) {
    db = before
    pref = db.settings
    return fail('Проверьте доступный остаток.')
  }
  locked = true
  db.next++
  delete d.fullPayment
  db.docs.unshift(stampDocument(d))
  if (['sale', 'quote'].includes(d.k)) d.tariffTitle = documentRate(d)
  if (d.k === 'kit') product(d.lines[0].p).kit = structuredClone(d.recipe)
  if (d.source) Object.assign(findDoc(d.source),{fulfilled:d.id, changedAt:d.changedAt})
  if (d.temp) db.drafts = db.drafts.filter((x) => x.temp !== d.temp)
  db.log.unshift({who:user(),t:docLabel(d),at:date(day())+' · '+time()})
  try{
    localStorage.setItem('hb-stock-model-v1',JSON.stringify(db))
  } catch{
    db=before
    pref=db.settings
    locked=false
    return fail('Не удалось сохранить документ. Остатки и оплата не изменились. Освободите место и повторите.')
  }
  root(order(d.k) ? 'orders' : 'docs')
  go('doc', d.id)
  locked = false
  toast(order(d.k) ? 'Заказ сохранён' : 'Остатки обновлены')
}
function journal() {
  const hist = route === 'history',
    orders = route === 'orders'
  const ds = myDocs().filter((d) => journalMatch(d))
  if (!hist) {
    const drafts = (db.drafts || []).filter((d) => inStore(d.wh) && permit(d.k) && journalMatch(d, true))
    return documentsScreen(ds, drafts, orders)
  }
  shell(
    title(
      hist ? 'Мои выдачи' : orders ? 'Заказы' : 'Документы',
      '',
      admin() ? icon(orders ? 'neworder' : 'operations', 'Plus', 'Новый документ') : '',
    ) +
      search('Номер, деталь или комментарий') +
      (hist
        ? ''
        : filter(
            [
              ['Все', 'Все'],
              ...Object.keys(types)
                .filter((k) => order(k) === orders)
                .map((k) => [k, types[k][0]]),
            ],
            'group',
            group,
          )) +
      (admin() && drafts.length
        ? block(
            'Черновики',
            drafts
              .map((d) =>
                row(
                  'resume:' + d.temp,
                  types[d.k][0],
                  date(d.date) + ' · ' + d.lines.length + ' поз.',
                  'Pencil',
                ),
              )
              .join(''),
          )
        : '') +
      card(ds.map(docRow).join('') || noRows()),
  )
}
function documentPage(d) {
  if (!d || (!admin() && (d.who !== 0 || d.k !== 'issue'))) return restricted()
  const k = d.k,
    cash = priced(k) && cashVisible(k)
  const body =
    box(
      headline(
        docLabel(d),
        chip(
          d.cancel ? 'Отменён' : d.fulfilled ? 'Выполнен' : order(k) ? 'В работе' : 'Проведён',
          d.cancel ? '' : 'good',
        ),
      ) +
        bill([
          ['Дата', date(d.date) + ' · ' + d.time],
          modifiedDate(d) && ['Изменён', modifiedDate(d)],
          ['Склад', esc(db.places[d.wh])],
          ['Сотрудник', staff[d.who]],
          d.job && ['Назначение', esc(d.job)],
          k === 'move' && ['Куда', esc(db.places[d.to])],
          priced(k) && !d.opening && [partnerType(k), esc(db.parties[d.party]?.name || '—')],
          d.tariffTitle && cashVisible(k) && ['Прайс-лист', esc(d.tariffTitle)],
          d.ref && [esc(pref.docField), esc(d.ref)],
          ...(admin() ? columnPairs('docs', d) : []),
          !d.cancel && canCost() && deficitCost(d)!==0 && ['Разница при закрытии минуса',money(deficitCost(d)/100)],
          d.note && ['Комментарий', esc(d.note)],
          d.cancel && ['Отмена', esc(d.cancel)],
        ]),
    ) +
    block('Товары', k === 'kit' && permit(k) ? kitReceiptRows(d, String(d.id)) : lineRows(d)) +
    kitAssemblyDetails(d) +
    kitLinks(d) +
    returnLinks(d) +
    (k === 'kit' && permit('kit')
      ? card(
          row(
            'kitCosts',
            'Себестоимость выпуска',
            num(d.lines[0].q) + ' × ' + money(lotTotal(d) / 100 / d.lines[0].q),
            'Calculator',
            money(lotTotal(d) / 100),
          ),
        )
      : '') +
    (d.photo ? card(row('photo', 'Посмотреть вложение', '', 'Images')) : '') +
    (cash
      ? box(
          bill([
            d.discount && ['Скидка', num(d.discount) + '%'],
            ['Итого', money(d.total)],
            payable(k) && ['Оплачено', money(d.paid)],
            debt(d) > 0 && ['Осталось', money(debt(d)), 'warn'],
          ]) + (showDocPayments(d) ? row('payHistory', 'Платежи', '', 'Wallet', String(paymentsOf(d).length)) : ''),
        )
      : '')
  shell(
    title(
      'Документ',
      '',
      admin()
        ? icon('docTools', 'MoreHorizontal', 'Действия с документом')
        : icon('print', 'Printer', 'Распечатать'),
    ) +
      `<div id="paper" class="stack">${body}</div>` +
      (d.fulfilled
        ? card(row('doc:' + d.fulfilled, 'Открыть документ ' + docNumber(findDoc(d.fulfilled)), '', 'FileText'))
        : '') +
      (!d.cancel && dir() && !d.fulfilled ? goLink('undo', 'Отменить документ') : '') +
      (d.cancel
        ? ''
        : !d.opening && payable(k) && cash
          ? ['sale', 'inc'].includes(k)
            ? btn('return', 'Оформить возврат', 'Undo2', 'btn white')
            : ''
          : ''),
    d.cancel
      ? ''
      : order(k) && !d.fulfilled && permit(k)
        ? primary('convert', k === 'quote' ? 'Отгрузить' : 'Принять на склад', 'PackageCheck')
        : cash && debt(d)
          ? primary('payment', 'Внести оплату', 'Wallet')
          : btn('share', 'Поделиться', 'Share2', 'btn full'),
    true,
  )
}

const toggle = (k, t, s = '', v = pref[k]) =>
  `<label class="line"><div class="grow"><b>${t}</b>${s ? `<small>${s}</small>` : ''}</div><input aria-label="${t}" data-tog="${k}" type="checkbox" class="option" ${v ? 'checked' : ''}></label>`
const addButton = (a) => icon(a, 'Plus', 'Добавить')
function secondary() {
  let body = '',
    footer = ''
  const add = addButton('create:' + route)
  switch (route) {
    case 'more':
      body =
        title('Ещё') +
        `<div class="tiles">${menu()
          .map(([a, t, i]) => card(row(a, t, '', i)))
          .join('')}</div>`
      break
    case 'groups':
      body =
        title('Группы товаров', '', canEdit() ? add : '') +
        card(
          db.groups
            .map((c, i) => row('cat:' + i, esc(folderPath(c)), '', 'Folder', db.items.filter((p) => belongsToFolder(p.cat,c)).length))
            .join(''),
        )
      break
    case 'stock':
      return warehouseDirectory()
    case 'partyDocs':
      return partyDocuments()
    case 'partyPick':
      if (!canChooseParty()) return restricted()
      group = partnerType(doc.k)
      return directory()
    case 'people':
      return directory()
    case 'who': {
      let p = db.parties[id]
      body =
        title(esc(p.name), p.kind, icon('editwho', 'Pencil', 'Изменить')) +
        box(
          bill([
            p.address && ['Адрес', esc(p.address)],
            p.email && ['Эл. почта', esc(p.email)],
            ['Телефон', esc(p.tel)],
            p.tax && ['ИНН', esc(p.tax)],
            p.bank && ['Реквизиты', esc(p.bank)],
            p.kind === 'Покупатель' && cashVisible('sale') && (p.tariff!=null || assignedRate(db.wh,id)) &&
              ['Прайс-лист', p.tariff==null ? 'Как на складе' : esc(tariffs()[p.tariff])],
            p.kind==='Покупатель' && ['Скидка', p.discount + '%'],
            p.note && ['Комментарий', esc(p.note)],
          ]),
        ) +
        block(
          'Документы',
          partyStatement(id).docs.map(docRow).join('') || noRows(),
        )
      break
    }
    case 'debt': {
      let ds = myDocs().filter((d) => debt(d) > 0 && cashVisible(d.k))
      body =
        title('Взаиморасчёты') +
        [
          ['Нам должны', ['sale', 'vendor']],
          ['Мы должны', ['inc', 'back']],
        ]
          .map(([n, k]) => {
            let a = ds.filter((d) => k.includes(d.k))
            return block(
              n,
              a.map(docRow).join('') || empty('Нет задолженности'),
              `<h3>${money(sum(a, debt))}</h3>`,
            )
          })
          .join('')
      break
    }
    case 'expenses': {
      const xs = db.expenses.filter(
        (x) =>
          inStore(x.wh) &&
          (group === 'Все' || x.cat === group) &&
          [x.name, x.cat].join(' ').toLowerCase().includes(query.toLowerCase()),
      )
      return expensesScreen(xs)
    }
    case 'audit':
      body =
        title('Журнал действий') +
        card(
          db.log.map((l) => row('', esc(l.t), esc(l.who) + ' · ' + l.at, 'History')).join('') +
            myDocs()
              .filter((d) => d.id < 129)
              .map(docRow)
              .join('') || noRows(),
        )
      break
    case 'expiry':
      body =
        title('Срок годности', 'Истекает в ближайшие 30 дней') +
        card(
          expires()
            .map((p) => partRow(p, 'part', chip(date(p.expiry), 'warn')))
            .join('') || noRows(),
        )
      break
    case 'prices':
      scanMode = ''
      body = priceList()
      footer = id && canFiles() ? primary('export:price', 'Скачать Excel', 'Download') : ''
      break
    case 'labels':
      body =
        title('Этикетки') +
        box(
          sel('format', 'Шаблон', ['Штрихкод', 'Ценник'], 'Штрихкод') +
            number('copies', 'Копий на позицию', 1, 1, 30),
        ) +
        card(
          active()
            .map((p) => toggle('label' + p.id, esc(p.name), esc(p.sku), labels.includes(p.id)))
            .join(''),
        )
      footer = primary('previewlabels', 'Посмотреть перед печатью', 'Printer')
      break
    case 'reorder':
      body =
        title('Дозаказ', 'Пополнить до минимума') +
        card(
          low()
            .map((p) =>
              partRow(
                p,
                'part',
                `<strong class="warn">+${itemQty(p, p.min - stock(p))}</strong><small>${num(stock(p))} из ${num(p.min)}</small>`,
              ),
            )
            .join('') || empty('Запасы в норме'),
        )
      if (low().length && permit('order')) footer = primary('restock', 'Заказать недостающее', 'ShoppingBag')
      break
    case 'rights':
      body =
        title('Права сотрудников') +
        block(
          'Администратор',
          toggle('mayStock', 'Изменять каталог', 'Товары, фото и группы') +
            toggle('cost', 'Закупки и себестоимость', 'Включает приёмку, списание и расчёты с поставщиками') +
            toggle('price', 'Цены продажи', 'Цены, скидки и расчёты с клиентами') +
            toggle('canCount', 'Проводить инвентаризацию') +
            toggle('canFiles', 'Переносить данные', 'Excel в пределах доступных прав'),
        ) +
        block(
          'Механик',
          row(
            '',
            'Получение деталей',
            'Каталог, свой набор и личная история. Цены и чужие операции скрыты.',
            'Lock',
          ),
        )
      break
    case 'setup':
      body =
        title('Настройки') +
        card(
          (dir() ? row('periodSettings', 'Общие', '', 'Settings') + row('lesson', 'Пройти обучение', '', 'BookOpen') : '') +
            row('look', 'Внешний вид', '', 'LayoutGrid') +
            (canEdit() ? row('fields', 'Поля товаров', '', 'Boxes') : '') +
            (canFiles() ? row('files', 'Загрузка и выгрузка в Excel', '', 'FileSpreadsheet') : '') +
            row('scanSettings', 'Сканирование штрихкодов', '', 'ScanBarcode') +
            (admin() && cashVisible('sale') ? row('prices', 'Цены', '', 'Tags') : '') +
            (admin() ? row('lowSettings', 'Минимальный остаток', '', 'Bell') : '') +
            (dir()
              ? row('customNames', 'Дополнительные поля', '', 'ListFilter') +
                row('config', 'Мои реквизиты', '', 'Contact') +
                row('backup', 'Резервные копии', '', 'RotateCcw') +
                row('rights', 'Права сотрудников', '', 'ShieldCheck') +
                row('printsettings', 'Печатная форма', '', 'Printer') +
                row('archived', 'Архив товаров', '', 'Archive')
              : '') +
            (admin() ? row('quick', 'Главный экран', '', 'LayoutGrid') : ''),
        )
      break
    case 'files':
      body = exchangeHome()
      break
    case 'xlFile':
      return xlFile()
    case 'xlPreview':
      return xlPreview()
    case 'xlConfig':
      return xlConfig()
    case 'backup':
      body = backupScreen()
      break
  }
  shell(body, footer, route !== 'more')
}
const reportNames = {
  daily: 'По дням',
  monthly: 'По месяцам',
  items: 'По товарам',
  clients: 'По покупателям',
  vendors: 'По поставщикам',
  turn: 'Движение',
  sales: 'Продажи',
  stock: 'Остатки',
  profits: 'Прибыль',
  returns: 'Возвраты',
  spend: 'Затраты',
  mechanic: 'Механики',
}
let rowsOut = []
function reports() {
  const ds = myDocs().filter((d) => posted(d) && d.date >= start && d.date <= end),
    sales = ds.filter((d) => ['sale', 'back'].includes(d.k)),
    expenses = db.expenses.filter((x) => x.date >= start && x.date <= end && inStore(x.wh))
  const signed = (d) => (d.k === 'back' ? -1 : 1),
    rev = sum(sales, (d) => signed(d) * d.total),
    cost = round(sum(sales, (d) => signed(d) * lotTotal(d) / 100) + sum(ds,d=>deficitCost(d)/100)),
    spend = sum(expenses, (x) => x.amount)
  let data =
    report === 'mechanic'
      ? ds.filter((d) => d.k === 'issue')
      : report === 'sales' || report === 'profits'
        ? sales
        : report === 'returns'
          ? ds.filter((d) => ['vendor', 'back'].includes(d.k))
          : ds
  if (['daily', 'monthly', 'items', 'clients', 'vendors'].includes(report))
    data = report === 'vendors' ? ds.filter((d) => !d.opening && ['inc', 'vendor'].includes(d.k)) : sales
  if (report === 'items' && group !== 'Все')
    data = data.map(d => {
      const lines = reportAmounts(d).filter(l => belongsToFolder(product(l.p).cat,group))
      return {...d, lines, total:sum(lines,l=>l.net)}
    }).filter(d=>d.lines.length)
  let head = '',
    list = data
      .map((d) => docRow(d))
      .join('')
  if ((!canCost() && ['profits', 'spend'].includes(report)) || (!cashVisible('sale') && report === 'sales'))
    report = 'turn'
  rowsOut = [
    ['Дата', 'Документ', currencyLabel('Сумма', true), 'Позиций'],
    ...data.map((d) => [d.date, docLabel(d), priced(d.k) && cashVisible(d.k) ? d.total : '', d.lines.length]),
  ]
  if (report === 'profits')
    rowsOut = [
      ['Показатель', currencyLabel('Сумма', true)],
      ['Продажи за вычетом возвратов', rev],
      ['Себестоимость', cost],
      ['Затраты', spend],
      ['Прибыль', round(rev - cost - spend)],
    ]
  if (report === 'profits' || report === 'sales')
    head = box(
      bill([
        ['Продажи за вычетом возвратов', money(rev)],
        report === 'profits' && ['Себестоимость', money(cost)],
        report === 'profits' && ['Затраты', money(spend)],
        report === 'profits' && [
          'Прибыль',
          money(rev - cost - spend),
          rev - cost - spend >= 0 ? 'good' : 'bad',
        ],
      ]),
    )
  if (report === 'stock') {
    head = box(
      headline('Сейчас', canCost() ? money(sum(active(), costOnHand)) : active().length + ' поз.') +
        goLink('reorder', 'Ниже минимума · ' + low().length) +
        goLink('expiry', 'Истекает срок · ' + expires().length),
    )
    list = active()
      .map((p) => partRow(p))
      .join('')
    rowsOut = goodsRows()
    if (canCost()) rowsOut.forEach((r, i) => r.push(i ? costOnHand(active()[i - 1]) : currencyLabel('Стоимость остатка', true)))
  }
  if (report === 'spend') {
    head = box(headline('Всего', money(spend)))
    list = expenses.map((e) => row('', esc(e.name), date(e.date), 'Wallet', money(e.amount))).join('')
    rowsOut = [['Дата', 'Затраты', currencyLabel('Сумма', true)], ...expenses.map((e) => [e.date, e.name, e.amount])]
  }
  if (report === 'turn' || report === 'mechanic') {
    const totals = Object.keys(types)
      .map((k) => [k, data.filter((d) => d.k === k).length])
      .filter((x) => x[1])
    head = box(
      headline('Операции', String(data.length)) +
        totals
          .map(
            ([k, n]) =>
              `<div class="between"><span>${types[k][0]}</span><b>${n}</b></div>${bar((100 * n) / data.length, k === 'inc' ? 'good' : '')}`,
          )
          .join(''),
    )
  }
  if (['daily', 'monthly', 'items', 'clients', 'vendors'].includes(report)) head = graph(data, report)
  shell(
    title('Отчёты', '', icon('export:report', 'Download', 'Скачать Excel')) +
      card(row('chooseReport', reportNames[report], 'Сменить отчёт', 'ChartColumn')) +
      (report === 'stock'
        ? ''
        : filter(
            [
              ['1', 'Сегодня'],
              ['7', '7 дней'],
              ['30', '30 дней'],
              ['custom', 'Период'],
              ['month', 'Этот месяц'],
              ['90', '90 дней'],
              ['year', 'Этот год'],
              ['all', 'За всё время'],
            ],
            'period',
            period,
          ) + (period === 'custom' ? goLink('period:custom', date(start) + ' — ' + date(end)) : '')) +
      (report === 'items' ? row('reportGroup', 'Группа', '', 'Folder', esc(folderPath(group))) : '') +
      `<div class="split">${head}${card(list || noRows())}</div>`,
  )
}
function goodsRows() {
  return [
    [
      'Название',
      'Артикул',
      'Штрихкод',
      'Группа',
      'Ед.',
      'Остаток',
      ...(cashVisible('sale') ? ['Цена'] : []),
      ...(canCost() ? ['Закупка'] : []),
      ...exportColumns('goods'),
    ],
    ...active().map((p) => [
      p.name,
      p.sku,
      p.code,
      folderPath(p.cat),
      p.unit,
      stock(p),
      ...(cashVisible('sale') ? [p.sell] : []),
      ...(canCost() ? [p.buy] : []),
      ...exportColumns('goods', p),
    ]),
  ]
}
async function saveSpreadsheet(rows, options) {
  if (!window.WarehousePreview) return writeExcel(rows, options)
  const { fileName, ...params } = options
  const blob = await writeExcel(rows, params)
  const base64 = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reject
    reader.onload = () => resolve(reader.result.split(',')[1])
    reader.readAsDataURL(blob)
  })
  window.WarehousePreview.exportFile(
    options.fileName,
    base64,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    false,
  )
}
async function download(k, customTable) {
  if (!canFiles())return deny()
  if(k==='items' && pref.excelMap)customTable=xlTable(active())
  if(k==='template' && pref.excelMap)customTable=xlTable([{name:'Гайка М6',sku:'MT006',code:'4600000000000',cat:'Ходовая',unit:'шт.',stock:db.places.map(()=>1)}])
  let table =
    customTable ??
    (k === 'report'
      ? rowsOut
      : k === 'docs'
        ? [
            ['Документ', 'Дата', 'Статус', ...exportColumns('docs')],
            ...myDocs().map((d) => [
              docLabel(d),
              d.date,
              d.cancel ? 'Отменён' : posted(d) ? 'Проведён' : 'Заказ',
              ...exportColumns('docs', d),
            ]),
          ]
        : k === 'price'
          ? [['Товар', 'Артикул', currencyLabel('Цена', true)], ...rateItems().map((p) => [p.name, p.sku, sell(p, priceKey)])]
          : k === 'template'
            ? [
                ['Название', 'Артикул', 'Штрихкод', 'Группа'],
                ['Гайка М6', 'MT006', '4600000000000', 'Ходовая'],
              ]
            : goodsRows())
  if(k==='docs'&&!customTable)table=mapExportFields(table,'docs')
  try {
    if(pref.excelCSV&&['template','items','список'].includes(k))return xlExport(table,'Склад-'+k+'-'+day())
    const rows = table.map((line) => line.map((v) => ({ value: v, type: typeof v === 'number' ? Number : String })))
    await saveSpreadsheet(rows, { fileName: `Склад-${k}-${day()}.xlsx`, ...await xlPhotoOptions(table,rows) })
  } catch {
    fail('Не удалось создать файл.')
  }
}
function printPage(html) {
  $('.printonly')?.remove()
  document.body.insertAdjacentHTML('beforeend', `<section class="printonly">${html}</section>`)
  if (window.WarehousePreview) window.WarehousePreview.printDocument()
  else window.print()
}
function render(y = 0) {
  if (route !== 'scan' || pref.mode !== 'Внешний сканер') wireReport = null
  useWarehouseTheme()
  leaveCoach(false)
  stop()
  shut()
  $('#toast').textContent = ''
  if (book && !['xlFile','xlPreview','xlConfig','files'].includes(route)) book = null
  if (route === 'intro' && admin()) return showIntro()
  if (route === 'lesson' && dir() && lesson) return drawLesson()
  choosing = route === 'choose'
  if (
    (!admin() &&
      ![
        'login',
        'home',
        'scan',
        'basket',
        'review',
        'success',
        'catalog',
        'history',
        'doc',
        'setup',
      ].includes(route)) ||
    (admin() && other.some(([k]) => k === route) && !menu().some(([k]) => k === route))
  )
    return restricted()
  switch (route) {
    case 'folder':
      return folderEditor()
    case 'login':
      $('main').innerHTML =
        `<div class="body narrow" style="padding-top:10vh"><img src="${logo}" width="62" style="border-radius:16px">${title('Вход в Халк Байк', 'Выберите учебный аккаунт')}${card(staff.map((n, i) => row('loginas:' + i, n, ['Механик', 'Администратор', 'Директор'][i], 'UserRound')).join(''))}</div>`
      break
    case 'home':
      overview()
      break
    case 'scan':
      scanPage()
      break
    case 'basket':
    case 'review':
      basket(route === 'review')
      break
    case 'success':
      shell(
        box(
          `<div class="checkmark">${I('Check', 42)}</div><h2 style="text-align:center">Выдача №${id} проведена</h2>` +
            lineRows(findDoc(id)) +
            goLink('doc:' + id, 'Посмотреть документ'),
        ),
        primary('root:home', 'Следующая выдача', 'ScanBarcode'),
        true,
      )
      break
    case 'choose':
    case 'catalog':
    case 'equip':
      scanMode = ''
      catalog()
      break
    case 'part':
      detail(product(id))
      break
    case 'edit':
      canEdit() ? editProduct() : restricted()
      break
    case 'editor':
      if (!doc) return root('docs')
      editorPage()
      break
    case 'history':
    case 'docs':
    case 'orders':
      journal()
      break
    case 'missing':
      inventoryMissing()
      break
    case 'returnPool':
      returnPool()
      break
    case 'returnSources':
      returnSources()
      break
    case 'returnItems':
      returnItems()
      break
    case 'payments':
      paymentList(findDoc(id))
      break
    case 'doc':
      documentPage(findDoc(id))
      break
    case 'pfList':
      pfList()
      break
    case 'pfEdit':
      pfEditor()
      break
    case 'pfLine':
      pfValueEditor()
      break
    case 'pfPreview':
      pfPreview()
      break
    case 'reportHub':
      reportList()
      break
    case 'reports':
      if (report === 'profits') profitPage()
      else if (!ledgerReport()) reports()
      break
    default:
      secondary()
  }
  $('.body')?.scrollTo(0, y)
  showCoach()
  if (route === 'prices' && id) {
    positionRatePath()
    if (!$('#paper')) for (const button of $$('[data-a="export:price"],[data-a="print"]')) button.disabled = true
  }
  for (const t of $$('.filter .on')) {
    if (t.closest('.docFilters')) {
      const rail = t.parentNode
      const end = t.offsetLeft + t.offsetWidth
      rail.scrollLeft = end <= rail.clientWidth - 16 ? 0 : t.offsetLeft - (rail.clientWidth - t.offsetWidth) / 2
    } else t.parentNode.scrollLeft = Math.max(0, t.offsetLeft - t.parentNode.offsetLeft - 30)
  }
}

function denied() {
  stop()
  sheet(
    'Камера недоступна',
    note('Проверьте разрешение на камеру и поддержку сканирования в браузере.') +
      primary('manual', 'Ввести код', 'Keyboard') +
      btn(scanMode === 'rate' ? 'back' : 'catalog', 'Поиск по названию', 'Search'),
  )
}
function manual() {
  stop()
  sheet(
    pref.mode === 'Внешний сканер' ? 'Внешний сканер' : 'Ввод кода',
    form(
      'manual',
      inp('code', 'Штрихкод или артикул', '', 'Например, CR7HSA', 'text', 'autocomplete="off" required') +
        (window.WarehousePreview ? '' : goLink('example', 'Подставить пример NGK')),
      'Найти',
    ),
  )
  $('dialog input').focus()
}
function scanMatches(code) {
  const availableItems = active().filter((p) => aggregate() || folderVisible(p.cat))
  const weight = pref.weighted && /^20\d{11}$/.test(code) && !availableItems.some((x) => codeList(x).includes(code))
  const sku = weight ? code.slice(2, 7) : code.toUpperCase()
  const matches = availableItems.filter((p) => codeList(p).includes(code) || (p.sku && p.sku.toUpperCase() === sku))
  return { matches, q: weight ? +code.slice(7, 12) / 1000 : 1 }
}
function selectScanned(i) {
  const panel = $('dialog[open] [data-read-code]')
  if (!panel || modal !== 'scanChoices') return
  const { matches, q } = scanMatches(panel.dataset.readCode)
  if (!matches.some((p) => p.id === i)) return fail('Товар недоступен. Повторите сканирование.')
  shut()
  pick(i, q)
  if ($('#qty')) checkQty()
}
function scanned(code) {
  stop()
  shut()
  const folder = Object.entries(db.folderInfo || {}).find(
    ([key, x]) => x.code && x.code === code && (aggregate() || folderVisible(key)),
  )
  if (folder && !scanMode) {
    go('catalog')
    group = folder[0]
    return refresh()
  }
  if (scanMode === 'rate' && route === 'scan' && trail.at(-1)?.route === 'prices') {
    const target = trail.at(-1)
    target.q = String(code).trim()
    target.scannedRate = true
    target.y = 0
    return back()
  }
  const { matches, q } = scanMatches(code)
  const p = matches[0]
  if (!p) return unknown(code)
  if (pref.vibrate) navigator.vibrate?.(45)
  if (pref.sound && window.AudioContext) {
    const ctx = new AudioContext(),
      tone = ctx.createOscillator(),
      gain = ctx.createGain()
    gain.gain.value = 0.045
    tone.connect(gain)
    gain.connect(ctx.destination)
    tone.start()
    tone.stop(ctx.currentTime + 0.09)
    tone.onended = () => ctx.close()
  }
  if (matches.length > 1) {
    if (admin() && !scanMode) {
      view = 'all'
      go('catalog', { scanned: code }, route === 'scan')
      query = code
      searchIn = 'catalog'
      return refresh()
    }
    const rows = matches.map((x) =>
      row('selectScan:' + x.id, esc(x.name),
        [x.sku, x.place, folderPath(x.cat)].filter(Boolean).map(esc).join(' · ') || '№' + (x.id + 1),
        art(x), '<strong>' + itemQty(x) + '</strong>'),
    ).join('')
    return sheet('Выберите товар',
      '<div class="scanMatches" data-read-code="' + esc(code) + '">' + I('Barcode', 20) + esc(code) + '</div>' +
        card(rows), 'scanChoices')
  }
  if (
    batch &&
    (pref['auto' + role] ?? pref.auto) &&
    !admin() &&
    !db.cart.some((l) => l.p === p.id) &&
    available(p) >= q &&
    enteredQty(p, q)
  ) {
    putCart(p, q)
    refresh()
    return toast('В наборе · ' + p.name)
  }
  pick(p.id, q)
  if ($('#qty')) checkQty()
}
function scanRange(key, title, min, max, initial) {
  const v = pref[key] ?? initial
  return (
    '<label class="scanRange"><span>' +
    title +
    '<output>' +
    v +
    '</output></span><input aria-label="' +
    title +
    '" type="range" min="' +
    min +
    '" max="' +
    max +
    '" value="' +
    v +
    '" data-range="' +
    key +
    '"></label>'
  )
}
document.addEventListener('input', (e) => {
  const k = e.target.dataset.range
  if (!['delay', 'codeSize', 'frameWidth', 'frameHeight'].includes(k)) return
  pref[k] = Number(e.target.value)
  e.target.closest('label').querySelector('output').textContent = pref[k]
  save()
})
function inScanArea(code, vid) {
  if (!code.boundingBox || !vid.videoWidth || !vid.clientWidth) return true
  const b = code.boundingBox,
    scale = Math.max(vid.clientWidth / vid.videoWidth, vid.clientHeight / vid.videoHeight)
  const w = (vid.clientWidth * (pref.frameWidth || 93)) / 100,
    h = (vid.clientHeight * (pref.frameHeight || 77)) / 100
  return (
    Math.abs(b.x + b.width / 2 - vid.videoWidth / 2) * scale <= w / 2 &&
    Math.abs(b.y + b.height / 2 - vid.videoHeight / 2) * scale <= h / 2 &&
    (!pref.checkSize || Math.max(b.width, b.height) * scale >= (w * (pref.codeSize || 50)) / 100)
  )
}
async function camera(forProduct = false, trial = false) {
  if (forProduct) {
    if (!['edit','folder'].includes(route) || !canEdit()) return deny()
    sheet(
      route==='folder'?'Штрихкод группы':'Штрихкод товара',
      '<div class="scene"><div class="demo">Наведите на штрихкод</div></div>' +
        btn('typeProduct', 'Ввести вручную', 'Keyboard'),
      'readProduct',
    )
  } else if (!trial && route !== 'scan') go('scan')
  stop()
  const unavailable = () => {
    if (trial) {
      stop()
      $('#lessonTest').textContent='Камера недоступна. Разрешите доступ к камере или выберите внешний сканер.'
      return
    }
    return forProduct ? sheet('Камера недоступна', primary('typeProduct', 'Ввести штрихкод', 'Keyboard')) : denied()
  }
  if (!navigator.mediaDevices?.getUserMedia) return unavailable()
  let token = scanToken
  try {
    const detector = stockDecoder(trial ? lesson.mode : pref.mode)
    const [width, height] = selectedScan('resolution')[0].split('x').map(Number)
    const src = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: width }, height: { ideal: height } },
    })
    if (token !== scanToken || document.hidden) return src.getTracks().forEach((t) => t.stop())
    stream = src
    const vid = document.createElement('video')
    vid.playsInline = true
    vid.muted = true
    vid.srcObject = src
    $('.scene').classList.add('live')
    $('.scene').prepend(vid)
    $('.demo').textContent = 'Наведите на штрихкод'
    await vid.play()
    cameraPreview(vid)
    const track = stream.getVideoTracks()[0]
    if ((trial ? lesson.mode : pref.mode) === 'Камера (ZXing)' && track?.getCapabilities?.().focusMode) {
      const mode = pref.scanFocus === false ? 'manual' : 'continuous'
      if (track.getCapabilities().focusMode.includes(mode))
        await track
          .applyConstraints({ advanced: [{ focusMode: mode }] })
          .catch(() => toast('Камера не поддерживает этот режим фокусировки'))
    }
    if (pref.autoFlash && track?.getCapabilities?.().torch)
      await track
        .applyConstraints({ advanced: [{ torch: true }] })
        .catch(() => toast('Не удалось включить фонарик'))
    while (token === scanToken) {
      const detected = await detector.detect(vid)
      const res = forProduct || trial ? detected[0] : detected.find((code) => inScanArea(code, vid))
      if (token !== scanToken) return
      if (res && (trial || !batch || Date.now() - lastScan >= pref.delay * 1000)) {
        if (trial) return readLessonCode(res.rawValue)
        lastScan = Date.now()
        if (forProduct) {
          shut()
          $('main [name=code]').value = res.rawValue
          $('main [name=code]').focus()
          return
        }
        scanned(res.rawValue)
        if (batch && route === 'scan' && !$('dialog').open && $('.scene')) {
          const resume = scanToken
          setTimeout(
            () => {
              if (resume === scanToken && batch && route === 'scan' && !$('dialog').open) camera()
            },
            Math.max(300, pref.delay * 1000),
          )
        }
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
  } catch {
    if (token === scanToken) unavailable()
  }
}
function changeQty(i) {
  part = i
  qty = db.cart.find((l) => l.p === i).q
  const p = product(i)
  sheet(
    'Изменить количество',
    row('', esc(p.name), 'Доступно ' + itemQty(p), art(p)) +
      step(qty) +
      primary('setqty', 'Сохранить') +
      goLink('remove', 'Убрать из набора'),
    'editqty',
  )
  checkQty()
}
function clearCart() {
  db.cart = []
  db.job = ''
  db.memo = ''
  save()
}
function confirmSheet(t, s, a, caption) {
  sheet(t, note(s, 'warn') + primary(a, caption) + goLink('shut', 'Вернуться'))
}
function partyForm(p = {}) {
  sheet(
    p.name ? (p.kind==='Покупатель' ? 'Данные покупателя' : 'Данные поставщика') : p.kind === 'Покупатель' ? 'Добавить покупателя' : 'Добавить поставщика',
    form(
      'party',
      contactRow(
        inp('name', 'Наименование', p.name, '', 'text', required),
        icon('takeContact', 'UserRoundPlus', 'Из контактов'),
      ) +
        (p.name
          ? ''
          : ['Поставщик', 'Покупатель'].includes(group)
            ? '<input type="hidden" name="kind" value="' + group + '">'
            : sel('kind', 'Тип', ['Поставщик', 'Покупатель'], p.kind)) +
        (p.kind === 'Покупатель' || (!p.name && !['Покупатель','Поставщик'].includes(group))
          ? bindingField(true,p.tariff ?? -1) : '') +
        (p.kind==='Поставщик' && (p.name || group==='Поставщик') ? '' : number('discount', 'Скидка, %', p.discount || 0, 0, 100)) +
        contactRow(
          inp('address', 'Адрес', p.address),
          icon('contactLink:geo', 'MapPin', 'Показать на карте'),
        ) +
        contactRow(
          inp('email', 'Эл. почта', p.email, '', 'email'),
          icon('contactLink:mailto', 'Mail', 'Открыть почту'),
        ) +
        contactRow(
          inp('tel', 'Телефон', p.tel, '', 'tel'),
          icon('contactLink:sms', 'MessageSquare', 'Написать SMS') +
            icon('contactLink:tel', 'Phone', 'Набрать номер') +
            phoneChannels(),
        ) +
        inp('tax', 'ИНН', p.tax) +
        inp('bank', 'Банковские реквизиты', p.bank) +
        inp('note', 'Комментарий', p.note) +
        (route==='partyPick' ? '' : '<label class="line partyHide"><b class="grow">Скрыть</b><input type="checkbox" class="option" name="hidden" ' +
        (p.hidden ? 'checked' : '') +
        '></label>'),
    ),
  )
  $('#partyEdit').partyIndex = db.parties.indexOf(p)
}
function create(k) {
  if (k === 'people') return partyForm({ kind: group === 'Покупатель' ? 'Покупатель' : 'Поставщик' })
  if (k === 'expenses') return expenseForm()
  if (k === 'stock') return storeForm()
  if (k === 'groups' && canEdit()) return go('folder', -1)
  return deny()
}
function doAction(value) {
  const [a, ...args] = value.split(':'),
    s = args.join(':'),
    n = Number(s),
    p = product(part),
    d = findDoc(id)
  if (route === 'editor' && doc) syncDoc()
  if (overlay.open) return
  if (a==='discardBound' && $('dialog .discardBinding')) return shut()
  if (pickPartyAction(a,n)!==false) return
  if (partyJournalAction(a,n)!==false) return
  if (storeAction(a,n)!==false) return
  if (lookupAction(a, n) !== false) return
  if(['invMissing','invOpen','invAll','invPick','invAppend'].includes(a))return inventoryCheck(a,n)
  if(a==='removeRow'&&route==='editor'&&doc?.lines[n])return removeEditorLine(n)
  if(a==='retEdit'&&route==='editor'&&doc?.lines[n])return addLine(doc.lines[n].p,doc.lines[n].sourceDoc)
  if(a==='retSources'&&doc?.returnPool&&!doc.lines.length)return go('returnSources',doc.k==='back'?1:2)
  if(['retItem','retMulti','retFilters','retApply','retField'].includes(a))return poolAction(a,s)
  if (a==='returnAll') return allReturnLines()
  if(a==='returnFrom' && route==='returnSources'){back();return startReturn(findDoc(n))}
  if(a==='directReturn' && route==='returnSources'){delete doc.returnPool;return back()}
  if (['payment','payEdit','payRemove','payOptions','payHistory'].includes(a)) return paymentDialog(d,a,n)
  if (['arcCheck','arcSave','arcPhotos','arcLoad','arcReadPhotos','arcApply'].includes(a)) return stockArchiveAction(a)
  if (a==='askReset')return resetScreen(s)
  if (a==='runReset' && s==='numbers')return runReset(s)
  if (a.startsWith('look')) return appearanceAction(a,s,n)
  if (a.startsWith('folder')) return folderActions(a,s)
  if (a.startsWith('picG')) return galleryAction(a,n)
  if (a.startsWith('xl')) return xlAction(a, s, n)
  if (a.startsWith('lesson')) return lessonAction(a, n)
  if (['pinTime', 'pinEdit', 'pinRemove'].includes(a)) return pinSetup(a)
  if (a === 'contactChannels') return showContactChannels()
  if (a === 'quickContact' && inPartyList())return contactLink(args[0],Number(args[1]))
  if (a === 'contactLink') return contactLink(s)
  if (a === 'takeContact') return takeContact()
  if (a === 'expandKit') return expandKit(s)
  if (a === 'currencyPrefs') return currencyPrefs()
  if (a === 'defaultPaid') return paymentDefaultSheet()
  if (a === 'priceRule') return priceRules()
  if (plAction(a, s, n) !== false) return
  if (pfFormAction(a, s, n) !== false) return
  if (workAction(a, s, n) !== false) return
  if (addressAction(a, s, n) !== false) return
  if (directoryAction(a, n) !== false || kitAction(a, n) !== false) return
  if (terminalAction(a, s, n, d) !== false) return
  if (nestedAction(a, n) !== false) return
  if (
    [
      'density',
      'slot',
      'placeSlot',
      'keepBoard',
      'defaultBoard',
      'applyBoard',
      'actions',
      'movement',
      'where',
      'regroup',
      'shelve',
      'archiveok',
      'restoreitem',
      'archived',
      'fields',
      'pinReport',
      'batchmode',
    ].includes(a)
  )
    return runAction(a, s, n)
  switch (a) {
    case 'quantityPrefs': return quantitySheet()
    case 'scannerOption':
      return readerChoice(s)
    case 'setScanner':
      return setReader(s)
    case 'drawer':
      return warehouseMenu()
    case 'suppliers':
    case 'buyers':
      if (!admin()) return deny()
      go('people')
      group = a === 'suppliers' ? 'Поставщик' : 'Покупатель'
      return refresh()
    case 'support':
    case 'guide':
      return warehouseHelp(a)
    case 'calc':
      return calculator()
    case 'typeProduct':
      shut()
      return $('main [name=code]')?.focus()
    case 'readProduct':
      if (pref.mode === 'Внешний сканер') return wireCard()
      return camera(true)
    case 'properties':
      doc.folded = !doc.folded
      return refresh()
    case 'shut':
      return dismissLayer()
    case 'back':
      if (route === 'prices' && id && !$('dialog').open) {
        if (query) return lookupAction('lookupClear', 0)
        if (group !== 'Все') return enterRateFolder(db.groups.indexOf(folderData(group)?.parent))
      }
      if (route === 'folder') return confirmSheet('Закрыть без сохранения?', 'Изменения группы не сохранятся.', 'leaveFolder', 'Закрыть')
      if (route === 'editor' && doc?.lines.length)
        return sheet(
          'Выйти из документа?',
          primary('draft', 'Сохранить в черновики', 'FileText') +
            btn('discardChanges', 'Выйти без сохранения') +
            goLink('shut', 'Продолжить работу'),
        )
      if (route === 'editor') doc = null
      return back()
    case 'leaveFolder':
      if (route==='folder') { shut(); return back() }
      return
    case 'discardChanges':
      if (route === 'editor') {
        if (['docs', 'orders'].includes(trail.at(-1)?.route)) {
          shut()
          doc = null
          return back()
        }
        return root('docs')
      }
      return
    case 'root':
      if (route === 'editor' && doc?.lines.length) return doAction('back')
      selecting = false
      view = 'all'
      return root(s)
    case 'reset':
      return confirmSheet(
        'Сбросить макет?',
        'Все учебные операции будут заменены исходными примерами. Рабочие данные CRM не затрагиваются.',
        'resetok',
        'Сбросить',
      )
    case 'resetok':
      db = seed()
      pref = db.settings
      return window.demo('home', role)
    case 'loginas':
      parent.postMessage({ role: n }, '*')
      return window.demo('home', n)
    case 'profile':
      return sheet(
        user(),
        card(
          row('login', 'Сменить аккаунт', roleName(), 'UserRound') +
            row('setup', 'Настройки', '', 'Settings') +
            row('online', db.offline ? 'Вернуть связь' : 'Смоделировать потерю связи', '', 'WifiOff'),
        ),
      )
    case 'online':
      db.offline = !db.offline
      save()
      return refresh()
    case 'locations':
      return locationPicker()
    case 'wh':
      if (n === -1 && !admin()) return deny()
      if (aggregate() ? n === -1 : db.wh === n) return shut()
      if (doc || (!admin() && db.cart.length))
        return fail('Сначала завершите операцию или очистите набор на текущем складе.')
      allStores = n === -1
      if (!allStores) db.wh = n
      save()
      return ['catalog', 'docs', 'orders', 'reportHub', 'expenses','partyDocs','people'].includes(route) ? refresh() : root()
    case 'scan':
    case 'docscan':
      scanMode = route === 'prices' && id ? 'rate' :
        (route === 'scan' && scanMode === 'doc') ||
        a === 'docscan' ||
        route === 'choose' ||
        route === 'editor'
          ? 'doc'
          : ''
      go('scan')
      if (scanMode === 'doc' && doc?.k !== 'count' && !pref['asked' + role]) return chooseBatch()
      if (scanMode === 'doc' && doc?.k !== 'count') batch = true
      return useReader()
    case 'camera':
      return camera()
    case 'torch': {
      let t = stream?.getVideoTracks()[0]
      if (!t?.getCapabilities?.().torch) return toast('Фонарь доступен на телефоне с активной камерой')
      return t
        .applyConstraints({ advanced: [{ torch: !t.getSettings().torch }] })
        .catch(() => toast('Фонарик не поддерживается'))
    }
    case 'wireKeyboard':
      return wireKeyboard()
    case 'selectScan':
      return selectScanned(n)
    case 'manual':
      return manual()
    case 'mic':
      return lookupSpeech()
    case 'batch':
      return beginBatch()
    case 'example':
      return scanned('4627102211058')
    case 'sample':
      return scanned(product(n).code)
    case 'unknown':
      return unknown()
    case 'register':
      codeFor = s
      return go('edit', -1)
    case 'part':
      if (route === 'catalog' && canEdit() && !product(n)?.equipment) return go('edit', n)
      scanMode = ''
      return pick(n)
    case 'minus':
    case 'plus':
      $('#qty').value = Math.max(0, roundQty((qty || 0) + (a === 'plus' ? 1 : -1)))
      return checkQty()
    case 'add':
      if (!enteredQty(p, qty) || qty > available(p)) return checkQty()
      putCart(p, qty)
      if (batch && route === 'scan') {
        refresh()
        return toast('В наборе · ' + p.name)
      }
      return go('basket')
    case 'editqty':
      return changeQty(n)
    case 'remove':
      db.cart = db.cart.filter((l) => l.p !== part)
      if (!db.cart.length) clearCart()
      save()
      return refresh()
    case 'setqty':
      if (!enteredQty(p, qty) || qty > stock(p)) return checkQty()
      Object.assign(
        db.cart.find((l) => l.p === part),
        { q: qty, demoConflict: false },
      )
      save()
      return refresh()
    case 'job':
      return chooseJob()
    case 'jobset':
      db.job = jobs[n]
      save()
      return refresh()
    case 'memo':
      return sheet('Комментарий', form('memo', inp('memo', 'К выдаче', db.memo, 'Например, замена свечи')))
    case 'review':
      return db.job ? go('review') : chooseJob()
    case 'issue':
      return confirmIssue()
    case 'resolve':
      return changeQty(db.cart.find((l) => l.q > stock(product(l.p))).p)
    case 'clear':
      return confirmSheet(
        'Очистить набор?',
        'Остатки сохранятся. Выдача не будет создана.',
        'clearok',
        'Очистить',
      )
    case 'clearok':
      clearCart()
      return root()
    case 'grid':
      pref.grid = !pref.grid
      save()
      return refresh()
    case 'catalogView':
    case 'filters':
      return sheet(
        'Вид каталога',
        form(
          'filter',
          sel(
            'group',
            'Группа',
            [
              'Все',
              ...goodsGroups(),
            ],
            group,
          ) +
            sel(
              'sort',
              'Сортировка',
              [
                ['name', 'По названию'],
                ['qty', 'Сначала мало'],
                ['new', 'Сначала новые'],
              ],
              sort,
            ) +
            sel(
              'view',
              'Показать',
              [
                ['all', 'Все'],
                ['low', 'Ниже минимума'],
                ['empty', 'Нет на складе'],
                ['expiry', 'Истекает срок'],
                ...(admin() ? [['fav', 'Избранное']] : []),
              ],
              view,
            ),
          'Применить',
        ),
      )
    case 'resetfilter':
      if (['catalog','choose'].includes(route)) {
        delete pref[lookupKey()]
        save()
      }
      view = 'all'
      group = 'Все'
      query = ''
      return refresh()
    case 'group':
      group = s
      return refresh()
    case 'cat':
      go(safeCat(n))
      group = db.groups[n]
      return refresh()
    case 'star':
      pref.stars = pref.stars.includes(id) ? pref.stars.filter((v) => v !== id) : [...pref.stars, id]
      save()
      refresh()
      return toast(pref.stars.includes(id) ? 'В избранном' : 'Убрано из избранного')
    case 'edit':
      codeFor = ''
      return go('edit', s ? n : -1)
    case 'codeOptions':
      if (!canEdit()) return deny()
      return sheet(
        'Штрихкод',
        form(
          'codePolicy',
          (dir() ? '<label class="line"><span class="grow"><b>Уникальные штрихкоды</b><small>Запретить один код у разных товаров</small></span>' +
            '<input type="checkbox" class="option" name="unique" ' + (pref.uniqueBarcodes !== false ? 'checked' : '') + '></label>' : '') +
          sel(
            'codeLength',
            'Генератор кода',
            [
              ['12', '12 цифр'],
              ['16', '16 букв и цифр'],
            ],
            pref.codeLength || '12',
          ),
        ),
      )
    case 'gen':
      $('input[name=code]').value = nextProductCode()
      return
    case 'multi':
      checked.clear()
      selecting = !selecting
      return refresh()
    case 'mark':
      checked.has(n) ? checked.delete(n) : checked.add(n)
      return refresh()
    case 'bulk':
      if (!checked.size) return toast('Выберите товары')
      return sheet(
        'Выбрано · ' + checked.size,
        card(
          row('bulklab', 'Этикетки', '', 'Barcode') +
            row('bulkcat', 'Перенести в группу', '', 'Folder') +
            (cashVisible('sale') ? row('bulkprice', 'Изменить цену продажи', '', 'Tags') : ''),
        ),
      )
    case 'bulklab':
      labels = [...checked]
      selecting = false
      return go('labels')
    case 'bulkcat':
    case 'bulkprice':
      return sheet(
        'Выбрано · ' + checked.size,
        form(
          'bulk',
          a === 'bulkcat'
            ? sel(
                'cat',
                'Группа',
                goodsGroups(),
              )
            : number('sell', currencyLabel('Цена за единицу')),
        ),
      )
    default:
      return manage(a, s, n, d)
  }
}
const safeCat = (n) => (db.groups[n] === 'Экипировка' ? 'equip' : 'catalog')

function manage(a, s, n, d) {
  switch (a) {
    case 'doc':
    case 'who':
      return go(a, n)
    case 'create':
      return create(s)
    case 'editwho':
      return partyForm(db.parties[id])
    case 'operations':
      return selectOp()
    case 'partop':
      return sheet(
        'Операция с товаром',
        card(
          (permit('kit') ? row('composition:' + id, 'Состав комплекта', '', 'Boxes') : '') +
            ops()
              .map((k) => row('with:' + k, types[k][0], '', types[k][1]))
              .join(''),
        ),
      )
    case 'with':
      return newDoc(s, id)
    case 'neworder':
      return sheet(
        'Заказ',
        card(
          ops()
            .filter(order)
            .map((k) => row('new:' + k, types[k][0], '', types[k][1]))
            .join(''),
        ),
      )
    case 'new':
      if (s === 'kit') return chooseKit()
      if (sourceKind(s) && permit(s)) {
        if(aggregate())return chooseWarehouse(s,()=>doAction('new:'+s))
        newDoc(s)
        doc.returnPool=true
        doc.folded=true
        returnField=0
        returnExact=false
        return refresh()
      }
      return newDoc(s)
    case 'additems':
      returnMark=null
      return go(doc?.returnPool?'returnPool':doc?.origin ? 'returnItems':'choose')
    case 'editor':
      return back()
    case 'line':
      return addLine(n)
    case 'delline':
      return removeEditorLine(doc.lines.findIndex(l=>originLine(doc,l,returnOrigin,part)))
    case 'countall':
      if(doc?.k!=='count'||!permit('count'))return deny()
      for (let p of active())
        if (!doc.lines.some((l) => l.p === p.id))
          doc.lines.push({ p: p.id, before: stock(p), q: stock(p), price: 0, buy: p.buy })
      return refresh()
    case 'restock':
      newDoc('order')
      doc.lines = low().map((p) => ({ p: p.id, q: roundQty(p.min - stock(p)), price: p.buy, buy: p.buy }))
      return refresh()
    case 'paynone':
    case 'payall':
      return setPaidMode(a==='payall')
    case 'verify':
      return verify()
    case 'post':
      return post()
    case 'resume':
      doc = structuredClone(db.drafts.find((x) => x.temp === n))
      return go('editor')
    case 'draft':
      if(!checkNumber())return
      stampDocument(doc)
      doc.temp ??= Date.now()
      db.drafts = [structuredClone(doc), ...(db.drafts || []).filter((x) => x.temp !== doc.temp)]
      record('Черновик · ' + types[doc.k][0])
      return root('docs')
    case 'discard':
      return confirmSheet(
        'Отменить ввод?',
        'Новые изменения не сохранятся.',
        'discardChanges',
        'Отменить ввод',
      )
    case 'docTools':
      if (!admin() || !d) return deny()
      return sheet(
        docLabel(d),
        card(
          row('print', 'Печать', '', 'Printer') +
            (d.k === 'kit' && !d.cancel && d.wh === db.wh && !aggregate() && permit('kit')
              ? row('kitRepeat', 'Повторить сборку', 'Проверить состав и количество', 'Boxes')
              : '') +
            (canFiles() ? row('exportLines', 'Экспорт', '', 'Download') : '') +
            (['inc', 'sale', 'quote', 'order'].includes(d.k) && !d.opening && permit(d.k) && !d.cancel
              ? row('cloneDoc', 'Создать копию', '', 'Copy')
              : ''),
        ),
      )
    case 'exportLines':
      if (!canFiles() || !d) return deny()
      return sheet(
        'Формат файла',
        card(
          row('saveLines:xlsx', 'Excel (.xlsx)', '', 'FileSpreadsheet') +
            row('saveLines:csv', 'CSV (.csv)', '', 'FileText'),
        ),
      )
    case 'saveLines':
      if (!canFiles() || !d) return deny()
      return saveLines(d, s)
    case 'cloneDoc':
      if (!d || d.opening || !permit(d.k) || d.cancel || !['inc', 'sale', 'order', 'quote'].includes(d.k)) return deny()
      if (!sourceWarehouse(d)) return
      newDoc(d.k)
      Object.assign(doc, {
        party: d.party,
        discount: d.discount || 0,
        ...sourcePricing(d),
        lines: d.lines.map((l) => ({ p: l.p, q: l.q, price: l.price, manualPrice:!!l.manualPrice, buy: product(l.p).buy, ...documentLineFields(d, l) })),
        note: 'Копия документа ' + docNumber(d),
        fullPayment:false,
        paid: 0,
        ref: '',
      })
      return refresh()
    case 'return':
      return startReturn(d)
    case 'convert': {
      if (d.opening) return deny()
      const k = d.k === 'order' ? 'inc' : 'sale'
      if (!permit(k)) return deny()
      let ls = d.lines.map((l) => {
        const copy = { ...l, q: remaining(d, l) }
        for (const x of db.columns || []) if (x.scope === 'docs') delete copy[x.id]
        return Object.assign(copy, documentLineFields(d, l, k))
      }).filter((l) => l.q > 0)
      if (!ls.length) return toast('Все позиции уже возвращены')
      if (!sourceWarehouse(d)) return
      newDoc(k)
      Object.assign(doc, {
        lines: ls,
        party: d.party,
        discount: d.discount,
        note: 'По документу ' + docNumber(d),
        ...sourcePricing(d),
        source: d.id,
      })
      return refresh()
    }
    case 'undo':
      if (!dir()) return deny()
      return sheet(
        'Отмена · ' + docNumber(d),
        note(
          order(d.k)
            ? 'Заказ будет отменён.'
            : 'Остатки пересчитаются. Запись об отмене останется в журнале.',
          'warn',
        ) + form('undo', inp('why', 'Причина', '', '', 'text', required), 'Подтвердить отмену'),
      )
    case 'period':
      if (s === 'custom')
        return sheet(
          'Период',
          form(
            'period',
            inp('start', 'С', start, '', 'date', 'required') +
              inp('end', 'По', end, '', 'date', `max="${day()}" required`),
            'Применить',
          ),
        )
      period = s
      start =
        s === 'month'
          ? day().slice(0, 7) + '-01'
          : s === 'year'
            ? day().slice(0, 4) + '-01-01'
            : s === 'all'
              ? '0001-01-01'
              : day(1 - n)
      end = day()
      return refresh()
    case 'reportGroup':
      return sheet(
        'Группа',
        card(
          ['Все', ...db.groups.filter((c) => c !== 'Экипировка')]
            .map((g) => row('group:' + g, esc(folderPath(g)), '', 'Folder', group === g ? I('Check') : ''))
            .join(''),
        ),
      )
    case 'chooseReport':
      return sheet(
        'Какой отчёт открыть?',
        card(
          Object.entries(reportNames)
            .filter(([k]) =>
              k === 'vendors'
                ? canCost()
                : ['clients', 'items', 'daily', 'monthly'].includes(k)
                  ? cashVisible('sale')
                  : k === 'profits'
                    ? canCost() && cashVisible('sale')
                    : k === 'sales'
                      ? cashVisible('sale')
                      : k !== 'spend' || canCost(),
            )
            .sort(([a], [b]) => Number(!!pref['pin' + role + b]) - Number(!!pref['pin' + role + a]))
            .map(
              ([k, t]) =>
                '<div class="reportPick">' +
                row(
                  'report:' + k,
                  t,
                  '',
                  k === 'daily' || k === 'monthly' ? 'CalendarDays' : 'ChartColumn',
                  report === k ? I('Check') : '',
                ) +
                btn(
                  'pinReport:' + k,
                  '',
                  'Star',
                  'icbtn ' + (pref['pin' + role + k] ? 'pinned' : ''),
                  pref['pin' + role + k] ? 'Открепить отчёт' : 'Закрепить отчёт',
                ) +
                '</div>',
            )
            .join(''),
        ),
      )
    case 'report':
      if (s === 'profits') return askReport(s)
      report = s
      if (route === 'reportHub') return go('reports')
      return refresh()
    case 'quick':
      return layoutPanel()
    case 'periodSettings':
      return generalStock()
    case 'imageSize':
      return photoSize()
    case 'restoreTips':
      if (!dir()) return deny()
      resetWarehouseTips()
      delete pref.hideFieldSetup
      delete pref['asked' + role]
      save()
      return sheet('Подсказки включены', note('Подсказки появятся в товарах, документах, заказах и списке контрагентов.') + primary('periodSettings','Понятно','Check'), 'generalChild')
    case 'adjustPicture':
      return preparePhoto()
    case 'applyPicture':
      return acceptPicture()
    case 'removePicture':
      return acceptPicture(true)
    case 'rotatePicture': {
      const f = draftImage.frame
      if (f) draftImage.frame = { x: Math.max(0, 1 - f.y - f.h), y: f.x, w: f.h, h: f.w }
      draftImage.angle = (draftImage.angle + (!!draftImage.flip === !!draftImage.flipY ? 1 : 3)) % 4
      return renderPicture()
    }
    case 'squarePicture':
      draftImage.square = !draftImage.square
      draftImage.frame = null
      return renderPicture()
    case 'presetField':
      return newFieldTemplate(n)
    case 'columns':
      return columnsMenu(s)
    case 'archivedFields':
      return archiveFields(s)
    case 'archiveField':
    case 'restoreField':
    case 'askArchive':
      return archiveField(s, a)
    case 'column':
      return columnEditor(s)
    case 'customNames':
      if (!dir()) return deny()
      return sheet(
        'Дополнительные поля',
        card(
          row('columns:goods', 'Поля товаров', '', 'Package') +
            row('columns:docs', 'Доп. поля в документах', '', 'FileText'),
        ) +
          form(
            'config',
            inp('field', 'Поле товара', pref.field, '', 'text', required) +
              inp('docField', 'Поле документа', pref.docField, '', 'text', required),
          ),
      )
    case 'config':
      if (!dir()) return deny()
      return sheet(
        'Мои реквизиты',
        form(
          'config',
          inp('company', 'Название организации', pref.company, '', 'text', required) + contactFields(pref),
        ),
      )
    case 'copySchedule':
      if (!dir()) return deny()
      return copySchedule()
    case 'snapshot':
    case 'snapshotInfo':
    case 'exportCopy':
    case 'eraseCopy':
    case 'eraseOk':
    case 'restore':
    case 'restoreok':
      return copyAction(a, n)
    case 'export':
      return download(s)
    case 'import':
      return applyExchange()
    case 'label':
      labels = [n]
      return go('labels')
    case 'previewlabels': {
      let copies = +$('[name=copies]').value,
        price = $('[name=format]').value === 'Ценник'
      if (!labels.length || copies < 1 || copies > 30 || !Number.isInteger(copies))
        return fail('Выберите товары и укажите от 1 до 30 копий.')
      printBody = labels
        .map((i) => {
          let p = product(i)
          return `<div class="ticket"><b>${esc(p.name)}</b>${barcode(p.code)}${price && cashVisible('sale') ? money(p.sell) : esc(p.sku)}</div>`.repeat(
            copies,
          )
        })
        .join('')
      return sheet('Предпросмотр', primary('printlabels', 'Печать или PDF', 'Printer') + printBody)
    }
    case 'printlabels':
      return printPage(printBody)
    case 'print':
      if (route === 'prices') return ratePrint()
      if (route === 'doc') return pfSelect(d)
      return printPage(`<h2>${esc(pref.company)}</h2>` + $('#paper').innerHTML)
    case 'share':
      return sheet(
        'Поделиться документом',
        btn('print', 'Печать или PDF', 'Printer') +
          btn('copy', 'Скопировать текст', 'Copy') +
          `<textarea readonly rows="6">${esc($('#paper').innerText)}</textarea>`,
      )
    case 'copy': {
      const el = $('dialog textarea')
      el.select()
      if (document.execCommand('copy')) {
        shut()
        toast('Скопировано')
      }
      return
    }
    default:
      if (extraAction(a, s, n)) return
      return go(a)
  }
}
function remaining(d, l) {
  return roundQty(
    l.q -
      db.docs.filter(x=>!x.cancel).reduce((a,r)=>a+(sourcePart(r,d.id,l.p)?.q||0),0),
  )
}
document.addEventListener('click', (e) => {
  let b = e.target.closest('button[data-a]')
  if (b && !b.disabled) doAction(b.dataset.a)
})
document.addEventListener('focusin', e=>{
  if(e.target.matches('main [name=serial]'))e.target.select()
})
document.addEventListener('submit', (e) => {
  e.preventDefault()
  const formEl = e.target,
    f = Object.fromEntries([...new FormData(formEl)].map(([k, v]) => [k, String(v).trim()])),
    k = formEl.dataset.form
  const d = findDoc(id)
  if ([...formEl.elements].some((x) => x.required && !x.value.trim()))
    return fail('Заполните обязательные поля.')
  if (['pinEdit', 'pinTime', 'pinRemove'].includes(k)) return pinSubmit(k, f, formEl)
  if(k==='defaultPaid')return savePaymentDefault(f.initial)
  if (k==='payment'||k==='payRemove') return submitDocPayment(d,f,k==='payRemove')
  if(k==='stockReset')return runReset(modal.split(':')[1])
  if(k==='lookMode' && catalogModes[+f.mode]){
    pref['catalog'+role+'mode']=+f.mode
    save()
    return appearance(appearanceScroll)
  }
  if(k==='xlImageSize' && canFiles()){
    if(!Number.isInteger(+f.size) || +f.size<32 || +f.size>1200)return fail('Введите от 32 до 1200 пикселей.')
    pref.xlImageSize=+f.size
    save()
    return refresh()
  }
  if (k === 'xlLetter') {
    const value=f.letter.toUpperCase()
    if(!/^[A-Z]{1,2}$/.test(value))return fail('Введите латинскую букву, например A.')
    return xlBind(f.key,[...value].reduce((n,c)=>26*n+c.charCodeAt(0)-64,0)-1)
  }
  if (k === 'addressLetter') {
    const value=f.letter.toUpperCase()
    if (!/^[A-Z]{1,2}$/.test(value)) return fail('Введите латинскую букву, например A.')
    return addressBind([...value].reduce((n,c)=>26*n+c.charCodeAt(0)-64,0)-1)
  }
  if (k === 'xlSkip' && canFiles()) {
    if(!/^\d{1,3}$/.test(f.skip))return fail('Введите от 0 до 999 строк.')
    pref.excelSkip=Number(f.skip)
    save()
    return refresh()
  }
  if (k === 'moneyPrefs') return saveCurrency(formEl)
  if (k === 'priceRule') return savePriceRule(f)
  if (plSubmit(k, f) !== false) return
  if (k === 'pfLine' || k === 'pfEdit') return doAction(k === 'pfLine' ? 'pfKeep' : 'pfSave')
  if (k === 'columnSave') return saveColumn(f)
  if (k === 'copyTiming') return changeCopyTime(f)
  if (k === 'quickStock') return completeQuick(f)
  if (k === 'kitQuantity' || k === 'kitCount') return kitForm(k, f)
  if (terminalForm(k, f, formEl) !== false) return
  switch (k) {
    case 'tag': {
      if (!canEdit() || route !== 'edit') return deny()
      if (f.name.includes(',')) return fail('Введите одну метку без запятых.')
      if (tagPool().some((t) => t.name.toLowerCase() === f.name.toLowerCase()))
        return fail('Такая метка уже есть.')
      ;(db.tags ??= []).push({ name: f.name, color: newTagColor })
      selectedNames.add(f.name)
      save()
      return chooseTags()
    }
    case 'lowInterval':
      if (!Number.isInteger(+f.hours) || +f.hours < 0 || +f.hours > 24)
        return fail('Укажите целое число от 0 до 24.')
      pref.lowHours = +f.hours
      save()
      return minimumSettings()
    case 'wireCard':
      return applyWireCard(f.code)
    case 'manual':
      return scanned(f.code)
    case 'line': {
      const p = product(part),
        old = sourcePart(doc,returnOrigin,part)
      if (
        !((doc.k === 'count' && f.q !== '' && +f.q === 0) || enteredQty(p, +f.q)) ||
        (returnOrigin && +f.q > sourceLimit(doc,part)) ||
        !enoughGoods(doc.k,p,+f.q,doc.wh)
      )
        return fail('Проверьте количество и доступный остаток.')
      if(doc.returnPool)bindReturnBase(findDoc(returnOrigin))
      const l = {
        ...(doc.returnPool?{sourceDoc:returnOrigin}:{}),
        p: part,
        q: +f.q,
        before: stock(p),
        price: Number(
          sourceRow(doc,part)?.price ?? f.price ?? old?.price ?? (partnerType(doc.k) === 'Поставщик' ? p.buy : linePrice(p, doc.tariff)),
        ),
        manualPrice: doc.tariff===-2 ? (f.price==null || +f.price===old?.price ? !!old?.manualPrice : true) :
          f.price != null && +f.price !== linePrice(p, doc.tariff),
        buy: p.buy,
      }
      for (const x of columnList('docs')) {
        if (!x.enabled || !columnAllowed(x, doc.k) || !Object.hasOwn(f, x.id)) continue
        const value = f[x.id].trim()
        if (value !== (doc[x.id] ?? '') || old?.[x.id] !== undefined) l[x.id] = value
      }
      l.changedAt = new Date().toISOString()
      if (old) Object.assign(old, l)
      else doc.lines.push(l)
      refresh()
      return toast('В документе · ' + doc.lines.length + ' поз.')
    }
    case 'memo':
      db.memo = f.memo
      break
    case 'product':
      return storeProduct(f)
    case 'filter':
      delete pref['goodsSort' + role]
      sort = f.sort
      group = f.group
      view = f.view
      break
    case 'bulk':
      if (!canEdit() || (f.cat && !goodsGroups().some(([k])=>k===f.cat)))return deny()
      for (let i of checked) {
        if (f.cat) product(i).cat = f.cat
        else product(i).sell = +f.sell
      }
      record('Изменено товаров · ' + checked.size)
      selecting = false
      checked.clear()
      break
    case 'party': {
      const current = formEl.partyIndex
      if (!admin() || !Number.isInteger(current) || (current!==-1 && !db.parties[current])) return deny()
      const selectingParty = route === 'partyPick'
      if (selectingParty && (!canChooseParty() || (f.kind || db.parties[current]?.kind) !== partnerType(doc.k))) return deny()
      const kind = f.kind || db.parties[current]?.kind
      if (db.parties.some((p,i) => i !== current && p.kind === kind && p.name.trim().toLowerCase() === f.name.toLowerCase()))
        return duplicateParty(formEl)
      f.hidden = f.hidden === 'on'
      if (selectingParty && f.hidden) return fail('Скрытого контрагента нельзя выбрать в документе.')
      if (current !== -1 && f.hidden && !db.parties[current].hidden && contactActive(current))
        return fail('Сначала уберите контрагента из документа.')
      delete f.binding
      const saved = commitBinding(formEl, index => {
        const party = current!==-1 ? db.parties[current] : {}
        Object.assign(party, f, { discount: +(f.discount ?? party.discount ?? 0) })
        if (index!==undefined && party.kind==='Покупатель') {
          if (index<0) delete party.tariff
          else party.tariff=index
        }
        if (current===-1) db.parties.push(party)
        if (route==='people') {
          if(current===-1 || !partyKeys.some(k=>String(party[k]||'').toLowerCase().includes(query.trim().toLowerCase()))) query=''
          if (!f.hidden) pref['people' + role + 'archive']=false
          if(group!=='Все')group=party.kind
        }
        return 'Контрагент · '+f.name
      })
      if (saved && selectingParty && current === -1) return chooseParty(db.parties.length - 1)
      return saved
    }
    case 'unit':
      return saveUnit(f)
    case 'storeInfo':
      return updateStore(f,formEl)
    case 'expenses': {
      if (!canCost()) return deny()
      if (+f.amount <= 0 || round(+f.amount) !== +f.amount)
        return fail('Введите сумму больше нуля с точностью до копейки.')
      if (pref.closed && f.date <= pref.closed) return fail('Этот период уже закрыт директором.')
      if (billLoading) return fail('Дождитесь загрузки вложений.')
      const wh = Number(f.wh)
      if (!db.places[wh] || db.placeInfo?.[wh]?.hidden) return fail('Выберите действующий склад.')
      if (!f.name || !expenseKinds().includes(f.cat) || !f.date || f.date > day())
        return fail('Проверьте название, категорию и дату.')
      db.expenses.unshift({ ...f, wh, amount: +f.amount, attachments: billFiles.slice() })
      record('Затраты · ' + esc(db.places[wh]) + ' · ' + money(f.amount))
      group = 'Все'
      if (wh !== db.wh) {
        refresh()
        return toast('Сохранено · ' + db.places[wh])
      }
      break
    }
    case 'undo':
      if (!d || route !== 'doc') return deny()
      return cancelStockDocuments([d.id],[],f.why,false)
    case 'batchRemove':
      return removeJournalSelection(f.why)
    case 'period':
      if (f.start > f.end) return fail('Дата начала позже даты окончания.')
      period = 'custom'
      start = f.start
      end = f.end
      break

    case 'photoSize':
      if (!dir()) return deny()
      if (!/^\d+$/.test(f.size) || +f.size < 128 || +f.size > 2048)
        return fail('Укажите от 128 до 2048 пикселей.')
      pref.pictureSize = +f.size
      save()
      return generalStock()
    case 'lockDate':
      if (!dir() || !f.date || f.date > day()) return fail('Проверьте дату закрытия.')
      closeThrough(f.date)
      return generalStock()
    case 'codePolicy':
      if (!canEdit() || !['12','16'].includes(f.codeLength)) return deny()
      pref.codeLength = f.codeLength
      if (dir()) pref.uniqueBarcodes = f.unique === 'on'
      save()
      shut()
      return
    case 'config':
      if (!dir()) return deny()
      Object.assign(pref, f)
      break
    default:
      return extraForm(k, f)
  }
  save()
  refresh()
})
document.addEventListener('input', (e) => {
  let t = e.target
  if (t.closest('#partyEdit') && ['name','kind'].includes(t.name)) clearPartyError(t.form)
  if (t.id === 'qty') checkQty()
  if (t.closest('[data-form="line"]')) calcLine()
  if (route === 'editor' && t.closest('main')) {
    if(t.name==='paid') doc.fullPayment=false
    if(t.name==='serial'){
      if(t.value.trim()===String(upcomingNumber(doc.k)).padStart(6,'0'))delete doc.customNo
      else doc.customNo=t.value.trim()
      const issue=serialIssue(doc)
      const error=$('#serialError')
      error.textContent=issue
      error.hidden=!issue
      t.setAttribute('aria-invalid',String(!!issue))
    }
    if (t.name === 'tariff') return changeDocumentRate(+t.value)
    if (t.name === 'party') return applyPartyInput(t)
    syncDoc()
  }
  if (t.id === 'search') {
    query = t.value
    if (route === 'docs' || route === 'orders') journalScroll.clear()
    if (route === 'prices' && id) return updateRateRows()
    if ($('#retList'))return drawPool()
    if ($('#returnMatches'))return drawReturnRows()
    if ($('#results')) {
      if ($('.folderTrail')) $('.folderTrail').hidden = lookupScope() === 'Все'
      if ($('#folders')) $('#folders').innerHTML = folderList()
      if ($('.lookupBar')) $('.body').scrollTop = 0
      $('#results').innerHTML = results()
      if ($('#goodsTotal')) $('#goodsTotal').textContent = goodsTotal()
    } else {
      let x = t.selectionStart
      refresh()
      $('#search').focus()
      $('#search').setSelectionRange(x, x)
    }
  }
})
document.addEventListener('keydown', (e) => {
  if (e.target.name === 'code' && e.target.closest('.itemEdit') && e.key === 'Enter') {
    e.preventDefault()
    return
  }
  if (e.target.id === 'qty' && e.key === 'Enter') {
    e.preventDefault()
    $('dialog .primary').click()
  }
  if (
    e.target.name === 'code' &&
    modal === '' &&
    e.target.closest('[data-form="manual"]') &&
    e.key === (pref.suffix || 'Enter') &&
    e.target.value
  ) {
    e.preventDefault()
    e.target.form.requestSubmit()
  }
})
document.addEventListener('change', async (e) => {
  const t = e.target,
    k = t.dataset.tog,
    v = t.checked
  if (t.id === 'qtyDigits' && canEdit()) {
    if(!Number.isInteger(+t.value)||+t.value<0||+t.value>10)return
    pref.qtyDigits = Number(t.value)
    if($('#qtySample'))$('#qtySample').textContent=qtySample()
    return save()
  }
  if (k) {
    if(k==='negativeSale'){
      if(!dir() || modal!=='quantity')return deny()
      pref.negativeSale=v
      return record('Отрицательный остаток при продаже · '+(v?'разрешён':'запрещён'))
    }
    if (k === 'uniqueGroups' && !dir()) return deny()
    if (k === 'periodActive') return changeLock(t)
    if (k.startsWith('decode_') && !v && !$('dialog [data-tog^="decode_"]:checked')) {
      t.checked = true
      return fail('Оставьте хотя бы один формат штрихкода.')
    }
    if (k.startsWith('decode_') && $('dialog .error')) $('dialog .error').textContent = ''
    if (k === 'auto' + role) pref['asked' + role] = true
    if (k === 'grid') pref['catalog' + role + 'mode'] = v ? 2 : 0
    if (k.startsWith('show_')) {
      pref[k] = v
      updateFieldVisibility()
      save()
      return
    }
    if (k.startsWith('label')) {
      let i = Number(k.slice(5))
      labels = v ? [...new Set([...labels, i])] : labels.filter((x) => x !== i)
      return
    }
    pref[k] = v
    if (route === 'rights')
      record('Права · ' + t.getAttribute('aria-label') + ' · ' + (v ? 'разрешено' : 'запрещено'))
    save()
    return
  }
  if (t.id === 'closeUntil') {
    if (!t.value || t.value > day()) {
      t.value = pref.closed
      return fail('Проверьте дату закрытия.')
    }
    $('dialog .error').textContent = ''
    return closeThrough(t.value)
  }
  const file = t.files?.[0]
  if (!file) return
  if (['image', 'snap'].includes(t.id)) {
    t.value = ''
    return preparePhoto(file)
  }
  if (t.id === 'attachment') {
    if (file.size > 700000 || !file.type.startsWith('image/')) return fail('Выберите фото до 700 КБ.')
    const reader = new FileReader()
    reader.onload = () => {
      if (t.isConnected && doc) {
        doc.photo = reader.result
        refresh()
      }
    }
    reader.readAsDataURL(file)
  }
  if(t.id==='arcInput'||t.id==='arcImageInput')return readArchive(t)
  if (t.id === 'xlsx') return loadExchange(t)
})
window.demo = (key, r = 0) => {
  allStores = false
  resetTerminal()
  if (key === 'comparison' && window.frameElement?.hasAttribute('data-comparison')) {
    role = r
    // У сравнения собственный набор данных. Количество меняется штатными действиями.
    db = seed()
    pref = db.settings
    const receipt = db.docs.find((d) => d.k === 'inc')
    receipt.lines = [{ p: 0, q: 12, price: 0, buy: 0 }]
    receipt.paid = receipt.total = 0
    db.docs = [receipt]
    db.items[0].stock = [12, 0]
    db.items[0].alt = '2000000000015'
    db.places[0] = 'Основной склад'
    if (r === 2 || window.frameElement.dataset.comparison === 'home10')
      db.items.slice(1).forEach((p) => {
        p.hidden = true
      })
    if (r === 2) {
      newDoc('sale')
      db.drafts = [{ ...doc, temp: 1 }]
      doc = null
    }
    return
  }
  if (key === 'reset') return doAction('reset')
  role = r
  view = 'all'
  selecting = false
  batch = false
  report = 'turn'
  db.offline = false
  labels = []
  codeFor = ''
  modeChart = false
  if (db.cart.some((l) => l.demoConflict)) db.cart = db.cart.filter((l) => !l.demoConflict)
  root()
  book=null
  if (key === 'lesson' && dir()) return startLesson()
  if (/^intro[0-3]$/.test(key) && admin()) return go('intro',Number(key.slice(-1)))
  if (key === 'home') return
  if (['plChoose', 'plTable', 'plFields', 'plChart', 'plGraphRules', 'plMonth'].includes(key)) {
    if (!plAllowed()) return restricted()
    go('reportHub')
    if (key === 'plChoose') return askReport('profits')
    report = 'profits'
    modeChart = key === 'plChart' || key === 'plGraphRules'
    go('reports')
    if (key === 'plFields' || key === 'plGraphRules') return doAction('plOptions')
    if (key === 'plMonth') return doAction('plMonth:' + new Date().getMonth())
    return
  }
  if (
    dir() &&
    window.frameElement?.hasAttribute('data-comparison') &&
    ['kitShortList', 'kitBreakdown'].includes(key)
  ) {
    workshopScene(key === 'kitShortList' ? 'kitBlocked' : 'kitReady')
    if (key === 'kitShortList') return doAction('kitDeficit')
    doAction('kitConfirm')
    return doAction('kitCosts')
  }
  if (dir() && key === 'secureStock') {
    go('setup')
    generalStock()
    return pinSetup('pinEdit')
  }
  if (dir() && key === 'retailPrice') {
    go('prices')
    return priceRules()
  }
  if (dir() && key === 'journalTypes') {
    go('docs')
    return doAction('filterMenu')
  }
  if (dir() && key === 'stockPhotoSize') {
    go('setup')
    return photoSize()
  }
  if (window.frameElement?.hasAttribute('data-comparison') && readerScene(key)) return
  if (dir() && ['docFields', 'ownProductField', 'ownDocField'].includes(key)) {
    go('setup')
    if (key === 'docFields') return columnsMenu('docs')
    return columnEditor(key === 'ownProductField' ? 'goods' : 'docs')
  }
  if (dir() && key === 'fieldTemplates') {
    go('setup')
    return columnsMenu('goods')
  }
  if (
    dir() &&
    ['rateDesk', 'priceSource'].includes(key) &&
    window.frameElement?.hasAttribute('data-comparison')
  ) {
    db.rates = [
      { name: 'Мастерская', values: Object.fromEntries(active().map((p) => [p.id, round(p.sell * 0.9)])) },
    ]
    db.storeTariffs = { [db.wh]: 1 }
    priceKey = 1
    go('prices')
    openRate(1)
    if (key === 'priceSource') doAction('addprice')
    return
  }
  if (dir() && window.frameElement?.hasAttribute('data-comparison') && (partyScene(key) || pickerScene(key) || contactScene(key) || filePreviewScene(key))) return
  if (dir() && window.frameElement?.hasAttribute('data-comparison') &&
    ['priceBuyer','priceStoreEdit','priceClose','storeSwipe','storeGuard'].includes(key)) {
    if (key.startsWith('price')) {
      db.rates = [{ name: 'Мастерская', values: Object.fromEntries(active().map(p => [p.id, round(p.sell * 0.9)])) }]
      if (key === 'priceBuyer') {
        doAction('buyers')
        return create('people')
      }
      db.storeTariffs = { [db.wh]: 1 }
    }
    go('stock')
    if (key === 'storeSwipe') return reveal($('[data-store="0"]'))
    if (key === 'storeGuard') return doAction('storeRemove:0')
    if (key === 'priceStoreEdit') return storeForm(db.wh)
    storeForm()
    $('dialog [name=name]').value = 'Запасной'
    return dismissLayer()
  }
  if (dir() && ['kitSteps', 'kitTree', 'kitTogether', 'kitResult'].includes(key)) {
    const parent = {
      ...product(0),
      id: db.items.length,
      name: 'Комплект ТО · Yamaha Jog',
      sku: 'KIT-JOG',
      code: '',
      stock: db.places.map(() => 0),
      img: null,
      unit: 'компл.',
    }
    db.items.push(parent)
    go('docs')
    const child = {
      ...parent,
      id: db.items.length,
      name: 'Набор свечей',
      sku: 'KIT-2',
      stock: db.places.map(() => 0),
      kit: [{ p: 0, q: 2 }],
    }
    db.items.push(child)
    parent.kit = [
      { p: child.id, q: 1 },
      { p: 4, q: 1 },
    ]
    openComposition(parent.id)
    kitCount = 2
    kitAction('kitBuild')
    doAction('kitDeficit')
    if (key === 'kitTree') doAction('kitTree')
    if (key === 'kitTogether' || key === 'kitResult') doAction('kitTogether')
    if (key === 'kitResult' && window.frameElement?.hasAttribute('data-comparison')) {
      doAction('kitConfirm')
      const details = $('.kitSnapshot')
      if (details) {
        details.open = true
        $('#toast').textContent = ''
        details.scrollIntoView({block:'center'})
      }
    }
    return
  }
  if (dir() && ['listValues', 'optionColor'].includes(key)) {
    go('setup')
    columnEditor('goods')
    const f = $('dialog form')
    f.elements.name.value = 'Цвет'
    f.elements.kind.value = 'Список значений'
    f.elements.kind.dispatchEvent(new Event('change', { bubbles: true }))
    ;['Чёрный', 'Синий', 'Серебристый'].forEach((value, i) => {
      if (i) $('#addOption').click()
      $('#fieldOptions').lastElementChild.querySelector('input').value = value
    })
    f.elements.name.focus({ preventScroll: true })
    $('dialog').scrollTop = 0
    if (key === 'optionColor') {
      const buttons = Array.from(document.querySelectorAll('#fieldOptions .colorPick'))
      for (let i = 0; i < 3; i++) {
        buttons[i].click()
        document.querySelector('[data-swatch="' + ['#1F2937', '#245BF5', '#CAD2DE'][i] + '"]').click()
      }
      buttons[1].click()
    }
    return
  }
  if (admin() && window.frameElement?.hasAttribute('data-comparison') && (quantityScene(key)||lookupScene(key))) return
  if (admin() && pfScene(key)) return
  if (admin() && workshopScene(key)) return
  if (admin() && terminalScene(key)) return
  if (key === 'batchchoice') {
    if (admin()) {
      newDoc('inc')
      doAction('docscan')
    } else go('scan')
    return chooseBatch()
  }
  if (admin()) {
    if (key === 'codeOptions') {
      go('setup')
      return doAction(key)
    }
    if (['units', 'unitCreate'].includes(key)) {
      go('setup')
      return doAction(key === 'units' ? 'units' : 'unitEdit:-1')
    }
    if (key === 'storeForm') {
      go('stock')
      return storeForm()
    }
    if (['newExpense', 'expenseCategory', 'expenseCalc'].includes(key)) {
      go('expenses')
      if (!canCost()) return
      expenseForm()
      if (key === 'expenseCategory') return expenseCategory()
      if (key === 'expenseCalc') return cashPad()
      return
    }
    if (['tags', 'newtag', 'palette', 'tagpick', 'tagapplied'].includes(key)) {
      if (!canEdit()) return restricted()
      go('edit', 0)
      chooseTags(true)
      if (key === 'tags') return
      if (key === 'newtag') return doAction('addTag')
      if (key === 'palette') {
        newTag = 'Jog'
        newTagColor = tagColors[5]
        return palette(true)
      }
      selectedNames.add('Jog')
      if (!tagPool().some((t) => t.name === 'Jog'))
        (db.tags ??= []).push({ name: 'Jog', color: tagColors[5] })
      return key === 'tagpick' ? chooseTags() : doAction('applyTags')
    }
    if (['supplierForm', 'buyerForm'].includes(key)) {
      doAction(key === 'buyerForm' ? 'buyers' : 'suppliers')
      return create('people')
    }
    if (['docTools', 'exportLines', 'cloneDoc'].includes(key)) {
      go('doc', 127)
      return doAction(key)
    }
    if (['lowSettings', 'lowInterval', 'minPalette', 'look', 'customNames', 'periodSettings'].includes(key)) {
      go('setup')
      return doAction(key)
    }
    const scenarios = {
      drawer: 'drawer',
      locations: 'locations',
      suppliers: 'suppliers',
      buyers: 'buyers',
      layout: 'quick',
      shortcut: 'quick',
      movement: 'movement:0',
      stocklist: 'where:0',
      productactions: 'actions:0',
      itemfields: 'fields',
      oplist: 'operations',
      reportlist: 'chooseReport',
    }
    if (Object.hasOwn(scenarios, key)) {
      if (['movement', 'stocklist', 'productactions'].includes(key)) go('catalog')
      if (key === 'itemfields') go('setup')
      if (key === 'reportlist') go('reports')
      doAction(scenarios[key])
      if (key === 'shortcut') slotPanel(0)
      return
    }
  }
  if (['pick', 'manual', 'dup', 'zero', 'unknown', 'denied'].includes(key)) {
    go('scan')
    if (key === 'dup' && !db.cart.some((l) => l.p === 0)) putCart(product(0), 1)
    if (['dup', 'pick', 'zero'].includes(key)) return pick(key === 'zero' ? 2 : 0)
    return key === 'manual' ? manual() : key === 'unknown' ? unknown() : denied()
  }
  if (['basket', 'job', 'conflict', 'offline', 'review', 'cancel'].includes(key)) {
    if (!db.cart.length || key === 'conflict' || db.cart.some((l) => l.q > stock(product(l.p))))
      db.cart = active()
        .filter((p) => stock(p) > 0)
        .slice(0, 2)
        .map((p, i) => ({ p: p.id, q: Math.min(stock(p), i === 0 ? 2 : 1), wh: db.wh }))
    if (!db.cart.length) return go('basket')
    db.job = jobs[0]
    db.offline = key === 'offline'
    if (key === 'conflict') {
      db.cart[0].q = stock(product(db.cart[0].p)) + 1
      db.cart[0].demoConflict = true
    }
    go('basket')
    if (key === 'job') chooseJob()
    if (key === 'cancel') doAction('clear')
    if (key === 'review' || key === 'offline') go('review')
    return
  }
  if (['scanneropts', 'batchscan'].includes(key)) {
    if (key === 'scanneropts') {
      go('setup')
      return readerSettings()
    }
    batch = true
    return go('scan')
  }
  if (key === 'success') {
    return go('success', 128)
  }
  if (key === 'editqty') {
    if (!db.cart.length) putCart(product(0), 1)
    go('basket')
    return changeQty(db.cart[0].p)
  }
  if (!admin() && key === 'issued') return go('doc', 128)
  if (admin()) {
    if (window.frameElement?.hasAttribute('data-comparison') && dir()) {
      if (['docPeriod','docOnly','docPending'].includes(key)) {
        const {id:ignore,...sample} = findDoc(127)
        db.drafts = [{...sample, customNo:'TEST-164', temp:164, paid:0, lines:sample.lines.slice(0,1)}]
        go('docs')
        searchIn = 'docs'
        applyJournal({scope:key==='docOnly'?'posted':key==='docPending'?'draft':'any'})
        if (key==='docPeriod') journalFilters()
        return
      }
      if(key==='statusDefault'){
        go('prices')
        return paymentDefaultSheet()
      }
      if(['payList','payNew','payFix'].includes(key)){
        go('doc',127)
        doAction('payHistory')
        if(key==='payNew')doAction('payment')
        if(key==='payFix')doAction('payEdit:0')
        return
      }
    }
    if (key === 'incomingdoc' || key === 'paydoc') {
      go('doc', 127)
      if (key === 'paydoc' && debt(findDoc(127)) && canCost()) doAction('payment')
      return
    }
    if (key === 'actissue') return go('doc', 128)
    if (key === 'templateform' || key === 'company') {
      if (!dir()) return restricted()
      go('setup')
      return doAction(key === 'company' ? 'config' : 'printsettings')
    }
    if (key === 'priceset') {
      if (!cashVisible('sale') || !canEdit()) return restricted()
      go('prices')
      return doAction('addprice')
    }
    if (key === 'draftdoc') {
      if (!permit('inc')) return restricted()
      newDoc('inc')
      doc.lines = [{ p: 0, q: 5, price: 220, buy: 220 }]
      doc.ref = 'НК-180'
      doc.fullPayment = false
      doc.paid = 500
      refresh()
      return verify()
    }
    if (['items', 'profits', 'daily', 'monthly', 'vendors', 'clients'].includes(key)) {
      if (
        (key === 'profits' && (!canCost() || !cashVisible('sale'))) ||
        (key === 'vendors' && !canCost()) ||
        (key !== 'vendors' && !cashVisible('sale'))
      )
        return restricted()
      report = key
      modeChart = true
      return go('reports')
    }
    if (key === 'singleorder') return go('doc', 121)
    if (key === 'labelone') {
      labels = [0]
      go('labels')
      return doAction('previewlabels')
    }
    if (key === 'multiple') {
      if (!canEdit()) return restricted()
      selecting = true
      checked = new Set([0, 1])
      go('catalog')
      return doAction('bulk')
    }
  }
  if (types[key]) return permit(key) ? newDoc(key) : restricted()
  go(key, key === 'edit' ? -1 : 0)
}
