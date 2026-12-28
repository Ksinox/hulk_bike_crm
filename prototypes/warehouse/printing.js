import { QRCodeWriter, EncodeHintType } from '@zxing/library'
// Печатные формы. Отдельно храним шаблон и контекст исходного документа.
const pfSizes = {
  A4: [210, 297],
  A5: [148, 210],
  A6: [105, 148],
  A3: [297, 420],
  A2: [420, 594],
  A1: [594, 841],
  NOTE: [216, 279],
  LEGAL: [216, 356],
  TABLOID: [279, 432],
  EXECUTIVE: [184, 267],
  POSTCARD: [100, 148],
  LETTER: [216, 279],
  'Half Letter': [140, 216],
}
const pfCatalog = [
  'Товарная накладная v1',
  'Этикетки со штрихкодом · А4',
  'Рулонные этикетки · 76 × 51 мм',
  'Товарный чек для POS-принтера',
  'Товарный чек с реквизитами · 80 мм',
  'Накладная с остатком к оплате',
  'Инвентаризация · учёт и факт',
  'Возврат от покупателя',
  'Возврат поставщику',
]
const pfBody = {
  num: '№',
  name: 'Наименование',
  code: 'Штрих-код',
  barcode: 'Изображение штрихкода',
  qr: 'QR-код',
  sku: 'Артикул',
  unit: 'Единица измерения',
  q: 'Количество',
  price: 'Цена',
  priceOut: 'Расходная цена',
  sum: 'Сумма',
  note: 'Описание',
  place: 'Ячейка',
  cat: 'Группа',
  catPath: 'Группа и подгруппа',
  today: 'Текущая дата',
  now: 'Текущая дата и время',
  before: 'Учётное количество',
  expiry: 'Срок годности',
  photo: 'Изображение',
  ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => ['photo' + (i + 2), 'Изображение ' + (i + 2)])),
}
const pfPhoto = (key) => /^photo[2-9]?$/.test(key)
const pfStockTypes = {
  count: { id: 0, flag: 'countOnly', name: 'Инвентаризация', heading: 'Инвентаризация' },
  inc: { id: 1, flag: 'incOnly', name: 'Приход', heading: 'Приходная накладная' },
  back: { id: 5, flag: 'backOnly', name: 'Возврат от покупателя', heading: 'Возврат от покупателя' },
  vendor: { id: 6, flag: 'vendorOnly', name: 'Возврат поставщику', heading: 'Возврат поставщику' },
  sale: { id: 2, flag: 'saleOnly', name: 'Расход', heading: 'Расходная накладная' },
}
function pfStockKind(id) {
  const k = Object.keys(pfStockTypes).find((key) => pfStockTypes[key].id === id)
  if (!k) throw new FormIssue('Поддерживаются инвентаризация, приход, расход и возвраты покупателя и поставщику.')
  return k
}
const pfMeta = {
  logo: 'Логотип',
  address: 'Адрес',
  tax: 'ИНН',
  tel: 'Телефон',
  bank: 'Банковские реквизиты',
  email: 'Эл. почта',
  today: 'Текущая дата',
  now: 'Текущая дата и время',
  paid: 'Оплачено',
  debt: 'Долг',
  otherDebts: 'Долги контрагента',
  buyer: 'Контрагент полностью',
  party_address: 'Адрес контрагента',
  party_tel: 'Телефон контрагента',
  party_email: 'Эл. почта контрагента',
  party_bank: 'Банк контрагента',
  party_tax: 'ИНН контрагента',
  party_note: 'Примечание контрагента',
  title: 'Документ',
  id: '№ документа',
  date: 'Дата',
  company: 'Грузоотправитель',
  contact: 'Реквизиты',
  wh: 'Склад',
  party: 'Контрагент',
  note: 'Примечание',
  discount: 'Скидка',
  units: 'Количество итого',
  total: 'Сумма итого',
}
function pfNames(body, kind) {
  const keys = [...(body ? columnList('goods') : []), ...columnList('docs')].map((x) => [x.id, x.name])
  const names = { ...(body ? pfBody : pfMeta), ...Object.fromEntries(keys) }
  if (!body && ['back', 'vendor'].includes(kind)) {
    const party = partnerType(kind)
    names.wh = kind === 'back' ? 'Склад-отправитель' : 'Склад-получатель'
    names.party = party + ' · Наименование'
    names.buyer = party + ' · Все реквизиты'
    for (const key of ['address', 'tax', 'email', 'tel', 'bank', 'note'])
      names['party_' + key] = party + ' · ' + pfMeta[key]
    names.company = 'Организация'
  }
  return names
}
const pfParts = { head: 'Шапка формы', body: 'Табличная часть формы', foot: 'Подвал формы' }
const pfField = (key, caption = '', width = 15) => ({
  key,
  caption,
  width,
  height: 30,
  widthMm: 0,
  heightMm: 0,
  square: false,
  text: '',
  size: 12,
  bold: false,
  align: ['q', 'before', 'price', 'priceOut', 'sum', 'units', 'total'].includes(key) ? 'right' : 'left',
  cSize: 12,
  cBold: false,
  cAlign: 'center',
  sort: 'не сортировать',
  totals: ['q', 'before', 'sum'].includes(key),
  wrap: true,
  showCode: true,
  format: 'CODE128',
})
function pfDefault(i) {
  const label = i === 1 || i === 2,
    roll = i === 2,
    pos = i === 3 || i === 4
  const f = pfField
  const form = {
    name: pfCatalog[i] || '',
    orientation: roll ? 'Альбомная' : 'Портретная',
    paper: roll ? 'Пользовательский' : pos ? 'Лента термопринтера' : 'A4',
    w: roll ? 51 : i === 3 ? 83 : 80,
    h: roll ? 76 : 83,
    top: 10,
    left: 10,
    right: 10,
    bottom: 10,
    pages: !pos && !label,
    align: 'center',
    size: 12,
    bold: false,
    repeatHead: false,
    repeatFoot: false,
    view: label ? 'Карточки' : 'Таблица',
    grid: 'Сетка',
    zebra: false,
    columns: roll ? 1 : 3,
    separate: roll,
    byCount: false,
    head:
      label || i < 0
        ? []
        : [
            { ...f('title'), bold: true, size: 16, align: 'center' },
            f('id', '№ документа'),
            f('date', 'Дата'),
            f('company', 'Грузоотправитель'),
            f('wh', 'Склад'),
            f('party', 'Контрагент'),
          ],
    body:
      i < 0
        ? []
        : label
          ? (roll ? ['name', 'barcode', 'code'] : ['name', 'note', 'barcode', 'code']).map((k) => ({
              ...f(k),
              bold: roll && k === 'name',
              size: k === 'name' ? 14 : 12,
              align: 'center',
              showCode: false,
            }))
          : [
              f('num', '№', 5),
              f('name', 'Наименование', 30),
              { ...f('code', 'Штрих-код', 25), size: 10 },
              f('q', 'Кол-во', 10),
              f('price', 'Цена', 15),
              f('sum', 'Сумма', 15),
            ],
    foot:
      label || i < 0
        ? []
        : [
            f('units', 'Количество итого'),
            f('total', 'Сумма итого'),
            { ...f('text'), text: 'Отпустил ___________________' },
            { ...f('text'), text: pref.foot || 'Получил ___________________' },
          ],
  }
  if (pos || roll) Object.assign(form, { left: 2, right: 2, top: 2, bottom: 2 })
  if (pos) {
    form.head = [f('company'), f('address'), f('tel'), f('id', 'Чек №'), f('now', 'Дата печати')].map(
      (x) => ({ ...x, align: x.caption ? 'right' : 'center', size: 9, cSize: 9 }),
    )
    form.body = [
      f('num', '№', 6),
      f('name', 'Товар', 32),
      f('q', 'Кол.', 14),
      f('price', 'Цена', 22),
      f('sum', 'Сумма', 26),
    ].map((x) => ({ ...x, size: 8, cSize: 8, totals: false }))
    form.grid = 'Горизонтальные'
    form.foot = [{ ...f('total', 'Итого'), bold: true, cBold: true }]
  }
  if (i === 4) {
    const separator = { ...f('text'), text: '– '.repeat(22), align: 'center', size: 8 }
    form.head = ['company', 'address', 'tel', 'tax']
      .map((k) => ({
        ...f(k, k === 'tax' ? 'ИНН' : ''),
        align: 'center',
        size: 9,
        cSize: 9,
        bold: k === 'company',
      }))
      .concat(
        separator,
        { ...f('id', 'Чек №'), size: 9, cSize: 9 },
        { ...f('date', 'Дата'), size: 9, cSize: 9 },
        { ...separator },
      )
    form.body = [
      f('name', 'Товар', 34),
      f('q', 'Кол.', 14),
      f('price', 'Цена', 24),
      f('sum', 'Сумма', 28),
    ].map((x) => ({ ...x, size: 9, cSize: 9, totals: false }))
    form.foot = [
      { ...separator },
      { ...f('total', 'Итого'), bold: true, cBold: true },
      { ...separator },
      { ...f('text'), text: 'Спасибо за покупку!', size: 9, align: 'center' },
    ]
  }
  if (i === 5) {
    form.head = [
      { ...f('title'), bold: true, size: 16 },
      f('id', '№ документа'),
      f('date', 'Дата'),
      f('contact', 'Отправитель'),
      f('buyer', 'Получатель'),
    ]
    form.foot = [
      f('units', 'Количество'),
      f('total', 'Всего'),
      f('paid', 'Оплачено'),
      { ...f('debt', 'Осталось к оплате'), bold: true, cBold: true },
    ]
  }
  if (i === 7 || i === 8) {
    const k = i === 7 ? 'back' : 'vendor'
    form[pfStockTypes[k].flag] = true
    form.head = [
      { ...f('title'), bold: true, size: 16 },
      f('id', '№ документа'), f('date', 'Дата'), f('wh', 'Склад'),
      f('company', 'Организация'), f('party', partnerType(k)),
    ]
    form.foot = [
      { ...f('total', 'Сумма возврата'), bold: true, cBold: true },
      { ...f('text'), text: 'Передал ___________________' },
      { ...f('text'), text: 'Принял ___________________' },
    ]
  }
  if (i === 6) {
    form.countOnly = true
    form.head = [f('title'), f('id', '№ документа'), f('date', 'Дата')]
    form.body = [
      f('name', 'Наименование', 30),
      f('catPath', 'Группа', 20),
      f('unit', 'Ед.', 10),
      f('before', 'Учёт', 20),
      f('q', 'Факт', 20),
    ]
    form.foot = [{ ...f('text'), text: 'Проверил ____________________' }]
  }
  return form
}
let pfSource,
  pfDraft,
  pfIndex,
  pfTab = 0,
  pfSection,
  pfLine,
  pfDraftLine,
  pfOutput
