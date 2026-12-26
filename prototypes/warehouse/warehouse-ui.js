// Плитки разделов. Назначения сохраняются по учебной роли, недоступные действия убираются при каждом открытии.
function shortcuts() {
  const list = [
    ['catalog', 'Товары', 'Boxes'],
    ['docs', 'Документы', 'FileText'],
    ['reports', 'Отчёты', 'ChartNoAxesCombined'],
    ...menu(),
    ['scan', 'Сканировать', 'ScanBarcode'],
    ['locations', 'Выбор склада', 'MapPin'],
    ...ops().map((k) => [
      'new:' + k,
      { inc: 'Новый приход', sale: 'Новый расход' }[k] || types[k][0],
      types[k][1],
    ]),
  ]
  return new Map(list.map(([k, t, i]) => [k, { t, i }]))
}
function board() {
  const choices = shortcuts()
  const order = pref['layout' + role] || defaultTiles
  const values = order.map((k) => (choices.has(k) ? k : ''))
  return values.some(Boolean) ? values : defaultTiles.map((k) => (choices.has(k) ? k : ''))
}
function boardHtml(data, wide, editing = false) {
  const choices = shortcuts(),
    rows = myDocs()
  const notes = {
    catalog: active().length + ' позиций',
    docs: rows.length + ' записей',
    'new:sale': 'Продажа',
    'new:inc': 'На склад',
  }
  const cells = data.map((k, i) => {
    const entry = choices.get(k)
    if (!entry && !editing) return ''
    const label = entry?.t || 'Назначить'
    const tag = editing ? I('Pencil', 15) : notes[k] ? '<small>' + notes[k] + '</small>' : ''
    return btn(
      editing ? 'slot:' + i : k,
      I(entry?.i || 'Plus', editing ? 20 : 27) + '<span>' + label + '</span>' + tag,
      '',
      'launch ' + (!entry ? 'vacant ' : k === 'new:inc' ? 'addStock' : k === 'new:sale' ? 'takeStock' : ''),
      editing ? 'Плитка ' + (i + 1) + ' · ' + label : label,
    )
  })
  return (
    '<div class="launchBoard ' +
    (editing ? 'editing' : '') +
    '"><div class="major">' +
    cells.slice(0, wide).join('') +
    '</div><div class="minor">' +
    cells.slice(wide).join('') +
    '</div></div>'
  )
}
let layoutDraft, wideDraft
function layoutPanel(first = true) {
  if (first) {
    layoutDraft = board()
    wideDraft = pref['wide' + role] || 8
  }
  sheet(
    'Главный экран',
    filter(
      [
        [8, '8 крупных'],
        [4, '4 крупных'],
      ],
      'density',
      wideDraft,
    ) +
      boardHtml(layoutDraft, wideDraft, true) +
      actionRow(btn('defaultBoard', 'Сбросить') + primary('applyBoard', 'Сохранить', 'Check')),
    'layout',
  )
}
let slotIndex = 0
function slotPanel(i) {
  slotIndex = i
  sheet(
    'Действие плитки',
    goLink('keepBoard', 'К раскладке') +
      card(
        row('placeSlot', 'Не показывать', '', 'EyeOff') +
          [...shortcuts()]
            .map(([key, v]) =>
              row(
                'placeSlot:' + key,
                v.t,
                layoutDraft.includes(key) && layoutDraft.indexOf(key) !== i ? 'Поменять местами' : '',
                v.i,
                layoutDraft[i] === key ? I('Check') : '',
              ),
            )
            .join(''),
      ),
  )
}
function operationMenu() {
  const captions = {
    inc: 'Принять на склад',
    sale: 'Отгрузить покупателю',
    move: 'Между складами',
    loss: 'Вывести из остатков',
    count: 'Сверить фактическое количество',
    back: 'Принять обратно',
    vendor: 'Отправить поставщику',
    order: 'Запросить поставку',
    quote: 'Зафиксировать заказ',
  }
  const sections = [
    ['Движение товаров', ['inc', 'sale', 'move', 'loss']],
    ['Пересчёт', ['count']],
    ['Возвраты', ['back', 'vendor']],
    ['Заказы', ['order', 'quote']],
  ]
  sheet(
    'Новая операция',
    sections
      .map(([t, keys]) => {
        const allowed = keys.filter(permit)
        return allowed.length
          ? block(
              t,
              allowed
                .map((k) =>
                  row('new:' + k, types[k][0], captions[k], types[k][1], '', k === 'inc' ? 'good' : ''),
                )
                .join(''),
            )
          : ''
      })
      .join(''),
  )
}
function movement(p) {
  const entries = myDocs().filter((d) => !order(d.k) && d.lines.some((l) => l.p === p.id))
  let net = 0
  const lines = entries
    .map((d) => {
      const l = d.lines.find((l) => l.p === p.id)
      const delta =
        d.k === 'count'
          ? roundQty(l.q - l.before)
          : d.k === 'move' && d.to === db.wh
            ? l.q
            : types[d.k][2] * l.q
      if (!d.cancel) net += delta
      return row(
        'doc:' + d.id,
        types[d.k][0] + ' №' + d.id,
        date(d.date) + ' · ' + esc(staff[d.who]),
        types[d.k][1],
        d.cancel
          ? chip('Отменён')
          : '<strong class="' +
              (delta > 0 ? 'good' : '') +
              '">' +
              (delta > 0 ? '+' : '') +
              itemQty(p, delta) +
              '</strong>',
      )
    })
    .join('')
  const opening = roundQty(stock(p) - net)
  sheet(
    'Движение товара',
    row('', esc(p.name), esc(warehouse()), art(p), '<b>' + itemQty(p) + '</b>') +
      card(
        (lines || empty('Движений пока нет')) +
          (opening
            ? row('', 'До этих операций', 'По разнице с остатком', 'History', itemQty(p, opening))
            : ''),
      ),
  )
}
function actionsFor(p) {
  const k = ':' + p.id
  sheet(
    esc(p.name),
    card(
      row('movement' + k, 'Движение товара', esc(p.sku), 'History') +
        row('where' + k, 'Наличие на складах', itemQty(p) + ' здесь', 'Warehouse') +
        (canEdit()
          ? row('regroup' + k, 'Переместить в группу', esc(p.cat), 'Folder') +
            row('edit' + k, 'Изменить товар', '', 'Pencil')
          : '') +
        row('label' + k, 'Этикетка', '', 'Barcode') +
        (dir() ? row('shelve' + k, 'В архив', 'История останется в документах', 'Archive') : ''),
    ),
  )
}
function catalogEntry(p) {
  const line = partRow(
    p,
    selecting ? 'mark' : choosing ? 'line' : 'part',
    selecting ? I(checked.has(p.id) ? 'CircleCheck' : 'CirclePlus', 23) : null,
  )
  if (!admin() || selecting || choosing || route !== 'catalog' || pref.grid) return line
  return (
    '<div class="gesture" data-item="' +
    p.id +
    '"><div class="behind" inert>' +
    icon('movement:' + p.id, 'History', 'Движение') +
    (canEdit()
      ? icon('regroup:' + p.id, 'Folder', 'В группу') + icon('edit:' + p.id, 'Pencil', 'Изменить')
      : '') +
    '</div><div class="face">' +
    line +
    icon('actions:' + p.id, 'MoreHorizontal', 'Действия · ' + p.name) +
    '</div></div>'
  )
}
function reveal(el) {
  for (const g of $$('.gesture.open')) {
    g.classList.remove('open')
    g.querySelector('.behind').inert = true
  }
  if (el) {
    const area = el.querySelector('.behind')
    el.style.setProperty('--shift', -area.offsetWidth + 'px')
    el.classList.add('open')
    area.inert = false
  }
}
let touch = null,
  swallow = null
