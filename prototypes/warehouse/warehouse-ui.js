// Плитки разделов. Назначения сохраняются по учебной роли, недоступные действия убираются при каждом открытии.
function shortcuts() {
  if (!admin())
    return new Map(
      Object.entries({
        catalog: { t: 'Товары', i: 'PackageOpen' },
        history: { t: 'Мои выдачи', i: 'History' },
        scan: { t: 'Сканировать', i: 'ScanBarcode' },
        basket: { t: 'Набор деталей', i: 'ShoppingBasket' },
        setup: { t: 'Настройки', i: 'Settings' },
        guide: { t: 'Справка', i: 'CircleHelp' },
      }),
    )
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
  list.push(
    ['suppliers', 'Поставщики', 'Truck'],
    ['buyers', 'Покупатели', 'UserRound'],
    ['support', 'Нужна помощь?', 'CircleHelp'],
    ['guide', 'Справка', 'CircleHelp'],
  )
  return new Map(list.map(([k, t, i]) => [k, { t, i }]))
}
function initialBoard() {
  const spare = ['stock', 'new:move', 'new:count', 'groups', 'orders', 'labels', 'people'].filter((k) =>
    shortcuts().has(k),
  )
  return defaultTiles.map((k) => (shortcuts().has(k) ? k : spare.shift() || ''))
}
function board() {
  if (!admin()) return mechanicTiles
  const choices = shortcuts()
  const order = pref['layout' + role] || initialBoard()
  const values = order.map((k) => (choices.has(k) ? k : ''))
  return values.some(Boolean) ? values : initialBoard()
}
// Геометрия пиктограмм рассчитана на квадрат 54 × 54 внутри крупных кнопок.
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
  const units = new Set(items.filter((p) => stock(p) > 0).map((p) => p.unit))
  const notes = {
    catalog: units.size > 1 ? items.length + ' поз.' : num(sum(items, (p) => stock(p))),
    docs:
      myDocs().filter((d) => !order(d.k)).length +
      (db.drafts || []).filter((d) => inStore(d.wh) && permit(d.k) && !order(d.k)).length,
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
function overview() {
  const config = admin()
    ? icon('quick', 'LayoutGrid', 'Настроить главный экран')
    : icon('setup', 'Settings', 'Настройки сканера')
  const head =
    '<div class="launchHead">' +
    icon('drawer', 'Menu', 'Меню') +
    '<button data-a="locations" class="launchPlace"><strong>Халк Байк</strong><span><span>' +
    esc(warehouse()) +
    '</span>' +
    I('ChevronDown', 12) +
    '</span></button>' +
    config +
    '</div>'
  $('main').innerHTML =
    '<div class="launchHome body" data-route="home"><div class="launchWidth">' +
    head +
    (db.offline ? btn('online', 'Нет связи · Восстановить', 'WifiOff', 'offline') : '') +
    boardHtml(board(), pref['wide' + role] || 8) +
    '</div><div class="error" role="alert"></div></div>'
}
function warehouseMenu() {
  const list = shortcuts()
  const sections = admin()
    ? [
        ['catalog', 'docs', 'expenses', 'reports'],
        ['suppliers', 'buyers', 'stock'],
        ['setup', 'support', 'guide'],
      ]
    : [mechanicTiles, ['setup', 'guide']]
  const rows = sections.map((keys) =>
    keys
      .filter((k) => list.has(k))
      .map((k) => btn(k, launchSymbol(k, list.get(k).i) + list.get(k).t, '', 'drawerItem'))
      .join(''),
  )
  sheet(
    'Халк Байк',
    '<div class="drawerBody">' +
      btn('root:home', 'Главное меню', 'Home', 'drawerItem') +
      '<hr>' +
      rows.join('<hr>') +
      (admin() ? btn('more', 'Все разделы', 'LayoutGrid', 'drawerItem') : '') +
      '<hr>' +
      btn('profile', esc(user()) + ' · ' + roleName(), 'UserRound', 'drawerItem') +
      '</div>',
    'drawer',
  )
}
function warehouseHelp(a) {
  const support = a === 'support'
  const rows = support
    ? [
        ['manual', 'Не читается штрихкод', 'Ввести код вручную', 'Keyboard'],
        ['catalog', 'Не могу найти товар', 'Поиск по артикулу или названию', 'Search'],
        ['locations', 'Не тот склад', 'Сменить склад', 'Warehouse'],
      ]
    : admin()
      ? [
          ['lessonIntro', 'Обзор склада', '', 'LayoutGrid'],
          ...(dir() ? [['lesson','Пройти обучение','','BookOpen']] : []),
          ['operations', 'Создать документ', 'Приход, расход, пересчёт или возврат', 'FileText'],
          ['quick', 'Изменить плитки', 'Выбрать размер и назначение', 'LayoutGrid'],
          ['setup', 'Настроить склад', 'Поля, сканер и документы', 'Settings'],
        ]
      : [
          ['scan', 'Считать штрихкод', 'Укажите количество и добавьте деталь в набор', 'ScanBarcode'],
          ['basket', 'Забрать детали', 'Выберите ремонт и подтвердите выдачу', 'ShoppingBasket'],
          ['history', 'Проверить выдачу', 'Откройте нужный документ', 'History'],
        ]
  sheet(support ? 'Нужна помощь?' : 'Справка', card(rows.map((r) => row(...r)).join('')))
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
    kit: 'Собрать комплект из компонентов',
    count: 'Сверить фактическое количество',
    back: 'Принять обратно',
    vendor: 'Отправить поставщику',
    order: 'Запросить поставку',
    quote: 'Зафиксировать заказ',
  }
  const sections = [
    ['Движение товаров', ['inc', 'sale', 'move', 'loss']],
    ['Производство и пересчёт', ['kit', 'count']],
    ['Возвраты', ['back', 'vendor']],
    ['Заказы', ['order', 'quote']],
  ]
  sheet(
    'Добавить документ',
    '<div class="docActions">' +
      sections
        .map(([t, keys]) => {
          const allowed = keys.filter(permit)
          return allowed.length
            ? block(
                t,
                allowed
                  .map((k) =>
                    row(
                      'new:' + k,
                      k === 'sale' ? 'Расход' : types[k][0],
                      captions[k],
                      types[k][1],
                      I('Plus', 18),
                      k === 'inc' ? 'good' : '',
                    ),
                  )
                  .join(''),
              )
            : ''
        })
        .join('') +
      '</div>',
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
          : d.k === 'move' && aggregate()
            ? 0
            : d.k === 'move' && d.to === db.wh
              ? l.q
              : lineDelta(d, l)
      if (!d.cancel) net += delta
      return row(
        'doc:' + d.id,
        docLabel(d),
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
function actionsFor(p, held = false) {
  const k = ':' + p.id
  sheet(
    esc(p.name),
    held
      ? '<div class="holdActions">' +
          (canEdit() ? btn('regroup' + k, 'Переместить в группу') : '') +
          btn('movement' + k, 'Движения товара') +
          btn('where' + k, 'Наличие на складах') +
          (dir() ? btn('shelve' + k, 'В архив') : '') +
          '</div>'
      : card(
          row('movement' + k, 'Движение товара', esc(p.sku), 'History') +
            row('where' + k, 'Наличие на складах', itemQty(p) + ' здесь', 'Warehouse') +
            (canEdit()
              ? row('regroup' + k, 'Переместить в группу', esc(folderPath(p.cat)), 'Folder') +
                row('edit' + k, 'Изменить товар', '', 'Pencil')
              : '') +
            (permit('kit') ? row('composition' + k, 'Состав комплекта', '', 'Boxes') : '') +
            row('label' + k, 'Этикетка', '', 'Barcode') +
            (dir() ? row('shelve' + k, 'В архив', 'История останется в документах', 'Archive') : ''),
        ),
  )
}
function catalogEntry(p) {
  const line =
    route === 'catalog'
      ? goodsEntry(p)
      : partRow(
          p,
          selecting ? 'mark' : choosing ? 'line' : 'part',
          selecting ? I(checked.has(p.id) ? 'CircleCheck' : 'CirclePlus', 23) : null,
        )
  if (!admin() || selecting || choosing || route !== 'catalog' || copyMode || setting('mode', 0)) return line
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
    if(el.dataset.folder!=null)return doAction('folderActions:'+el.dataset.folder)
    if (el.dataset.editorLine!=null)return reveal(el)
    if (el.dataset.payIndex!=null) return doAction('payOptions:'+el.dataset.payIndex)
    if (el.dataset.price) return rateOptions(+el.dataset.price)
    actionsFor(product(+el.dataset.item), true)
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
    // После удержания под пальцем уже может оказаться действие открывшегося меню.
    if (swallow && e.detail) {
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
    if (swallow === el) return
    clearTimeout(touch?.timer)
    touch = null
    swallow = el
    if(el.dataset.folder!=null)return doAction('folderActions:'+el.dataset.folder)
    if (el.dataset.editorLine!=null)return reveal(el)
    if (el.dataset.payIndex!=null) return doAction('payOptions:'+el.dataset.payIndex)
    if (el.dataset.price) return rateOptions(+el.dataset.price)
    actionsFor(product(+el.dataset.item))
  }
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('.gesture.open') && !$('dialog').open && !e.defaultPrevented) {
    e.preventDefault()
    reveal()
  }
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
    refresh()
    return useReader()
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
      layoutDraft = initialBoard()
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
          (dir() ? row('columns:goods', 'Свои поля', '', 'Plus') : '') +
            row('codeOptions', 'Штрихкод', '', 'Barcode') +
            (dir()?toggle('uniqueGroups','Уникальные имена групп','Запретить одинаковые названия во всех папках',pref.uniqueGroups!==false):'') +
            row('units', 'Единицы измерения', '', 'Ruler', esc(pref.unit || 'шт.')) +
            '<label class="line"><b class="grow">Знаков после запятой в количестве</b><select style="width:68px" id="qtyDigits">' + [0,1,2,3].map(d=>'<option '+(d===(pref.qtyDigits??3)?'selected':'')+'>'+d+'</option>').join('') + '</select></label>' +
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
  'support',
  'suppliers',
  'buyers',
  'setup',
  'guide',
]
const mechanicTiles = ['catalog', 'history', 'scan', 'basket']
const optionalFields = {
  sku: 'Артикул',
  code: 'Штрихкод',
  photo: 'Фотография',
  alt: 'Дополнительные коды',
  tags: 'Метки',
  unit: 'Единица измерения',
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
    if (k === 'code') input.closest('.codeEntry').hidden = pref.show_code === false
    if (label) label.hidden = pref['show_' + k] === false
    if (k === 'tags') {
      $('#tagDisplay').hidden = pref.show_tags === false
      $('main [data-a="chooseTags"]').hidden = pref.show_tags === false
    }
    if (k === 'photo' && $('#photo')) $('#photo').closest('.photoPick').hidden = pref.show_photo === false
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
  if (modal === 'readProduct' || modal === 'photoCapture') stop()
})