const pfAll = () => (db.printForms ??= [pfDefault(0)])
function pfCaption(x, k) {
  if (k === 'back' || k === 'vendor') {
    if (x.key === 'company' && x.caption === 'Грузоотправитель') return 'Организация'
    if (x.key === 'party' && x.caption === 'Контрагент') return partnerType(k)
  }
  if (x.key === 'company' && x.caption === 'Грузоотправитель' && ['inc', 'kit'].includes(k))
    return k === 'inc' ? 'Получатель' : 'Организация'
  if (x.key === 'party' && x.caption === 'Контрагент' && k === 'inc') return 'Поставщик'
  if (x.key === 'units' && k === 'kit') return 'Комплектов'
  return x.caption
}
function pfKind(f) {
  return Object.keys(pfStockTypes).find((k) => f[pfStockTypes[k].flag]) || ''
}
function pfMatches(f, k) {
  if (!k) return true
  const kind = pfKind(f)
  if (kind) return kind === k
  if (k === 'back' || k === 'vendor')
    return ![...f.head, ...f.foot].some((x) =>
      ['party', 'buyer', 'paid', 'debt', 'total', 'discount'].includes(x.key))
  if (k !== 'count') return true
  // У старых общих форм нет типа. Накладные и чеки не подходят для пересчёта.
  return ![...f.head, ...f.foot].some((x) =>
    ['paid', 'debt', 'total', 'party', 'buyer', 'discount', 'otherDebts'].includes(x.key))
}
function pfForTransfer(f) {
  return pfSource?.k || pfKind(f) || 'sale'
}
function pfCanExport(f) {
  return canFiles() && pfMatches(f, pfSource?.k) && Object.hasOwn(pfStockTypes, pfForTransfer(f))
}
function pfCountSheet() {
  const base = pfDefault(0)
  return {
    ...base,
    name: 'Инвентаризационная ведомость',
    countOnly: true,
    head: base.head.filter(x => ['title','id','date','wh'].includes(x.key)),
    body: [
      pfField('name', 'Наименование', 30),
      pfField('identity', 'Артикул / код', 18),
      pfField('unit', 'Ед.', 8),
      { ...pfField('before', 'Учёт', 14), totals: false },
      { ...pfField('q', 'Факт', 14), totals: false },
      { ...pfField('diff', 'Разница', 16), align: 'right' },
    ],
    foot: [{ ...pfField('text'), text: 'Проверил ____________________' }],
  }
}
function pfSelect(source) {
  if (!admin()) return deny()
  pfSource = source
  if (source.k !== 'count' && !pfAll().some((f) => pfMatches(f, source.k))) return pfManage()
  const last = pref['pfLast' + role + source.k]
  const choices = pfAll()
    .map((f, i) => ({ f, i }))
    .filter(({ f }) => pfMatches(f, source.k))
  if (source.k === 'count') choices.unshift({f:pfCountSheet(), i:-1})
  choices.sort((a, b) => Number(b.f.name === last) - Number(a.f.name === last))
  sheet(
    'Выберите шаблон печати',
    card(
      choices
        .map(({ f, i }) => row('pfOpen:' + i, esc(f.name), '', '', f.name === last ? I('Check') : ''))
        .join(''),
    ) + goLink('pfManage', 'Настройка шаблонов', 'Settings'),
  )
}
function pfManage() {
  pfTab = pfAll().some((f) => pfMatches(f, pfSource?.k)) ? 0 : 1
  go('pfList')
}
function pfList() {
  const tabs =
    '<div class="pfTabs">' +
    ['Мои формы', 'Скачать'].map((t, i) => btn('pfTab:' + i, t, '', pfTab === i ? 'on' : '')).join('') +
    '</div>'
  const list = pfTab
    ? pfCatalog.map((name, i) => {
        if (!pfMatches(pfDefault(i), pfSource?.k)) return ''
        return btn('pfGet:' + i, esc(name) + I('Download'), '', 'pfGet')
      }).join('')
    : pfAll()
        .map((f, i) =>
          !pfMatches(f, pfSource?.k)
            ? ''
            : '<div class="pfRow">' +
              btn('pfOpen:' + i, esc(f.name), '', 'grow') +
              icon('pfMore:' + i, 'EllipsisVertical', 'Действия с формой') +
              '</div>',
        )
        .join('')
  terminal(
    'Печатные формы',
    pfTab ? '' : icon('pfFont', 'ALargeSmall', 'Размер текста') + icon('pfImport', 'Upload', 'Импорт формы'),
    list +
      '<input hidden type="file" id="pfFile" accept=".json,.pf,application/json,application/octet-stream">',
    pfTab ? '' : fab('pfNew', 'Plus', 'Добавить форму'),
    '',
    tabs,
    'back',
  )
}
let pfOriginal, pfOriginalLine
function pfEdit(i, copy = false) {
  pfIndex = copy ? -1 : i
  pfDraft = i < 0 ? pfDefault(-1) : structuredClone(pfAll()[i])
  if (i < 0 && Object.hasOwn(pfStockTypes, pfSource?.k))
    pfDraft[pfStockTypes[pfSource.k].flag] = true
  if (copy) pfDraft.name += ' · копия'
  pfOriginal = copy ? null : JSON.stringify(pfDraft)
  go('pfEdit')
}
function pfSwitch(k, t, f = pfDraft) {
  return (
    '<label class="pfSwitch">' +
    t +
    '<input name="' +
    k +
    '" type="checkbox" ' +
    (f[k] ? 'checked' : '') +
    '></label>'
  )
}
function pfNumber(k, t, v, min = 0, max = 999) {
  return (
    '<label>' +
    t +
    '<input type="number" inputmode="decimal" required name="' +
    k +
    '" step="any" min="' +
    min +
    '" max="' +
    max +
    '" value="' +
    v +
    '"></label>'
  )
}
function pfStyle(f, p = '', image = false) {
  const a = p ? 'cAlign' : 'align',
    b = p ? 'cBold' : 'bold',
    s = p ? 'cSize' : 'size'
  return (
    '<div class="pfStyle">' +
    (image ? '' : btn('pfStyle:' + b, '', 'Bold', f[b] ? 'on' : 'plain', 'Полужирный')) +
    ['left', 'center', 'right']
      .map((v, i) =>
        btn(
          'pfStyle:' + a + ':' + v,
          '',
          ['AlignLeft', 'AlignCenter', 'AlignRight'][i],
          f[a] === v ? 'on' : 'plain',
          ['Слева', 'По центру', 'Справа'][i],
        ),
      )
      .join('') +
    (image ? '' : pfNumber(s, 'Кегль', f[s], 6, 72)) +
    '</div>'
  )
}
function pfItems(k) {
  const kind = pfKind(pfDraft) || pfSource?.k
  const names = pfNames(k === 'body', kind)
  const label = (x) => (x.key === 'title' && pfStockTypes[kind]?.heading)
    || pfCaption(x, kind) || x.text || names[x.key]
  const detail = (x) => {
    const source = x.key === 'text' ? 'Пользовательский'
      : x.key === 'company' ? 'Мои реквизиты' : names[x.key]
    const width = k === 'body' && pfDraft.view === 'Таблица' ? x.width + '%' : ''
    const parts = [source !== label(x) && source, width].filter(Boolean)
    return parts.length ? '<small>' + esc(parts.join(' · ')) + '</small>' : ''
  }
  return pfDraft[k]
    .map(
      (x, i) =>
        '<div class="pfRow" data-pf-row="' +
        k +
        ':' +
        i +
        '">' +
        btn(
          'pfLine:' + k + ':' + i,
          '<span>' + esc(label(x)) + detail(x) + '</span>',
          '',
          'grow',
        ) +
        (pfDraft[k].length > 1
          ? '<button type="button" class="plGrip" aria-label="Переместить · ' +
            esc(label(x)) +
            '" aria-keyshortcuts="ArrowUp ArrowDown Home End">' +
            I('GripVertical', 22) +
            '</button>'
          : '') +
        '</div>',
    )
    .join('')
}
// Старый редактор иногда оставляет подпись предыдущего поля.
// Показываем только точные совпадения со встроенными названиями.
function pfCaptionIssues(f) {
  const clean = (s) => String(s || '').trim().toLowerCase().replace(/[-‑ ]/g, '')
  const titles = new Set(Object.values(pfBody).map(clean))
  return f.body.filter((x) => Object.hasOwn(pfBody, x.key) &&
    titles.has(clean(x.caption)) && clean(x.caption) !== clean(pfBody[x.key]))
}
function pfCaptionCheck(f) {
  const fields = pfCaptionIssues(f)
  if (!fields.length) return ''
  return '<aside class="pfCaptionAlert">' +
    '<strong>Проверьте заголовки столбцов</strong>' +
    fields.map((x) => '<div>«' + esc(x.caption) + '» → ' + esc(pfBody[x.key]) + '</div>').join('') +
    btn('pfFixCaptions', 'Исправить заголовки', 'Check') + '</aside>'
}
function pfEditor() {
  const f = pfDraft,
    custom = f.paper === 'Пользовательский',
    roll = f.paper === 'Лента термопринтера',
    cards = f.view === 'Карточки'
  const body =
    pfCaptionCheck(f) +
    inp('name', 'Наименование', f.name, '', 'text', required) +
    sel('orientation', 'Ориентация', ['Портретная', 'Альбомная'], f.orientation) +
    sel(
      'paper',
      'Размер страницы',
      [...Object.keys(pfSizes), 'Лента термопринтера', 'Пользовательский'],
      f.paper,
    ) +
    (custom || roll
      ? '<div class="two">' +
        pfNumber('w', 'Ширина, мм', f.w, 20, 900) +
        (custom ? pfNumber('h', 'Высота, мм', f.h, 15, 1200) : '') +
        '</div>'
      : '') +
    '<fieldset><legend>Поля страницы, мм</legend><div class="two">' +
    ['top', 'bottom', 'left', 'right']
      .map((k, i) => pfNumber(k, ['Сверху', 'Снизу', 'Слева', 'Справа'][i], f[k], 0, 200))
      .join('') +
    '</div></fieldset>' +
    (roll ? '' : pfSwitch('pages', 'Печатать номер страницы') + (f.pages ? pfStyle(f) : '')) +
    Object.entries(pfParts)
      .map(
        ([k, t]) =>
          '<section id="pf-' +
          k +
          '"><h3>' +
          t +
          '</h3>' +
          (k === 'body'
            ? sel('view', 'Вид списков', ['Таблица', 'Карточки'], f.view) +
              (cards
                ? pfNumber('columns', 'Столбцов', f.columns, 1, 12) +
                  pfSwitch('separate', 'Каждая карточка на отдельной странице') +
                  pfSwitch('byCount', 'Печатать по количеству товара')
                : sel('grid', 'Линии таблицы', ['Сетка', 'Горизонтальные', 'Без линий'], f.grid) +
                  pfSwitch('zebra', 'Чередовать фон строк'))
            : pfSwitch(k === 'head' ? 'repeatHead' : 'repeatFoot', 'Повторять на каждой странице')) +
          '<div class="pfSortable" data-section="' +
          k +
          '">' +
          pfItems(k) +
          '</div>' +
          icon('pfLine:' + k + ':-1', 'Plus', 'Добавить поле · ' + pfParts[k]) +
          '</section>',
      )
      .join('')
  terminal(
    pfIndex < 0 ? 'Добавить форму' : 'Редактировать форму',
    icon('pfSave', 'Check', 'Сохранить форму'),
    '<form class="pfForm" data-form="pfEdit">' + body + '</form>',
    '',
    '',
    '',
    'back',
  )
  for (const list of $$('.pfSortable')) {
    const k = list.dataset.section
    bindRowSort(
      list,
      '[data-pf-row]',
      (selected, rows) => {
        pfDraft[k] = rows.map((row) => pfDraft[k][Number(row.dataset.pfRow.split(':')[1])])
        rows.forEach((row, i) => {
          row.dataset.pfRow = k + ':' + i
          row.querySelector('.grow').dataset.a = 'pfLine:' + k + ':' + i
        })
      },
      $('.body'),
    )
  }
}