document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.gesture')
  if (!el || !el.classList.contains('open')) reveal()
  if (!el || e.button !== 0 || !e.target.closest('.face .line')) return
  const t = { el, x: e.clientX, y: e.clientY, id: e.pointerId }
  touch = t
  t.timer = setTimeout(() => {
    if (touch !== t || !el.isConnected) return
    swallow = el
    touch = null
    actionsFor(product(+el.dataset.item))
  }, 520)
})
document.addEventListener('pointermove', (e) => {
  if (!touch || e.pointerId !== touch.id) return
  const x = e.clientX - touch.x,
    y = e.clientY - touch.y
  if (Math.hypot(x, y) > 9) clearTimeout(touch.timer)
  if (Math.abs(y) > 14 && Math.abs(y) > Math.abs(x)) touch = null
})
document.addEventListener('pointerup', (e) => {
  if (!touch || e.pointerId !== touch.id) return
  const { x, y, timer, el } = touch
  clearTimeout(timer)
  touch = null
  const dx = e.clientX - x
  if (Math.abs(dx) > Math.max(38, Math.abs(e.clientY - y)) || el.classList.contains('open')) {
    swallow = el
    reveal(dx < -38 ? el : null)
  }
})
document.addEventListener('pointercancel', () => {
  clearTimeout(touch?.timer)
  touch = null
})
document.addEventListener(
  'pointerdown',
  () => {
    swallow = null
  },
  true,
)
document.addEventListener(
  'click',
  (e) => {
    if (swallow && e.detail && swallow.contains(e.target)) {
      e.stopImmediatePropagation()
      e.preventDefault()
    }
    swallow = null
  },
  true,
)
document.addEventListener('contextmenu', (e) => {
  const el = e.target.closest('.gesture')
  if (el) {
    e.preventDefault()
    actionsFor(product(+el.dataset.item))
  }
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') reveal()
})
function checkArchive(p) {
  if (
    p.stock.some(Boolean) ||
    p.issued ||
    db.cart.some((l) => l.p === p.id) ||
    db.drafts?.some((d) => d.lines.some((l) => l.p === p.id)) ||
    db.docs.some((d) => order(d.k) && !d.cancel && !d.fulfilled && d.lines.some((l) => l.p === p.id))
  )
    return 'Товар есть на складе, в выдаче, черновике или открытом заказе.'
  return ''
}
function chooseBatch() {
  sheet(
    'Пакетное сканирование',
    card(
      row('batchmode:ask', 'Выбирать количество', 'Открывать строку после каждого кода', 'List') +
        row('batchmode:one', 'Добавлять по одной', 'Повторный код требует проверки', 'CirclePlus'),
    ),
  )
}
function beginBatch() {
  if (batch) {
    batch = false
    return refresh()
  }
  if (!pref['asked' + role]) return chooseBatch()
  batch = true
  refresh()
}
function runAction(a, s, n) {
  if (a === 'batchmode') {
    pref['auto' + role] = s === 'one'
    pref['asked' + role] = true
    save()
    batch = true
    return refresh()
  }
  if (!admin()) return deny()
  const p = product(n)
  switch (a) {
    case 'density':
      wideDraft = n
      return layoutPanel(false)
    case 'slot':
      return slotPanel(n)
    case 'placeSlot': {
      if (s && !shortcuts().has(s)) return deny()
      const prev = layoutDraft.indexOf(s)
      if (s && prev !== -1) layoutDraft[prev] = layoutDraft[slotIndex]
      layoutDraft[slotIndex] = s
      return layoutPanel(false)
    }
    case 'keepBoard':
      return layoutPanel(false)
    case 'defaultBoard':
      layoutDraft = defaultTiles.map((k) => (shortcuts().has(k) ? k : ''))
      wideDraft = 8
      return layoutPanel(false)
    case 'applyBoard':
      if (!layoutDraft.some(Boolean)) return fail('Назначьте хотя бы одно действие.')
      pref['layout' + role] = layoutDraft.slice()
      pref['wide' + role] = wideDraft
      save()
      return refresh()
    case 'actions':
      return actionsFor(p)
    case 'movement':
      return movement(p)
    case 'where':
      return sheet(
        'Наличие на складах',
        row('', esc(p.name), esc(p.sku), art(p)) +
          box(bill(db.places.map((name, i) => [esc(name), itemQty(p, stock(p, i))]))),
      )
    case 'regroup':
      if (!canEdit()) return deny()
      checked = new Set([n])
      return doAction('bulkcat')
    case 'shelve':
      if (!dir()) return deny()
      if (checkArchive(p))
        return sheet('Нельзя убрать товар', note(checkArchive(p)) + primary('shut', 'Понятно'))
      return confirmSheet(
        'Убрать в архив?',
        esc(p.name) + ' исчезнет из каталога. Вернуть товар можно через настройки.',
        'archiveok:' + n,
        'Убрать',
      )
    case 'archiveok':
      if (!dir() || checkArchive(p)) return deny()
      p.hidden = true
      record('Товар в архиве · ' + p.name)
      return refresh()
    case 'restoreitem':
      if (!dir()) return deny()
      p.hidden = false
      record('Возвращён в каталог · ' + p.name)
      return refresh()
    case 'archived':
      if (!dir()) return deny()
      return sheet(
        'Архив товаров',
        card(
          db.items
            .filter((x) => x.hidden)
            .map((x) => row('restoreitem:' + x.id, esc(x.name), 'Вернуть в каталог', 'RotateCcw'))
            .join('') || empty('Архив пуст'),
        ),
      )
    case 'fields':
      if (!canEdit()) return deny()
      return sheet(
        'Поля товаров',
        card(
          Object.entries(optionalFields)
            .map(([k, t]) => toggle('show_' + k, t, '', pref['show_' + k] !== false))
            .join(''),
        ) + primary('shut', 'Готово', 'Check'),
      )
    case 'pinReport':
      pref['pin' + role + s] = !pref['pin' + role + s]
      save()
      return doAction('chooseReport')
  }
}
const defaultTiles = [
  'catalog',
  'docs',
  'reports',
  'expenses',
  'new:inc',
  'new:sale',
  'scan',
  'new:count',
  'people',
  'stock',
  'setup',
  'new:move',
]
const optionalFields = {
  photo: 'Фотография',
  alt: 'Дополнительные коды',
  tags: 'Метки',
  fit: 'Совместимость',
  field: 'Дополнительное поле',
  note: 'Описание',
  expiry: 'Срок годности',
}