const pfBarFormats = {
  codabar: 'CODABAR',
  CODE128: 'CODE-128',
  CODE39: 'CODE-39',
  CODE93: 'CODE-93',
  EAN13: 'EAN-13',
  EAN8: 'EAN-8',
  ITF: 'ITF',
  UPC: 'UPC-A',
  UPCE: 'UPC-E',
}
function pfValueEditor() {
  const x = pfDraftLine,
    body = pfSection === 'body',
    table = body && pfDraft.view === 'Таблица',
    code = ['barcode', 'qr'].includes(x.key),
    image = x.key === 'logo' || pfPhoto(x.key)
  const fields = pfNames(body, pfKind(pfDraft) || pfSource?.k)
  if (body && pfKind(pfDraft) !== 'count') delete fields.before
  const html =
    sel(
      'type',
      'Тип значения',
      ['Встроенный', 'Пользовательский'],
      x.key === 'text' ? 'Пользовательский' : 'Встроенный',
    ) +
    inp('caption', 'Наименование', pfCaption(x, pfSource?.k)) +
    (image ? '' : pfStyle(x, 'c')) +
    (x.key === 'text'
      ? inp('text', 'Значение', x.text)
      : sel('key', 'Значение', Object.entries(fields), x.key)) +
    (x.key === 'barcode' ? sel('format', 'Тип штрихкода', Object.entries(pfBarFormats), x.format) : '') +
    (body && !code && !image && !['q', 'before', 'price', 'priceOut', 'sum', 'num'].includes(x.key)
      ? pfSwitch('wrap', 'Переносить текст', x)
      : '') +
    (table && ['q', 'before', 'sum'].includes(x.key) ? pfSwitch('totals', 'Печатать итоги', x) : '') +
    (code || pfPhoto(x.key) ? '' : pfStyle(x, '', image)) +
    (table ? pfNumber('width', 'Ширина, %', x.width, 1, 100) : '') +
    (pfPhoto(x.key) ? pfSwitch('square', 'Квадратная ячейка', x) : '') +
    (image && !x.square && (x.key === 'logo' || !table)
      ? pfNumber('height', 'Высота', x.height, 8, 300)
      : '') +
    (code
      ? '<div class="pfCodeSize">' +
        pfNumber('widthMm', x.key === 'qr' ? 'Сторона, мм' : 'Ширина, мм', x.widthMm ?? 0, 0, 1200) +
        (x.key === 'barcode' ? pfNumber('heightMm', 'Высота, мм', x.heightMm ?? 0, 0, 1200) : '') +
        '</div><small>0 — подобрать по размеру ячейки</small>'
      : '') +
    (x.key === 'barcode' ? pfSwitch('showCode', 'Значение под штрихкодом', x) : '') +
    (body && !image && !code
      ? sel('sort', 'Сортировка', ['по возрастанию', 'по убыванию', 'не сортировать'], x.sort)
      : '')
  terminal(
    pfLine < 0 ? 'Добавить поле' : 'Редактировать поле',
    icon('pfKeep', 'Check', 'Сохранить поле') +
      (pfLine >= 0 ? icon('pfRemove', 'Trash2', 'Удалить поле') : ''),
    '<form class="pfForm" data-form="pfLine">' + html + '</form>',
    '',
    '',
    '',
    'back',
  )
}
function pfCurrent() {
  return route === 'pfEdit' ? pfDraft : pfDraftLine
}
function pfInput(e) {
  const t = e.target
  if (!t.closest('.pfForm') || !t.name) return
  const x = pfCurrent()
  if (t.name === 'type')
    x.key = t.value === 'Пользовательский' ? 'text' : pfSection === 'body' ? 'name' : 'title'
  else
    x[t.name] =
      t.type === 'checkbox' ? t.checked : t.type === 'number' ? (t.value === '' ? '' : +t.value) : t.value
  if (t.name === 'key' || t.name === 'format') {
    const label = pfNames(pfSection === 'body', pfKind(pfDraft) || pfSource?.k)[x.key]
    x.caption = x.key === 'barcode' ? label + ' ' + pfBarFormats[x.format] : label
    if (t.name === 'key') {
      x.square = false
      if (['barcode', 'qr'].includes(x.key) || pfPhoto(x.key)) x.sort = 'не сортировать'
      x.totals = ['q', 'before', 'sum'].includes(x.key)
    }
  }
  if (t.name === 'paper' && !pfSizes[x.paper])
    Object.assign(x, { top: 4, bottom: 4, left: 4, right: 4, w: 83, h: 83, pages: false })
  if (['key', 'format', 'square', 'type', 'pages', 'paper', 'view'].includes(t.name)) {
    const offset = t.getBoundingClientRect().top
    const y = $('.body').scrollTop
    render(y)
    const next = $('.pfForm [name="' + t.name + '"]')
    if (next) {
      const scroller = $('.body')
      scroller.scrollTop += next.getBoundingClientRect().top - offset
      next.focus({ preventScroll: true })
    }
  }
}
document.addEventListener('input', pfInput)
function pfDimensions(f) {
  const dims = pfSizes[f.paper] || [f.w, f.h]
  return f.orientation === 'Альбомная' && f.paper !== 'Лента термопринтера' ? [dims[1], dims[0]] : dims
}
function pfError(f) {
  if (!f.name.trim()) return 'Необходимо указать наименование.'
  const [w, h] = pfDimensions(f)
  if (w - f.left - f.right < 12 || h - f.top - f.bottom < 8) return 'Уменьшите поля страницы.'
  if (!Number.isInteger(f.columns)) return 'Укажите целое число столбцов.'
  if (!f.body.length) return 'Добавьте поле в табличную часть формы.'
}
function pfFormAction(a, s, n) {
  if (a === 'back' && ['pfEdit', 'pfLine'].includes(route) && !$('dialog').open) {
    const line = route === 'pfLine'
    if (JSON.stringify(pfCurrent()) !== (line ? pfOriginalLine : pfOriginal)) {
      return sheet(
        line ? 'Сохранить поле?' : 'Сохранить форму?',
        primary('pfExitSave', 'Сохранить', 'Check') +
          btn('pfAbandon', 'Выйти без сохранения') +
          goLink('shut', 'Продолжить редактирование'),
      )
    }
  }
  if (a !== 'printsettings' && !a.startsWith('pf')) return false
  if (!admin()) return deny()
  const all = pfAll(),
    [k, j] = s.split(':'),
    i = +j
  switch (a) {
    case 'printsettings':
      pfSource = null
      return pfManage()
    case 'pfFixCaptions':
      if (route !== 'pfEdit' || !pfDraft) return deny()
      for (const x of pfCaptionIssues(pfDraft)) x.caption = pfBody[x.key]
      refresh()
      $('.pfForm input[name=name]')?.focus({ preventScroll: true })
      return toast('Заголовки исправлены. Сохраните форму.')
    case 'pfExitSave':
      shut()
      return doAction(route === 'pfLine' ? 'pfKeep' : 'pfSave')
    case 'pfAbandon':
      shut()
      return back()
    case 'pfManage':
      return pfManage()
    case 'pfTab':
      pfTab = n
      return render()
    case 'pfGet': {
      const t = pfDefault(n),
        pos = all.findIndex((y) => y.name === t.name)
      if (pos < 0) {
        all.push(t)
        save()
      }
      pfTab = 0
      render()
      return toast(pos < 0 ? 'Шаблон добавлен' : 'Уже в моих формах')
    }
    case 'pfNew':
      return pfEdit(-1)
    case 'pfMore':
      return sheet(
        esc(all[n].name),
        card(
          row('pfEdit:' + n, 'Редактировать', '', 'Pencil') +
            row('pfCopy:' + n, 'Создать копию', '', 'Copy') +
            row('pfSend:' + n, 'Отправить', '', 'Share2') +
            row('pfDownload:' + n, 'Сохранить шаблон', 'Халк Байк · JSON', 'Download') +
            (pfCanExport(all[n])
              ? row(
                  'pfExternal:' + n,
                  'Экспорт для StoDo',
                  pfStockTypes[pfForTransfer(all[n])].name + ' · PF',
                  'FileText',
                )
              : '') +
            row('pfDel:' + n, 'Удалить', '', 'Trash2'),
        ),
      )
    case 'pfEdit':
      return pfEdit(n)
    case 'pfCopy':
      return pfEdit(n, true)
    case 'pfDel':
      return confirmSheet('Удалить печатную форму?', esc(all[n].name), 'pfDestroy:' + n, 'Удалить')
    case 'pfDestroy':
      all.splice(n, 1)
      save()
      return refresh()
    case 'pfImport':
      return $('#pfFile').click()
    case 'pfFont':
      return sheet(
        'Размер текста',
        card(
          [10, 12, 14, 16]
            .map((size) =>
              row('pfFontSet:' + size, size + ' пт', '', '', (pref.pfFont || 12) === size ? I('Check') : ''),
            )
            .join(''),
        ),
      )
    case 'pfFontSet':
      pref.pfFont = n
      save()
      return shut()
    case 'pfStyle': {
      const x = pfCurrent()
      x[k] = j || !x[k]
      refresh()
      return
    }
    case 'pfLine':
      if (!pfDraft.name.trim()) {
        $('.pfForm [name=name]').focus()
        return fail('Необходимо указать наименование.')
      }
      pfSection = k
      pfLine = i
      pfDraftLine =
        i < 0
          ? { ...pfField(k === 'body' ? 'name' : 'logo'), size: pref.pfFont || 12 }
          : structuredClone(pfDraft[k][i])
      pfOriginalLine = JSON.stringify(pfDraftLine)
      return go('pfLine')
    case 'pfRemove':
      pfDraft[pfSection].splice(pfLine, 1)
      return back()
    case 'pfKeep':
      if (!$('.pfForm').reportValidity()) return
      if (pfLine < 0) pfDraft[pfSection].push(pfDraftLine)
      else pfDraft[pfSection][pfLine] = pfDraftLine
      return back()
    case 'pfSave': {
      if (!$('.pfForm').reportValidity()) return
      const error = pfError(pfDraft)
      if (error) return fail(error)
      if (
        all.some((f, m) => m !== pfIndex && f.name.trim().toLowerCase() === pfDraft.name.trim().toLowerCase())
      )
        return fail('Форма с таким названием уже есть.')
      all[pfIndex < 0 ? all.length : pfIndex] = pfDraft
      record('Печатная форма · ' + pfDraft.name)
      return back()
    }
    case 'pfExternal':
      if (!pfCanExport(all[n])) return deny()
      return writeStockForm(all[n])
    case 'pfDownload':
      return pfShare(
        all[n].name + '.json',
        JSON.stringify({ version: 1, form: all[n] }),
        'application/json',
        false,
      )
    case 'pfSend':
      return pfShare(all[n].name + '.json', JSON.stringify({ version: 1, form: all[n] }), 'application/json')
    case 'pfOpen':
      if (!pfSource || pfSource.setupOnly) return pfEdit(n)
      return sheet(
        'Выберите действие',
        card(
          row('pfView:' + n, 'Открыть', '', 'Expand') +
            row('pfPrint:' + n, 'Печать', '', 'Printer') +
            row('pfShare:' + n, 'Отправить', '', 'Share2') +
            row(
              'pfSaveDoc:' + n,
              window.WarehousePreview?.savePdf ? 'Сохранить PDF' : 'Сохранить HTML',
              '',
              'Download',
            ),
        ),
      )
    case 'pfPrint':
    case 'pfShare':
    case 'pfSaveDoc':
    case 'pfView': {
      const f = n === -1 && pfSource?.k === 'count' ? pfCountSheet() : all[n]
      let output
      try {
        output = buildPrintSelection(f, pfSource)
        pfOutput = output.html
      } catch (e) {
        return fail(e.message)
      }
      pref['pfLast' + role + pfSource.k] = f.name
      save()
      if (a === 'pfPrint') {
        shut()
        return printPage(pfOutput)
      }
      if (a === 'pfView') return go('pfPreview')
      if (output.files) return sendPrintBatch(output.files,f,a==='pfShare')
      if (a === 'pfSaveDoc' && window.WarehousePreview?.savePdf) {
        shut()
        const suffix =
          (pfSource.previewDraft?'Черновик_':'')+pfSource.date.split('-').reverse().join('') + '_' + docNumber(pfSource).slice(1).replaceAll('/','-')
        toast('Подготовка PDF…')
        return window.WarehousePreview.savePdf(
          f.name + '_' + suffix + '.pdf',
          pfOutput,
          Math.ceil((pfDimensions(f)[0] * 96) / 25.4),
        )
      }
      return pfShare(
        f.name + '.html',
        '<!doctype html><meta charset="utf-8">' + pfOutput,
        'text/html',
        a === 'pfShare',
      )
    }
    case 'pfPrintReady':
      return printPage(pfOutput)
  }
  return false
}
async function pfShare(name, content, type, share = true) {
  try {
    const file = new File([content], name, { type })
    if (window.WarehousePreview) {
      window.WarehousePreview.exportFile(name, content, type, share)
      return
    }
    if (share && navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] })
    const a = document.createElement('a')
    a.download = name
    a.href = URL.createObjectURL(file)
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 8000)
  } catch (e) {
    if (e.name !== 'AbortError') fail('Не удалось сохранить файл.')
  }
}
function pfNormalize(schema, src) {
  const f = {}
  for (const [k, v] of Object.entries(schema)) {
    if (Array.isArray(v)) continue
    if (!Object.hasOwn(src, k) && ['widthMm', 'heightMm', 'square'].includes(k)) {
      f[k] = v
      continue
    }
    if (typeof src[k] !== typeof v) throw Error()
    if (typeof v === 'number' && (!Number.isFinite(src[k]) || src[k] < 0 || src[k] > 1200)) throw Error()
    if (typeof v === 'string' && src[k].length > 300) throw Error()
    if (k.toLowerCase().includes('align') && !['left', 'right', 'center'].includes(src[k])) throw Error()
    f[k] = src[k]
  }
  return f
}
// Шаблоны, выгруженные через «Отправить → Сохранить» из StoDo Simple 2.1.54.
class FormIssue extends Error {}
// Имена значений версии 14. Не заменяем неизвестный тип кода на CODE-128.
const pfBarIds = {
  CODE128: 'viBarcodeImageCode128',
  CODE39: 'viBarcodeImageCode39',
  CODE93: 'viBarcodeImageCode93',
  codabar: 'viBarcodeImageCodabar',
  EAN13: 'viBarcodeImageEan13',
  EAN8: 'viBarcodeImageEan8',
  ITF: 'viBarcodeImageItf',
  UPC: 'viBarcodeImageUpcA',
  UPCE: 'viBarcodeImageUpcE',
}
const stockFormKeys = {
  viQrCode: 'qr',
  viSku: 'sku',
  viGroupName: 'cat',
  viGroupPathName: 'catPath',
  viOldQuantity: 'before',
  viPriceOut: 'priceOut',
  viImage: 'photo',
  ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => ['viGalleryImage' + (i + 1), 'photo' + (i + 2)])),
  viMeasure: 'unit',
  viPrintDate: 'today',
  viCustomerBank: 'party_bank',
  viCustomerInn: 'party_tax',
  viCustomerNote: 'party_note',
  viCustomerDebt: 'otherDebts',
  viDocNum: 'id',
  viDescription: 'note',

  viRequisite: 'contact',
  viCustomer: 'buyer',
  viRequisiteAddress: 'address',
  viRequisitePhone: 'tel',
  viRequisiteInn: 'tax',
  viRequisiteEmail: 'email',
  viRequisiteBank: 'bank',
  viPrintDateTime: 'now',
  viDiscount: 'discount',
  viCustomerAddress: 'party_address',
  viCustomerPhone: 'party_tel',
  viCustomerEmail: 'party_email',
  viDocPayed: 'paid',
  viDocPending: 'debt',
  viDate: 'date',
  viRequisiteName: 'company',
  viSourceStore: 'wh',
  viCustomerName: 'party',
  viRowNum: 'num',
  viName: 'name',
  viBarcode: 'code',
  viQuantity: 'q',
  viPrice: 'price',
  viSumma: 'sum',
  viSumQuantity: 'units',
  viSumSumma: 'total',
  viLogo: 'logo',
}

// Передаём только структуру шаблона, без карточек, сумм и контактов документа.
function writeStockForm(f) {
  const incoming = ['inc', 'vendor'].includes(pfForTransfer(f))
  const type = pfStockTypes[pfForTransfer(f)]
  const heading = type.heading
  const name = f.name.trim()
  const grid = f.view === 'Карточки'
  const tape = f.paper === 'Лента термопринтера'
  const custom = f.paper === 'Пользовательский'
  const align = (k) => ({ left: 'taLeft', right: 'taRight', center: 'taCenter' })[k]
  const keys = Object.fromEntries(Object.entries(stockFormKeys).map(([v, k]) => [k, v]))
  let sort = 0
  const warnings = new Set()
  if (!grid && f.grid === 'Горизонтальные')
    warnings.add('Горизонтальные линии заменятся на таблицу без линий.')
  const values = (part, section) =>
    f[part].map((x) => {
      const text = ['text', 'title'].includes(x.key)
      let key = text
        ? 'viNone'
        : x.key === 'barcode' && Object.hasOwn(pfBarIds, x.format)
          ? pfBarIds[x.format]
          : keys[x.key]
      if (incoming && key?.startsWith('viCustomer') && x.key !== 'otherDebts')
        key = key.replace('viCustomer', 'viProvider')
      if (incoming && x.key === 'wh') key = 'viDestStore'
      if (!key)
        throw new FormIssue(
          'Поле «' +
            (pfNames(part === 'body')[x.key] || x.key) +
            '» не поддерживается для PF. Сохраните шаблон Халк Байк в JSON.',
        )
      if (part === 'body' && grid && x.caption) warnings.add('Подписи полей на этикетках могут отличаться.')
      if (x.key === 'title') warnings.add('Заголовок будет «' + heading + '».')
      return {
        printSection: 'ps' + section,
        printValueType: text ? 'pvCustom' : 'pvPredefined',
        valueId: key,
        value: text ? x.text : '',
        caption: x.key === 'title' ? heading : pfCaption(x, pfForTransfer(f)),
        fontSizeValue: x.size,
        boldFont: x.bold,
        textAlignment: align(x.align),
        captionFontSizeValue: x.cSize,
        captionBoldFont: x.cBold,
        captionTextAlignment: align(x.cAlign),
        width: part === 'body' ? x.width : 0,
        widthMm: ['barcode', 'qr'].includes(x.key) ? x.widthMm || 0 : 0,
        height: 0,
        heightMm: x.key === 'barcode' ? x.heightMm || 0 : 0,
        wrapText: x.wrap,
        useFixedHeight: pfPhoto(x.key) && x.square,
        useTotal: x.totals,
        showValueUnderBarcode: x.showCode,
        sort: ++sort,
        sortType: {
          'не сортировать': 'stNone',
          'по возрастанию': 'stAscending',
          'по убыванию': 'stDescending',
        }[x.sort],
      }
    })
  try {
    const error = pfError(f)
    if (error) throw new FormIssue(error)
    const obj = {
      version: 14,
      layoutVersion: (grid && f.separate) || tape ? 0 : 1,
      docType: type.id,
      name,
      builtIn: false,
      title: '',
      pageSize: tape ? 'CUSTOM' : custom ? 'USER_DEFINED' : f.paper,
      pageWidth: f.w,
      pageHeight: f.h,
      printDevice: 'pdPdf',
      formOrientation: f.orientation === 'Альбомная' ? 'poAlbum' : 'poPortrait',
      headerColumnCount: 1,
      footerColumnCount: 1,
      pageMarginLeft: f.left,
      pageMarginRight: f.right,
      pageMarginTop: f.top,
      pageMarginBottom: f.bottom,
      printPageNumber: f.pages,
      pageNumberTextAlignment: align(f.align),
      printPageBoldFont: f.bold,
      pageNumberFontSizeValue: f.size,
      printViewType: grid ? 'pvtGrid' : 'pvtTable',
      printCardByCount: f.byCount,
      printOnSeparatePage: f.separate,
      gridViewSize: f.columns,
      printDataGrid: !grid && f.grid === 'Сетка',
      tableStyle: 'ptsGrid',
      zebraRows: f.zebra,
      repeatHeader: f.repeatHead,
      repeatFooter: f.repeatFoot,
      headerValues: values('head', 'Header'),
      bodyValues: values('body', 'Body'),
      footerValues: values('foot', 'Footer'),
    }
    const payload = JSON.stringify(obj)
    if (new Blob([payload]).size > 500000) throw new FormIssue('Размер формы превышает 500 КБ.')
    const check = readStockForm(JSON.parse(payload))
    for (const section of ['head', 'body', 'foot'])
      for (const x of check[section]) pfNormalize(pfField('text'), x)
    sheet(
      'Шаблон для StoDo',
      inp('pfExportName', 'Название формы в StoDo', name, '', 'text', 'required maxlength="100"') +
        '<small>' + type.name + ' · Если такое название уже занято, укажите другое.</small>' +
        [...warnings].map((w) => note(w)).join('') +
        primary('pfWrite', 'Сохранить PF', 'Download'),
    )
    const label = $('dialog [name=pfExportName]')
    const write = $('dialog [data-a=pfWrite]')
    label.oninput = () => { write.disabled = !label.value.trim() }
    label.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault()
        write.click()
      }
    }
    write.onclick = (event) => {
      event.stopPropagation()
      if (!pfCanExport(f) || !label.value.trim()) return
      const title = label.value.trim()
      const filename = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-') + '.pf'
      const contents = JSON.stringify({ ...obj, name: title })
      if (new Blob([contents]).size > 500000) return fail('Размер формы превышает 500 КБ.')
      pfShare(filename, contents, 'application/json', false)
    }
  } catch (e) {
    fail(e instanceof FormIssue ? e.message : 'Проверьте параметры формы. Экспорт отменён.')
  }
}
function readStockForm(src) {
  if (src.version !== 14 || ![0, 1].includes(src.layoutVersion))
    throw new FormIssue('Поддерживается формат StoDo .pf версии 14, разметка 0 или 1.')
  const kind = pfStockKind(src.docType)
  if (pfSource && pfSource.k !== kind) {
    const target = {
      count: 'инвентаризации', inc: 'прихода', sale: 'расхода',
      back: 'возврата от покупателя', vendor: 'возврата поставщику',
    }[kind]
    throw new FormIssue('Эта форма предназначена для ' + target + '. Откройте печать в соответствующем документе.')
  }
  if (src.printDevice !== 'pdPdf' || src.headerColumnCount !== 1 || src.footerColumnCount !== 1)
    throw new FormIssue('Поддерживается PDF с одноколоночной шапкой и подвалом.')
  function match(map, value) {
    if (!Object.hasOwn(map, value))
      throw new FormIssue(
        'Неизвестный параметр формы «' + String(value).slice(0, 40) + '». Форма не добавлена.',
      )
    return map[value]
  }
  const align = (v) => match({ taCenter: 'center', taLeft: 'left', taRight: 'right' }, v)
  const f = {
    ...pfDefault(0),
    name: src.name,
    paper:
      src.pageSize === 'CUSTOM'
        ? 'Лента термопринтера'
        : src.pageSize === 'USER_DEFINED'
          ? 'Пользовательский'
          : src.pageSize,
    w: src.pageWidth,
    h: src.pageHeight,
    orientation: match(
      { poPortrait: 'Портретная', poAlbum: 'Альбомная', poLandscape: 'Альбомная' },
      src.formOrientation,
    ),
    view: match({ pvtTable: 'Таблица', pvtGrid: 'Карточки' }, src.printViewType),
    columns: src.gridViewSize,
    grid: src.printDataGrid ? match({ ptsGrid: 'Сетка' }, src.tableStyle) : 'Без линий',
    pages: src.printPageNumber && !src.printOnSeparatePage,
    align: align(src.pageNumberTextAlignment),
    bold: src.printPageBoldFont,
    size: src.pageNumberFontSizeValue,
    byCount: src.printCardByCount,
    separate: src.printOnSeparatePage,
    zebra: src.zebraRows,
    repeatHead: src.repeatHeader,
    repeatFoot: src.repeatFooter,
  }
  for (const side of ['Top', 'Bottom', 'Left', 'Right']) {
    const n = src['pageMargin' + side]
    f[side.toLowerCase()] = n === -1 ? (src.pageSize === 'CUSTOM' || src.printOnSeparatePage ? 2 : 10) : n
  }
  const keys = { ...stockFormKeys, viDestStore: 'wh' }
  for (const [key, name] of Object.entries(stockFormKeys)) {
    if (key.startsWith('viCustomer') && name !== 'otherDebts')
      keys[key.replace('viCustomer', 'viProvider')] = name
  }
  for (const [part, section] of [
    ['head', 'Header'],
    ['body', 'Body'],
    ['foot', 'Footer'],
  ]) {
    const fields = src[section.toLowerCase() + 'Values']
    if (!Array.isArray(fields) || fields.length > 100) throw Error()
    f[part] = fields
      .sort((a, b) => a.sort - b.sort)
      .map((x) => {
        if (x.printSection !== 'ps' + section)
          throw new FormIssue('Проверьте раздел и высоту поля в исходной форме.')
        const custom = match({ pvPredefined: false, pvCustom: true }, x.printValueType)
        const format = !custom && Object.keys(pfBarIds).find((k) => pfBarIds[k] === x.valueId)
        const key = custom ? 'text' : format ? 'barcode' : match(keys, x.valueId)
        if (x.useFixedHeight && !pfPhoto(key)) throw new FormIssue('Не поддерживается фиксированная высота этого поля.')
        if (key === 'before' && kind !== 'count') throw new FormIssue('Учётное количество доступно только для инвентаризации.')
        return {
          ...pfField(key),
          square: pfPhoto(key) && !!x.useFixedHeight,
          format: format || 'CODE128',
          caption: part === 'body' && src.printViewType === 'pvtGrid' ? '' : x.caption,
          text: x.value,
          size: x.fontSizeValue,
          bold: x.boldFont,
          align: align(x.textAlignment),
          cSize: x.captionFontSizeValue,
          cBold: x.captionBoldFont,
          cAlign: align(x.captionTextAlignment),
          sort: match(
            {
              stNone: 'не сортировать',
              stAscending: 'по возрастанию',
              stDescending: 'по убыванию',
              stAsc: 'по возрастанию',
              stDesc: 'по убыванию',
            },
            x.sortType,
          ),
          wrap: x.wrapText,
          totals: x.useTotal,
          width: part === 'body' ? x.width : 15,
          showCode: x.showValueUnderBarcode,
          widthMm: x.widthMm ?? 0,
          heightMm: x.heightMm ?? 0,
        }
      })
  }
  return f
}