function updateFieldVisibility() {
  if (route !== 'edit') return
  for (const k of Object.keys(optionalFields)) {
    const input = k === 'photo' ? $('#image') : $('main [name="' + k + '"]')
    const label = input?.closest('label')
    if (label) label.hidden = pref['show_' + k] === false
    if (k === 'photo' && $('#photo')) $('#photo').hidden = pref.show_photo === false
  }
}

function calculator() {
  const panel = $('#packMath')
  if (panel) {
    panel.remove()
    $('#qty').focus()
    return
  }
  const input = $('#qty')
  if (!input) return
  $('.qtyTools').insertAdjacentHTML(
    'afterend',
    '<div class="packMath" id="packMath">' +
      inp('packs', 'Упаковок', '1', '', 'number', 'min="1" max="999999"') +
      I('X', 16) +
      inp('perPack', 'В каждой', input.value || 1, '', 'number', 'min="0" max="999999" step="any"') +
      '</div>',
  )
  const update = () => {
    const packs = Number($('[name=packs]').value),
      per = Number($('[name=perPack]').value)
    input.value =
      Number.isInteger(packs) && packs > 0 && validQty(product(part), per)
        ? String(roundQty(packs * per))
        : ''
    checkQty()
  }
  $('#packMath').addEventListener('input', update)
  $('[name=packs]').select()
}
document.addEventListener('input', (e) => {
  if (e.target.id === 'qty') $('#packMath')?.remove()
})
document.addEventListener('click', (e) => {
  if (['minus', 'plus'].includes(e.target.closest('[data-a]')?.dataset.a)) $('#packMath')?.remove()
})
$('dialog').addEventListener('cancel', () => {
  if (modal === 'readProduct') stop()
})