document.addEventListener('change', async (e) => {
  if (e.target.id !== 'pfFile' || !admin()) return
  try {
    const file = e.target.files[0]
    if (!file) return
    e.target.value = ''
    if (file.size > 500000) throw new FormIssue('Размер формы не должен превышать 500 КБ.')
    const src = JSON.parse(await file.text())
    if (!admin() || !e.target.isConnected) return
    const external = Object.hasOwn(src, 'layoutVersion')
    const raw = external ? readStockForm(src) : src.form
    const f = pfNormalize(pfDefault(0), raw)
    if (
      (!external && src.version !== 1) ||
      !Object.hasOwn({ ...pfSizes, Пользовательский: 1, 'Лента термопринтера': 1 }, f.paper) ||
      f.columns < 1 ||
      f.columns > 12
    )
      throw Error()
    for (const k of Object.keys(pfParts)) {
      if (raw[k].length > 100) throw Error()
      f[k] = raw[k].map((v) => {
        if (v.key !== 'text' && !Object.hasOwn(pfNames(k === 'body'), v.key)) throw Error()
        return pfNormalize(pfField('text'), v)
      })
    }
    if (
      pfError(f) &&
      !(external && !f.body.length && pfError(f) === 'Добавьте поле в табличную часть формы.')
    )
      throw Error()
    const kinds = external ? [pfStockKind(src.docType)] :
      Object.keys(pfStockTypes).filter((k) => raw[pfStockTypes[k].flag] === true)
    if (kinds.length === 1) f[pfStockTypes[kinds[0]].flag] = true
    if (kinds.length > 1 || !pfMatches(f, pfSource?.k) ||
        (f.body.some((x) => x.key === 'before') && !f.countOnly))
      throw new FormIssue('Эта форма относится к другому виду документа.')
    let suffix = 1
    while (pfAll().some((t) => t.name === f.name)) f.name = raw.name + ' (' + ++suffix + ')'
    pfDraft = f
    pfOriginal = null
    pfIndex = -1
    go('pfEdit')
    if (!f.body.length) toast('Добавьте поле в табличную часть формы')
  } catch (error) {
    fail(error instanceof FormIssue ? error.message : 'Выберите форму Халк Байк (.json) или StoDo (.pf).')
  }
})

function qrPrint(value, x) {
  const matrix = new QRCodeWriter().encode(
    String(value),
    BarcodeFormat.QR_CODE,
    0,
    0,
    new Map([[EncodeHintType.CHARACTER_SET, 'UTF-8']]),
  )
  const n = matrix.getWidth(),
    size = x.widthMm || 20
  let path = ''
  for (let y = 0; y < n; y++)
    for (let i = 0; i < n; i++) if (matrix.get(i, y)) path += 'M' + i + ' ' + y + 'h1v1h-1z'
  return (
    '<svg class="pfQr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
    n +
    ' ' +
    n +
    '" style="width:' +
    size +
    'mm;height:auto;aspect-ratio:1" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="' +
    path +
    '"/></svg>'
  )
}
function pfQuantityTotal(d, key) {
  if (d.k === 'kit') return num(volume(d))
  const byUnit = new Map()
  for (const line of d.lines) {
    const unit = product(line.p).unit
    byUnit.set(unit, roundQty((byUnit.get(unit) || 0) + line[key]))
  }
  return Array.from(byUnit, ([unit, qty]) =>
    num(qty) + (byUnit.size > 1 ? ' ' + unit : '')).join(' · ')
}
function pfBuild(f, d) {
  if (!pfMatches(f, d.k)) throw Error('Выберите форму для этого вида документа.')
  const show = priced(d.k) && cashVisible(d.k),
    [w, h] = pfDimensions(f),
    roll = f.paper === 'Лента термопринтера'
  const cards = f.view === 'Карточки',
    cols = f.separate ? 1 : f.columns,
    full = (x) =>
      x
        .map((y) => y ?? '')
        .filter(Boolean)
        .join(' · ')
  const fields = f.body.filter((x) =>
    x.key === 'priceOut' ? cashVisible('sale') : show || !['price', 'sum'].includes(x.key))
  const withTotals = d.k !== 'kit' && fields.some((x) => x.totals && ['q', 'before', 'sum'].includes(x.key))
  if (show && Math.abs(total(d) - d.total) > 0.005)
    throw Error('Итог документа расходится с позициями. Проверьте сумму перед печатью.')
  if (!f.body.length) throw Error('Откройте настройки формы и добавьте столбцы таблицы.')
  if (!fields.length) throw Error('Для этой операции нет доступных полей.')
  const client = db.parties[d.party] || {}
  const visible = (x) =>
    (show || !['unitsPrice', 'total', 'paid', 'debt', 'discount', 'otherDebts'].includes(x.key)) &&
    !(d.k === 'kit' && (x.key === 'party' || x.key === 'buyer' || x.key.startsWith('party_')))
  const amount = (v) => formatValue(v || 0, 'print')
  const meta = {
    ...Object.fromEntries(columnList('docs').map((x) => [x.id, docFieldSummary(d, x.id)])),
    title:
      (pfStockTypes[d.k]?.heading || types[d.k][0]) +
      (d.cancel ? ' · Отменён' : ''),
    id: docNumber(d).slice(1),
    date: d.date.split('-').reverse().join('.'),
    wh: db.places[d.wh],
    party: client.name || d.job,
    company: pref.company,
    note: d.note,
    discount: d.discount + '%',
    units: pfQuantityTotal(d, 'q'),
    total: amount(d.total),
    paid: amount(d.paid),
    debt: amount(debt(d)),
    today: date(day()),
    now: date(day()) + ' ' + time(),
    buyer: full([client.name, client.address, client.tax, client.tel, client.email, client.bank]),
    otherDebts: amount(
      sum(
        db.docs.filter((y) => y.party === d.party && cashVisible(y.k)),
        debt,
      ),
    ),
  }
  for (const k of ['address', 'tax', 'tel', 'bank', 'email', 'note']) {
    if (k !== 'note') meta[k] = pref[k]
    meta['party_' + k] = client[k]
  }
  const fmt = (x, c = false) =>
    'text-align:' +
    (c ? x.cAlign : x.align) +
    ';font-weight:' +
    ((c ? x.cBold : x.bold) ? 700 : 400) +
    ';font-size:' +
    (c ? x.cSize : x.size) +
    'pt;'
  const renderInfo = (list) =>
    list
      .filter(visible)
      .map((x) =>
        x.key === 'text' && !x.text
          ? '<div style="' + fmt(x, true) + ';white-space:pre-wrap">' + esc(x.caption) + '</div>'
          : '<div class="pfInfo">' +
            (x.caption ? '<span style="' + fmt(x, true) + '">' + esc(pfCaption(x, d.k)) + '</span>' : '') +
            '<div style="' +
            fmt(x) +
            '">' +
            (x.key === 'logo'
              ? '<img src="' + logo + '" height="' + x.height + '">'
              : x.key === 'contact'
                ? esc(pref.company) + ' ' + printContacts()
                : esc(x.key === 'text' ? x.text : meta[x.key])) +
            '</div></div>',
      )
      .join('')
  const body = d.lines.map((l, i) => {
    const p = product(l.p)
    return {
      ...p,
      cat: folderName(p.cat),
      catPath: folderPath(p.cat),
      today: meta.today,
      now: meta.now,
      priceOut: p.sell,
      ...documentLineFields(d, l),
      num: i + 1,
      ...(d.k === 'count' ? { identity: p.sku || p.code, before: l.before, diff: lineDelta(d, l) } : {}),
      q: d.k === 'kit' ? lineDelta(d, l) : l.q,
      price: l.price,
      sum: round(l.q * l.price),
      barcode: p.code,
      qr: p.code,
    }
  })
  const sorted = fields.filter((x) => x.sort !== 'не сортировать')
  body.sort((a, b) => {
    for (const x of sorted) {
      const p = a[x.key],
        q = b[x.key],
        diff =
          typeof p === 'number'
            ? p - q
            : String(p || '').localeCompare(String(q || ''), 'ru', { numeric: true })
      if (diff) return x.sort === 'по возрастанию' ? diff : -diff
    }
    return 0
  })
  const cell = (x, p, i) => {
    if (x.key === 'qr') return p.code ? qrPrint(p.code, x) : ''
    if (x.key === 'barcode' && p.code) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      try {
        JsBarcode(svg, p.code, {
          format: x.format,
          displayValue: x.showCode,
          height: 48,
          margin: 10,
          ...(x.format === 'CODE93' ? { marginLeft: 12, marginRight: 12 } : {}),
        })
      } catch {
        throw Error('Код ' + p.code + ' не подходит для ' + x.format + '.')
      }
      svg.classList.add('pfBarcode')
      if (cards && !x.showCode) svg.setAttribute('preserveAspectRatio', 'none')
      if (x.widthMm) svg.style.width = x.widthMm + 'mm'
      if (x.heightMm) svg.style.height = x.heightMm + 'mm'
      if (x.widthMm || x.heightMm) svg.setAttribute('preserveAspectRatio', 'none')
      return svg.outerHTML
    }
    if (pfPhoto(x.key)) {
      const photo = photosOf(p)[x.key === 'photo' ? 0 : Number(x.key.slice(5)) - 1]
      return /^data:image\/(png|jpeg|webp);base64,/i.test(photo || '')
        ? '<img ' +
            (x.square
              ? 'style="width:100%;aspect-ratio:1;object-fit:contain"'
              : 'height="' + x.height + '"') +
            ' src="' +
            esc(photo) +
            '">'
        : ''
    }
    if (['before', 'diff'].includes(x.key)) return esc(num(p[x.key]))
    return esc(
      x.key === 'text'
        ? x.text
        : x.key === 'num'
          ? i + 1
          : x.key === 'q'
            ? (d.k === 'kit' && p.q > 0 ? '+' : '') + num(p.q)
            : ['sum', 'price', 'priceOut'].includes(x.key)
              ? amount(p[x.key])
              : p[x.key],
    )
  }
  const rows = []
  if (cards) {
    let line = [],
      count = 0
    for (const [i, p] of body.entries()) {
      const copies = f.byCount ? Math.abs(p.q) : 1
      if (!Number.isInteger(copies) || copies + count > 500)
        throw Error('Для печати по количеству нужны целые значения до 500 этикеток за раз.')
      count += copies
      const label =
        '<div class="pfCard">' +
        fields
          .map(
            (x) =>
              '<div style="' +
              fmt(x) +
              '">' +
              (x.caption ? '<span style="' + fmt(x, true) + '">' + esc(x.caption) + ' </span>' : '') +
              cell(x, p, i) +
              '</div>',
          )
          .join('') +
        '</div>'
      for (let j = 0; j < copies; j++) {
        line.push(label)
        if (line.length === cols) {
          rows.push(line.join(''))
          line = []
        }
      }
    }
    if (line.length) rows.push(line.join(''))
  } else {
    body.forEach((p, i) =>
      rows.push(
        '<tr>' +
          fields
            .map(
              (x) =>
                '<td style="' +
                fmt(x) +
                (x.wrap ? '' : 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;') +
                '">' +
                cell(x, p, i) +
                '</td>',
            )
            .join('') +
          '</tr>',
      ),
    )
    if (withTotals)
      rows.push(
        '<tr>' +
          fields
            .map(
              (x) =>
                '<td style="' +
                fmt(x) +
                '">' +
                (!x.totals
                  ? ''
                  : x.key === 'q'
                    ? esc(meta.units)
                    : x.key === 'before'
                      ? esc(pfQuantityTotal(d, 'before'))
                    : x.key === 'sum'
                      ? amount(sum(body, (x) => x.sum))
                      : '') +
                '</td>',
            )
            .join('') +
          '</tr>',
      )
  }
  const rendered = cards ? rows.map((t) => '<div class="pfCards">' + t + '</div>') : rows
  if (!rendered.length) throw Error('Нет позиций для печати.')
  const custom = roll ? 'auto' : w + 'mm ' + h + 'mm'
  const css =
    '<style>@media print{@page{size:' +
    custom +
    ';margin:0}html,body{height:auto!important;overflow:visible!important;margin:0!important;padding:0!important}.pfSheet{break-after:page}.pfSheet:last-child{break-after:auto}}.pfSheet{font:12pt/1.26 Arial,sans-serif;color:#111;box-sizing:border-box;overflow-wrap:anywhere;display:flex;flex-direction:column;width:' +
    w +
    'mm;' +
    (roll ? '' : 'height:' + h + 'mm;') +
    'background:white;padding:' +
    f.top +
    'mm ' +
    f.right +
    'mm ' +
    f.bottom +
    'mm ' +
    f.left +
    'mm;print-color-adjust:exact}.pfSheet>*{flex:none}.pfSheet .pfInfo{display:flex;padding:1mm 0;gap:3mm}.pfSheet .pfInfo>span{max-width:48%}.pfSheet .pfInfo>div{flex:1;min-width:0}.pfSheet table{width:100%;border-collapse:collapse;table-layout:fixed}.pfSheet table td,.pfSheet table th{border:0;padding:' +
    (roll ? '0.65mm 0.25mm' : '1mm') +
    ';' +
    (f.grid === 'Сетка'
      ? 'border:0.25mm solid #aaa'
      : f.grid === 'Горизонтальные'
        ? 'border-bottom:0.25mm solid #aaa'
        : '') +
    '}.pfSheet th{background:#eee}' +
    (f.zebra ? '.pfSheet tr:nth-child(even){background:#f4f4f4}' : '') +
    '.pfSheet svg,.pfSheet img{max-width:100%}.pfSheet svg{height:auto}.pfCards{display:grid;grid-template-columns:repeat(' +
    cols +
    ',minmax(0,1fr))}.pfCard{padding:3mm;min-width:0;text-align:center}.pfCard>div{min-height:1.26em}.pfCard svg{display:block;width:100%;height:15mm;margin:1mm auto}.pfPageNum{margin-top:auto}</style>'
  const top = renderInfo(f.head),
    bottom =
      (show &&
      d.discount &&
      f.foot.some((x) => x.key === 'total') &&
      !f.foot.some((x) => x.key === 'discount')
        ? renderInfo([pfField('discount', 'Скидка')])
        : '') + renderInfo(f.foot),
    head = cards
      ? ''
      : '<table><thead><tr>' +
        fields
          .map(
            (x) =>
              '<th style="width:' +
              (x.width * 100) / fields.reduce((n, x) => n + x.width, 0) +
              '%;' +
              fmt(x, true) +
              '">' +
              esc(x.caption).replace(/[\\/]/g, '$&<wbr>') +
              '</th>',
          )
          .join('') +
        '</tr></thead><tbody>'
  const html = (from, to, n) =>
    '<section class="pfSheet">' +
    (d.previewDraft?'<div style="font-size:10pt;text-align:center;padding:1mm 0;border-bottom:1px solid">Черновик · документ не проведён</div>':'') +
    (n === 1 || f.repeatHead ? top : '') +
    head +
    rendered.slice(from, to).join('') +
    (cards ? '' : '</tbody></table>') +
    (to === rendered.length || f.repeatFoot ? bottom : '') +
    (f.pages && !roll ? '<div style="' + fmt(f) + '" class="pfPageNum">' + n + '</div>' : '') +
    '</section>'
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;left:-5000px;visibility:hidden;top:0'
  document.body.append(probe)
  let start = 0,
    printStyle = css,
    pages = []
  try {
    probe.innerHTML = css + '<div></div>'
    const test = probe.lastElementChild
    while (start < rendered.length) {
      let lo = start,
        hi = cards && f.separate ? start + 1 : roll ? rendered.length : Math.min(start + 120, rendered.length)
      while (lo < hi) {
        const mid = roll ? hi : Math.ceil((lo + hi) / 2)
        test.innerHTML = html(start, mid, pages.length + 1)
        const el = test.firstElementChild
        if (roll || el.scrollHeight <= el.clientHeight + 1) lo = mid
        else hi = mid - 1
      }
      if (
        !cards &&
        withTotals &&
        lo === rendered.length - 1 &&
        lo - start > 1
      )
        lo--
      if (lo === start)
        throw Error('Строка не помещается на странице. Измените формат бумаги или размер шрифта.')
      // Рулонный чек требует явного размера листа, иначе браузер печатает на Letter.
      if (roll) {
        const height = Math.ceil((test.firstElementChild.scrollHeight * 25.4) / 96) + 2
        printStyle = css.replace('@page{size:auto;', '@page{size:' + w + 'mm ' + height + 'mm;')
      }
      pages.push(html(start, lo, pages.length + 1))
      start = lo
    }
  } finally {
    probe.remove()
  }
  return printStyle + pages.join('')
}
function pfPreview() {
  terminal(
    'Предпросмотр',
    icon('pfZoom', 'ZoomIn', 'Увеличить страницу') + icon('pfPrintReady', 'Printer', 'Печать или PDF'),
    '<div id="pfPreview">' + pfOutput + '</div>',
    '',
    '',
    '',
    'back',
  )
  const wrapper = $('#pfPreview')
  let enlarged = false
  const zoom = $('[data-a="pfZoom"]')
  zoom.onclick = (event) => {
    event.stopPropagation()
    enlarged = !enlarged
    zoom.innerHTML = I(enlarged ? 'ZoomOut' : 'ZoomIn', 20)
    const title = enlarged ? 'Уместить страницу' : 'Увеличить страницу'
    zoom.title = title
    zoom.setAttribute('aria-label', title)
    wrapper.classList.toggle('originalSize', enlarged)
    resize()
    if (!enlarged) wrapper.scrollLeft = 0
  }
  const resize = () => {
    if (!wrapper.isConnected) return obs.disconnect()
    const sheets = [...wrapper.querySelectorAll('.pfSheet')]
    for (const el of sheets) {
      el.style.zoom = '1'
      el.style.zoom = enlarged ? 1 : Math.min(1, (wrapper.clientWidth - 24) / el.offsetWidth)
    }
  }
  const obs = new ResizeObserver(resize)
  obs.observe(wrapper)
  resize()
}

function pfScene(key) {
  if (['buyerPrint', 'buyerTemplate', 'vendorPrint', 'vendorTemplate'].includes(key) &&
      window.frameElement?.hasAttribute('data-comparison') && dir()) {
    const vendor = key.startsWith('vendor')
    const base = findDoc(vendor ? 127 : 123)
    if (!base || !base.lines.length) return false
    const l = base.lines[0]
    newDoc(vendor ? 'vendor' : 'back')
    Object.assign(doc, {
      origin: base.id,
      party: base.party,
      wh: base.wh,
      discount: base.discount,
      note: 'По документу ' + docNumber(base),
      lines: [{ ...l, q: 1 }],
    })
    doc.total = total(doc)
    render()
    db.printForms = [pfDefault(vendor ? 8 : 7)]
    pfSource = draftSnapshot()
    if (key.endsWith('Print')) pfSelect(pfSource)
    else {
      pfManage()
      pfEdit(0)
    }
    return true
  }
  if (['countPrint', 'countTemplate', 'countSheet', 'countPhoto', 'countHeaders'].includes(key) &&
      window.frameElement?.hasAttribute('data-comparison') && dir()) {
    newDoc('count')
    doc.lines = active().slice(0, 3).map((p, i) => ({
      p: p.id, before: stock(p), q: i ? stock(p) : Math.max(0, stock(p) - 1), price: 0, buy: p.buy,
    }))
    render()
    if (key === 'countPrint') {
      doAction('editMenu')
      return true
    }
    const form = pfDefault(6)
    if (key === 'countHeaders') {
      form.body = [
        pfField('before', 'Учётное количество'),
        { ...pfField('photo9', 'Изображение 9'), square: true },
        pfField('catPath', 'Группа и подгруппа'),
        pfField('priceOut', 'Штрих-код'),
        pfField('photo', 'Изображение'),
        pfField('photo2', 'Штрих-код'),
      ]
    }
    if (key === 'countPhoto')
      form.body.push({ ...pfField('photo9', 'Изображение 9'), square: true })
    db.printForms = [form]
    pfSource = draftSnapshot()
    pfManage()
    if (key === 'countSheet') doAction('pfOpen:0')
    else {
      pfEdit(0)
      if (key === 'countPhoto') doAction('pfLine:body:5')
    }
    return true
  }
  if (
    ![
      'incomingPF',
      'pdfChooser',
      'onlineForms',
      'afterInvoice',
      'invoiceMenu',
      'invoiceOpen',
      'invoiceTop',
      'invoiceBody',
      'invoiceQty',
      'invoiceQR',
      'invoiceBars',
      'invoicePhoto',
      'invoiceLogo',
      'invoiceFoot',
      'pfNew',
      'pfCustom',
      'pfViews',
      'pfFieldTop',
      'pfText',
      'invoicePdfReady',
      'pfRollLive',
      'pfCheckLive',
      'pfBalanceLive',
      'pfSheetsLive',
    ].includes(key)
  )
    return false
  go('docs')
  const d =
    (key === 'incomingPF' && db.docs.find((x) => x.k === 'inc')) ||
    db.docs.find((x) => x.k === 'sale' && x.lines.some((l) => product(l.p)?.code)) ||
    db.docs.find((x) => x.k === 'inc')
  if (window.frameElement?.hasAttribute('data-comparison')) {
    db.printForms = [pfDefault(0)]
    Object.assign(product(0), { name: 'NGK CR7HSA', code: '2000000000015' })
    Object.assign(d, {
      k: key === 'incomingPF' ? 'inc' : 'sale',
      lines: [{ p: 0, q: key === 'incomingPF' ? 12 : 2, price: 0, buy: 0 }],
      total: 0,
      paid: 0,
      discount: 0,
      date: '2026-12-26',
    })
  }
  go('doc', d.id)
  pfSource = d
  const catalog = { pfRollLive: 2, pfCheckLive: 4, pfBalanceLive: 5, pfSheetsLive: 1 }
  if (Object.hasOwn(catalog, key) && window.frameElement?.hasAttribute('data-comparison')) {
    if (key === 'pfBalanceLive' || key === 'pfCheckLive') {
      d.lines[0].price = 370
      d.total = 740
      d.paid = 500
    }
    db.printForms = pfCatalog.map((_, i) => pfDefault(i))
    doAction('pfView:' + catalog[key])
    return true
  }
  if (key === 'pdfChooser') pfSelect(d)
  else {
    pfManage()
    if (!pfAll().length) pfAll().push(pfDefault(0))
    if (key === 'onlineForms') doAction('pfTab:1')
    else if (key === 'incomingPF') doAction('pfMore:0')
    else if (key === 'invoiceMenu') doAction('pfMore:0')
    else if (key === 'invoiceOpen') doAction('pfOpen:0')
    else if (key === 'invoicePdfReady') doAction('pfView:0')
    else if (key !== 'afterInvoice') {
      pfEdit(key.startsWith('pf') ? -1 : 0)
      if (key === 'pfCustom') {
        Object.assign(pfDraft, {
          paper: 'Пользовательский',
          w: 83,
          h: 83,
          pages: false,
          left: 4,
          top: 4,
          right: 4,
          bottom: 4,
        })
        refresh()
      }
      if (['invoiceBody', 'invoiceFoot', 'pfViews'].includes(key)) {
        $('#pf-' + (key === 'invoiceFoot' ? 'foot' : 'body')).scrollIntoView()
      }
      const media = { invoiceQR: 'qr', invoiceBars: 'barcode', invoicePhoto: 'photo', invoiceLogo: 'logo' }
      if (Object.hasOwn(media, key)) {
        doAction(key === 'invoiceLogo' ? 'pfLine:head:1' : 'pfLine:body:2')
        const input = $('.pfForm [name=key]')
        input.value = media[key]
        input.dispatchEvent(new Event('input', { bubbles: true }))
        $('.body').scrollTop = 0
      }
      if (key === 'invoiceQty' && pfDraft.body.length)
        doAction('pfLine:body:' + Math.min(3, pfDraft.body.length - 1))
      if (key === 'pfFieldTop' || key === 'pfText') {
        pfDraft.name = 'Этикетка'
        doAction('pfLine:head:-1')
        if (key === 'pfText') {
          pfDraftLine.key = 'text'
          refresh()
        }
      }
    }
  }
  return true
}
