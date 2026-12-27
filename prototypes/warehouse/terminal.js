// Экраны из меню склада. В режиме «Все склады» до первой записи выбирается конкретный склад.
let pendingStore,
  searchIn = '',
  copyMode = false,
  docSelection = null,
  shownDocs = [],
  sortDraft = []
function resetTerminal() {
  pendingStore = null
  searchIn = ''
  copyMode = false
  docSelection = null
  shownDocs = []
}
function sourceWarehouse(d) {
  if (!d || !db.places[d.wh] || db.placeInfo?.[d.wh]?.hidden) {
    toast('Склад документа недоступен')
    return false
  }
  db.wh = d.wh
  allStores = false
  return true
}
function chooseWarehouse(k, fn) {
  pendingStore = fn
  sheet(
    ['inc', 'back', 'order'].includes(k) ? 'Склад-получатель' : 'Склад отправления',
    '<input type="search" id="placeSearch" placeholder="Поиск склада" aria-label="Поиск склада">' +
      card(
        db.places
          .map((t, j) => (db.placeInfo?.[j]?.hidden ? '' : row('targetWh:' + j, esc(t), '', 'Warehouse')))
          .join(''),
      ),
  )
}
function terminal(title, tools, body, fabs = '', summary = '', tabs = '', exit = '') {
  const controls = exit ? icon(exit, 'ArrowLeft', 'Назад') : icon('drawer', 'Menu', 'Меню')
  const label = '<strong>' + esc(title) + '</strong>'
  const location = exit
    ? '<div class="launchPlace">' +
      label +
      (route === 'edit' ? '<span><span>' + esc(warehouse()) + '</span></span>' : '') +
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
    (db.offline ? btn('online', 'Нет связи · Восстановить', 'WifiOff', 'offline') : '') +
    '<div class="body">' +
    body +
    '<div role="alert" class="error"></div></div>' +
    (summary || fabs
      ? '<div class="footline">' + summary + '<div class="floatActions">' + fabs + '</div></div>'
      : '') +
    '</div>'
}
const moreButton = () => icon('terminalMenu', 'EllipsisVertical', 'Другие действия')
const fab = (a, ic, t, c = '') => btn(a, '', ic, 'roundAdd ' + c, t)
const searchTool = () =>
  icon(
    'findList',
    searchIn === route || query ? 'X' : 'Search',
    searchIn === route || query ? 'Закрыть поиск' : 'Поиск',
  )
function queryField(ph) {
  return searchIn === route || query
    ? '<div class="termQuery">' +
        search(ph) +
        (route === 'catalog'
          ? icon('scan', 'ScanBarcode', 'Найти по коду') + icon('filters', 'Filter', 'Фильтры')
          : '') +
        '</div>'
    : ''
}
const setting = (key, defaultValue = true) => pref[route + role + key] ?? defaultValue
const goodsTotal = () => {
  const items = filtered()
  const units = new Set(items.filter((p) => stock(p) > 0).map((p) => p.unit))
  return units.size === 1
    ? 'Кол-во: ' + num(items.reduce((q, p) => q + stock(p), 0)) + ' ' + [...units][0]
    : units.size
      ? Array.from(
          units,
          (u) => num(items.filter((p) => p.unit === u).reduce((a, p) => a + stock(p), 0)) + ' ' + u,
        ).join(' · ')
      : 'Кол-во: 0'
}
function goodsEntry(p) {
  const meta = [
    setting('sku') && esc(p.sku),
    setting('code') && p.code && '<span class="codeNum">' + I('Barcode', 15) + esc(p.code) + '</span>',
    setting('tags') && pref.show_tags !== false && p.tags && tagsHTML(p.tags),
    setting('fit', false) && esc(p.note || ''),
  ].filter(Boolean)
  const right = selecting
    ? I(checked.has(p.id) ? 'CircleCheck' : 'CirclePlus', 23)
    : '<strong>' +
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
function goodsScreen() {
  const editing = selecting || copyMode
  const tools = searchTool() + icon('sortList', 'ArrowDownAZ', 'Сортировка') + (editing ? '' : moreButton())
  const fabs = selecting
    ? primary('bulk', 'Выбрано · ' + checked.size, 'Check')
    : copyMode
      ? ''
      : canEdit()
        ? fab('folderAdd', 'FolderPlus', 'Добавить группу', 'subAction') +
          fab('cloneMode', 'Copy', 'Копировать товар', 'subAction') +
          fab('edit', 'Plus', 'Добавить товар')
        : (!admin() && db.cart.length
            ? btn('basket', 'В набор · ' + db.cart.length, 'ShoppingBasket', 'btn primary')
            : '') + fab('scan', 'ScanBarcode', 'Сканировать')
  const rows =
    group === 'Все' && !query && view === 'all' && !setting('hideFolders', false)
      ? db.groups
          .map((g, i) => {
            const x = db.folderInfo?.[g]
            if (!x || (!aggregate() && x.stores && !x.stores.includes(db.wh))) return ''
            return row(
              'folderOpen:' + i,
              esc(g),
              esc(x.code || ''),
              x.photo
                ? art(x)
                : '<span style="color:' + safeColor(x.color) + '">' + I('Folder', 32) + '</span>',
              String(active().filter((p) => p.cat === g).length),
            )
          })
          .join('')
      : ''
  const mode = setting('mode', 0)
  terminal(
    copyMode ? 'Выберите оригинал' : selecting ? 'Выбрать товары' : 'Товары',
    tools,
    rows + '<div id="results" class="size' + mode + '">' + results() + '</div>',
    fabs,
    '<span id="goodsTotal">' + esc(goodsTotal()) + '</span>',
    queryField('Во всех полях') +
      (group !== 'Все' || view !== 'all'
        ? btn('resetfilter', group === 'Все' ? 'Сбросить отбор' : esc(group), 'X', 'link')
        : ''),
    selecting ? 'multi' : copyMode ? 'cloneMode' : '',
  )
}
function volumeLabel(ds) {
  const lines = ds.flatMap((d) => (d.k === 'kit' ? d.lines.slice(0, 1) : d.lines))
  const units = new Set(lines.map((l) => product(l.p).unit))
  return units.size === 1
    ? num(lines.reduce((q, l) => q + l.q, 0)) + ' ' + [...units][0]
    : lines.length + ' поз.'
}
function documentsScreen(ds, drafts, orders) {
  shownDocs = ds.slice().sort((a, b) => compareFields(a, b, 'docs'))
  // При сортировке по номеру или сумме даты могут повторяться. Сохраняем порядок списка.
  const days = []
  for (const d of shownDocs) {
    if (days.at(-1)?.date !== d.date) days.push({ date: d.date, entries: [] })
    days.at(-1).entries.push(d)
  }
  const rows = days
    .map(
      ({ date: stamp, entries }) =>
        '<section class="docDay"><h3 class="dayBand">' +
        date(stamp) +
        '</h3>' +
        entries
          .map((d) => {
            const t = d.k === 'sale' ? 'Расход' : types[d.k][0]
            const details = [
              date(d.date),
              setting('time', false) && d.time,
              aggregate() && esc(db.places[d.wh]),
              d.cancel ? 'Отменён' : d.fulfilled ? 'Выполнен' : '',
            ]
              .filter(Boolean)
              .join(' · ')
            const right =
              '<b>' +
              esc(volumeLabel([d])) +
              '</b>' +
              (setting('amount', false) && priced(d.k) && cashVisible(d.k)
                ? '<small>' + money(d.total) + '</small>'
                : '')
            return (
              '<div class="docEntry' +
              (docSelection?.has(d.id) ? ' marked' : '') +
              '">' +
              row(
                (docSelection ? 'markDoc:' : 'doc:') + d.id,
                t + ' №' + String(d.id).padStart(6, '0'),
                details,
                d.k === 'sale' ? 'ArrowUpRight' : types[d.k][1],
                right,
                d.k === 'inc' ? 'good' : '',
              ) +
              '</div>'
            )
          })
          .join('') +
        '</section>',
    )
    .join('')
  const tabs = filter(
    [
      ['Все', 'Все'],
      ...(orders
        ? ['order', 'quote']
        : ['inc', 'sale', 'count', 'back', 'vendor', 'move', 'loss', 'issue', 'kit']
      ).map((k) => [k, k === 'inc' ? 'Приходные' : k === 'sale' ? 'Расходные' : types[k][0]]),
    ],
    'group',
    group,
  )
  const temp = drafts
    .map((d) =>
      row(
        'resume:' + d.temp,
        types[d.k][0] + ' · Черновик',
        esc(db.places[d.wh]) + ' · ' + date(d.date),
        'Pencil',
        esc(volumeLabel([d])),
      ),
    )
    .join('')
  const selected = docSelection && myDocs().filter((d) => docSelection.has(d.id))
  const actions = docSelection
    ? (canFiles() ? fab('exportSelected', 'Download', 'Скачать выбранные', 'subAction') : '') +
      fab('printSelected', 'Printer', 'Распечатать выбранные')
    : (orders ? '' : fab('neworder', 'ClipboardList', 'Добавить заказ', 'subAction')) +
      fab(orders ? 'neworder' : 'operations', 'Plus', orders ? 'Добавить заказ' : 'Добавить документ')
  terminal(
    docSelection ? 'Выбрать документы' : orders ? 'Заказы' : 'Документы',
    docSelection
      ? ''
      : searchTool() +
          (canFiles() ? icon('exportCurrent', 'FileSpreadsheet', 'Экспорт списка') : '') +
          moreButton(),
    temp + rows || empty('Документов нет', '', '', 'NotebookText'),
    actions,
    selected ? 'Выбрано: ' + selected.length + ' · ' + esc(volumeLabel(selected)) : '',
    queryField('Номер, товар или контрагент') +
      '<div class="docFilters">' +
      tabs +
      icon('filterMenu', 'ChevronDown', 'Все типы документов') +
      '</div>',
    docSelection ? 'selectDocs' : '',
  )
}
function expensesScreen(xs) {
  shownExpenses = xs
  const tabs = filter(
    ['Все', ...expenseKinds()].map((t) => [t, t]),
    'group',
    group,
  )
  terminal(
    'Затраты',
    searchTool() + icon('expenseTabs', 'ListFilter', 'Категории') + moreButton(),
    xs
      .map((x) =>
        row(
          'expenseView:' + db.expenses.indexOf(x),
          esc(x.name),
          [date(x.date), esc(x.cat), aggregate() && esc(db.places[x.wh])].filter(Boolean).join(' · '),
          'Wallet',
          money(x.amount),
        ),
      )
      .join('') || empty('Добавьте затраты', '', '', 'Wallet'),
    fab('create:expenses', 'Plus', 'Добавить затраты'),
    'Сумма: ' + money(sum(xs, (x) => x.amount)),
    queryField('Название или категория') + (setting('categories', false) || group !== 'Все' ? tabs : ''),
  )
}
function compareFields(a, b, kind) {
  const by =
    pref[kind + 'Sort' + role] ||
    (kind === 'docs'
      ? [
          ['date', -1],
          ['id', -1],
        ]
      : [['name', 1]])
  const get = (p, k) => (k === 'qty' ? stock(p) : k === 'volume' ? volume(p) : (p[k] ?? ''))
  for (const [k, dir] of by) {
    const x = get(a, k),
      y = get(b, k)
    const result = typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'ru', { numeric: true })
    if (result) return result * dir
  }
  return 0
}
function sortList(first) {
  const goods = ['catalog', 'choose'].includes(route)
  const key = (goods ? 'goods' : 'docs') + 'Sort' + role
  if (first)
    sortDraft = structuredClone(
      pref[key] ||
        (goods
          ? [['name', 1]]
          : [
              ['date', -1],
              ['id', -1],
            ]),
    )
  const fields = goods
    ? [
        ['name', 'Наименование'],
        ['code', 'Штрихкод'],
        ['qty', 'Количество'],
        ['note', 'Описание'],
        ...(canCost() ? [['buy', 'Приходная цена']] : []),
        ...(cashVisible('sale') ? [['sell', 'Расходная цена']] : []),
        ['sku', 'Артикул'],
      ]
    : [
        ['date', 'Дата'],
        ['id', 'Номер'],
        ['volume', 'Количество'],
      ]
  const ids = fields.map(([id]) => id)
  if (first) {
    const order = pref[key + 'Order'] || sortDraft.map(([id]) => id)
    sortOrder = Array.from(new Set([...order, ...ids])).filter((id) => ids.includes(id))
  }
  const rows = fields
    .sort(([a], [b]) => sortOrder.indexOf(a) - sortOrder.indexOf(b))
    .map(([k, t]) => {
      const i = sortDraft.findIndex((z) => z[0] === k)
      return (
        '<div class="sortField" data-key="' +
        k +
        '"><span class="grow">' +
        t +
        '</span>' +
        [
          [1, 'ArrowUp', 'По возрастанию'],
          [-1, 'ArrowDown', 'По убыванию'],
          [0, 'Ban', 'Не сортировать'],
        ]
          .map(([v, ic, l]) =>
            btn(
              'sortField:' + k + ':' + v,
              '',
              ic,
              'icbtn ' + ((sortDraft[i]?.[1] || 0) === v ? 'picked' : ''),
              t + ' · ' + l,
            ),
          )
          .join('') +
        btn('priority:' + k, '', 'GripVertical', 'icbtn handle', t + ' · переместить вверх или вниз') +
        '</div>'
      )
    })
    .join('')
  sheet(
    'Сортировка',
    '<div class="sortRows">' + rows + '</div>' + btn('acceptSort', 'ОК', '', 'btn applySort'),
  )
  $$('.sortField .icbtn:not(.handle)').forEach((b) =>
    b.setAttribute('aria-pressed', b.classList.contains('picked')),
  )
}

const ledgers = {
  cash: 'Движение денег',
  buyersDebt: 'Долги покупателей',
  supplierDebt: 'Долги поставщикам',
  transactions: 'Журнал транзакций',
  buyItems: 'Покупки по товарам',
  docList: 'Список документов',
  movementAll: 'Оборот товара',
  need: 'Дозаказ товаров',
}
const reportsMenu = () =>
  Object.entries({
    cash: ledgers.cash,
    need: ledgers.need,
    buyersDebt: ledgers.buyersDebt,
    supplierDebt: ledgers.supplierDebt,
    transactions: ledgers.transactions,
    spend: 'Затраты',
    movementAll: ledgers.movementAll,
    clients: 'По покупателям',
    vendors: 'По поставщикам',
    buyItems: ledgers.buyItems,
    profits: 'Прибыли и убытки',
    daily: 'Продажи по дням',
    monthly: 'Продажи по месяцам',
    items: 'Продажи по товарам',
    docList: ledgers.docList,
    stock: 'Остатки',
    mechanic: 'Выдачи механикам',
    returns: 'Возвраты',
  }).filter(
    ([k]) =>
      admin() &&
      (!['cash', 'transactions', 'supplierDebt', 'buyItems', 'vendors', 'profits', 'spend'].includes(k) ||
        canCost()) &&
      (!['cash', 'transactions', 'buyersDebt', 'clients', 'profits', 'daily', 'monthly', 'items'].includes(
        k,
      ) ||
        cashVisible('sale')),
  )
function reportList() {
  if (!admin()) return restricted()
  const pin = (k) => !!pref['pin' + role + k]
  terminal(
    'Отчёты',
    '',
    reportsMenu()
      .sort(([a], [b]) => Number(pin(b)) - Number(pin(a)))
      .map(
        ([k, t]) =>
          '<div class="reportPick">' +
          row('openReport:' + k, t) +
          btn(
            'favoriteReport:' + k,
            '',
            'Star',
            'icbtn ' + (pin(k) ? 'pinned' : ''),
            (pin(k) ? 'Открепить ' : 'Закрепить ') + t,
          ) +
          icon('reportOptions:' + k, 'EllipsisVertical', 'Экспорт · ' + t) +
          '</div>',
      )
      .join(''),
  )
}
let reportExport = ''
function askReport(k, exp = '') {
  if (!reportsMenu().some(([v]) => v === k)) return deny()
  reportExport = exp
  report = k
  if (['stock', 'need', 'buyersDebt', 'supplierDebt'].includes(k)) return showReport()
  const choices = [
    ['month', 'Текущий месяц'],
    ['30', 'Последние 30 дней'],
    ['90', 'Последние 90 дней'],
    ['year', 'Текущий год'],
    ['all', 'Всё время'],
    ['custom', 'Произвольный период'],
  ]
  sheet(
    'Выберите период',
    form(
      'reportRange',
      choices
        .map(
          ([v, t]) =>
            '<label class="periodRadio"><input type="radio" name="range" value="' +
            v +
            '" ' +
            (v === 'month' ? 'checked' : '') +
            '>' +
            t +
            '</label>',
        )
        .join('') +
        '<div class="two" id="customRange" hidden>' +
        inp('from', 'С', start === '0001-01-01' ? day(-29) : start, '', 'date') +
        inp('until', 'По', end, '', 'date') +
        '</div>',
      'Открыть отчёт',
    ),
  )
}
function showReport() {
  modeChart = false
  go('reports')
  const exp = reportExport
  reportExport = ''
  if (exp === 'excel') return download('report')
  if (exp === 'pdf') return printTable(ledgers[report] || reportNames[report], rowsOut)
}
function printTable(name, table) {
  return printPage(
    '<h2>' +
      esc(name) +
      '</h2><p>' +
      esc(warehouse()) +
      '</p><table>' +
      table.map((line) => '<tr>' + line.map((v) => '<td>' + esc(v) + '</td>').join('') + '</tr>').join('') +
      '</table>',
  )
}
function ledgerReport() {
  if (!Object.hasOwn(ledgers, report)) return false
  if (!reportsMenu().some(([k]) => k === report)) {
    restricted()
    return true
  }
  const range = (t) => t >= start && t <= end
  const docs = myDocs().filter(posted)
  const ds = docs.filter((d) => range(d.date))
  let table = [],
    totalText = '',
    actions = [],
    links = []
  if (['cash', 'transactions'].includes(report)) {
    const entries = []
    for (const d of docs.filter((d) => payable(d.k))) {
      const extra = d.payments || []
      const initial = round(d.paid - sum(extra, (l) => l.v))
      const sign = ['inc', 'back'].includes(d.k) ? -1 : 1
      for (const p of [{ date: d.date, v: initial }, ...extra])
        if (range(p.date) && p.v)
          entries.push([
            p.date,
            types[d.k][0] + ' №' + d.id,
            sign * p.v,
            'doc:' + d.id,
            p.method || 'При проведении',
            db.places[d.wh],
          ])
    }
    for (const [i, x] of db.expenses.entries())
      if (inStore(x.wh) && range(x.date))
        entries.push([x.date, x.name, -x.amount, 'expenseView:' + i, x.cat, db.places[x.wh]])
    entries.sort((a, b) => b[0].localeCompare(a[0]))
    table = [
      ['Дата', report === 'transactions' ? 'Основание и способ' : 'Операция', 'Сумма, ₽'],
      ...entries.map((x) => [x[0], report === 'transactions' ? [x[1], x[4], x[5]].join(' · ') : x[1], x[2]]),
    ]
    links = entries.map((x) => x[3])
    totalText = 'Итого ' + money(sum(entries, (x) => x[2]))
    if (report === 'transactions') totalText = entries.length + ' операций · ' + totalText
  } else if (['buyersDebt', 'supplierDebt'].includes(report)) {
    const lines = docs.filter((d) => debt(d) > 0 && d.k === (report === 'buyersDebt' ? 'sale' : 'inc'))
    table = [
      ['Контрагент', 'Документ', 'Осталось, ₽'],
      ...lines.map((d) => [db.parties[d.party]?.name || '—', '№' + d.id, debt(d)]),
    ]
    links = lines.map((d) => 'doc:' + d.id)
    totalText = 'Долг ' + money(sum(lines, debt))
  } else if (report === 'need') {
    const ps = low()
    table = [
      ['Товар', 'Остаток', 'Заказать'],
      ...ps.map((p) => [p.name, itemQty(p), itemQty(p, roundQty(p.min - stock(p)))]),
    ]
    links = ps.map((p) => 'part:' + p.id)
    if (ps.length && permit('order')) actions.push(primary('restock', 'Заказать', 'ShoppingBag'))
  } else if (report === 'docList') {
    table = [
      ['Дата', 'Документ', 'Количество'],
      ...ds.map((d) => [d.date, types[d.k][0] + ' №' + d.id, volume(d)]),
    ]
    links = ds.map((d) => 'doc:' + d.id)
  } else {
    const buy = report === 'buyItems'
    table = [buy ? ['Товар', 'Количество', 'Закупки, ₽'] : ['Товар', 'Приход', 'Расход']]
    for (const p of db.items) {
      let incoming = 0,
        outgoing = 0,
        value = 0
      for (const d of ds) {
        if (buy && !['inc', 'vendor'].includes(d.k)) continue
        for (const l of d.lines.filter((x) => x.p === p.id)) {
          const q = d.k === 'move' ? (aggregate() ? 0 : d.wh === db.wh ? -l.q : l.q) : lineDelta(d, l)
          if (q > 0) incoming += q
          else outgoing -= q
          if (buy) value += q * l.price * (1 - (d.discount || 0) / 100)
        }
      }
      if (!incoming && !outgoing) continue
      links.push('part:' + p.id)
      table.push(
        buy
          ? [p.name, itemQty(p, roundQty(incoming - outgoing)), round(value)]
          : [p.name, itemQty(p, roundQty(incoming)), itemQty(p, roundQty(outgoing))],
      )
    }
  }
  rowsOut = table
  const periodText = ['need', 'buyersDebt', 'supplierDebt'].includes(report)
    ? ''
    : start === '0001-01-01'
      ? 'Всё время'
      : date(start) + ' — ' + date(end)
  const head = table[0].map((t) => '<span>' + t + '</span>').join('')
  const body = table
    .slice(1)
    .map((line, i) =>
      btn(
        links[i],
        line
          .map(
            (v, j) =>
              '<span>' +
              esc(j === 0 && /^\d{4}-/.test(v) ? date(v) : typeof v === 'number' ? num(v) : v) +
              '</span>',
          )
          .join(''),
        '',
        'ledgerRow',
      ),
    )
    .join('')
  terminal(
    ledgers[report],
    icon('printLedger', 'Printer', 'Печать') +
      (canFiles() ? icon('export:report', 'FileSpreadsheet', 'Экспорт в Excel') : ''),
    '<div class="dayBand">' +
      esc(warehouse()) +
      (periodText ? ' · ' + periodText : '') +
      '</div><div class="ledgerRow ledgerHead">' +
      head +
      '</div>' +
      (body || empty('Нет операций за этот период', '', '', 'CalendarDays')),
    actions.join(''),
    totalText,
    '',
    'back',
  )
  return true
}
function listPreferences() {
  const goods = route === 'catalog'
  const fields = goods
    ? [
        ['hideZero', 'Скрывать нулевые позиции', false],
        ['sku', 'Артикул'],
        ['code', 'Штрихкод'],
        ['fit', 'Описание', false],
        ['img', 'Изображение'],
        ['tags', 'Метки'],
      ]
    : [
        ['amount', 'Суммы', false],
        ['time', 'Время документа', false],
      ]
  const modes = ['Таблица', 'Маленькие', 'Средние', 'Большие']
  const sizes =
    '<div class="sizeChoice">' +
    modes
      .map(
        (t, i) =>
          '<label><input type="radio" name="mode" value="' +
          i +
          '" ' +
          (setting('mode', 0) === i ? 'checked' : '') +
          '><span class="sketch s' +
          i +
          '">' +
          '<i></i>'.repeat(i ? 8 : 4) +
          '</span>' +
          t +
          '</label>',
      )
      .join('') +
    '</div>'
  sheet(
    'Настройки списка',
    form(
      'listPrefs',
      (goods ? sizes : '') +
        fields
          .map(
            ([k, t, v = true]) =>
              '<label class="line"><span class="grow">' +
              t +
              '</span><input type="checkbox" class="option" name="' +
              k +
              '" ' +
              ((k === 'hideZero' ? pref.hideZero : setting(k, v)) ? 'checked' : '') +
              '></label>',
          )
          .join(''),
      'Применить',
    ),
  )
}
function folderEditor() {
  if (!canEdit()) return deny()
  sheet(
    'Добавление группы',
    form(
      'folderCreate',
      inp('name', 'Наименование', '', '', '', 'required maxlength="60"') +
        '<div class="flex">' +
        inp('code', 'Штрихкод') +
        icon('folderCode', 'Barcode', 'Создать штрихкод') +
        '</div>' +
        '<label>Цвет папки<input type="color" name="color" value="#245ef1"></label>' +
        '<div class="caption">Показывать на складах</div>' +
        db.places
          .map((t, i) =>
            db.placeInfo?.[i]?.hidden
              ? ''
              : '<label class="line"><span class="grow">' +
                esc(t) +
                '</span><input name="wh' +
                i +
                '" type="checkbox" class="option" checked></label>',
          )
          .join('') +
        '<label>Изображение<input type="file" id="folderPhoto" accept="image/*"></label>',
      'Создать группу',
    ),
  )
}
async function createFolder(f) {
  const stores = db.places.flatMap((_, i) => (f['wh' + i] ? [i] : []))
  if (!canEdit() || !stores.length) return fail('Выберите склад для группы.')
  if (
    Object.hasOwn(Object.prototype, f.name) ||
    db.groups.some((g) => g.toLowerCase() === f.name.toLowerCase())
  )
    return fail('Группа с таким названием уже есть.')
  if (f.code && knownCode(f.code)) return fail('Этот штрихкод уже используется.')
  let photo = ''
  const file = $('#folderPhoto').files[0],
    form = $('#folderPhoto')
  if (file) {
    if (file.size > 700000 || !file.type.startsWith('image/')) return fail('Выберите изображение до 700 КБ.')
    try {
      photo = await new Promise((ok, no) => {
        const reader = new FileReader()
        reader.onload = () => ok(reader.result)
        reader.onerror = no
        reader.readAsDataURL(file)
      })
    } catch {
      return fail('Не удалось открыть изображение.')
    }
    if (!form.isConnected || !$('dialog').open) return
  }
  db.groups.push(f.name)
  ;(db.folderInfo ??= {})[f.name] = { code: f.code, color: safeColor(f.color), stores, photo }
  record('Добавлена группа · ' + f.name)
  group = 'Все'
  query = ''
  view = 'all'
  render()
}
const knownCode = (c) =>
  db.items.some((p) => codeList(p).includes(c)) ||
  Object.values(db.folderInfo || {}).some((x) => x.code === c)
document.addEventListener('change', (e) => {
  if (e.target.name === 'range' && $('#customRange')) $('#customRange').hidden = e.target.value !== 'custom'
})

function listMenu() {
  const goods = route === 'catalog'
  let options = goods
    ? [
        canEdit() && ['multi', 'Выбрать товары', 'CheckCheck'],
        canFiles() && canEdit() && ['files', 'Импорт из Excel', 'Upload'],
        canFiles() && ['exportCurrent', 'Экспорт в Excel', 'FileSpreadsheet'],
        ['listPrefs', 'Настройки списка', 'SlidersHorizontal'],
        ['minView', pref.showMin ? 'Скрыть мин. остаток' : 'Показать мин. остаток', 'Eye'],
        ['toggleFolders', setting('hideFolders', false) ? 'Показать группы' : 'Скрыть группы', 'Folder'],
        ['printList', 'Печать', 'Printer'],
      ]
    : route === 'expenses'
      ? [
          ['expenseTabs', 'Категории', 'ListFilter'],
          ['printList', 'Печать', 'Printer'],
        ]
      : [
          ['selectDocs', 'Выбрать документы', 'CheckCheck'],
          ['sortList', 'Сортировка', 'ArrowDownAZ'],
          ['listPrefs', 'Настройки списка', 'SlidersHorizontal'],
          [
            route === 'orders' ? 'docs' : 'orders',
            route === 'orders' ? 'Документы' : 'Заказы',
            'ClipboardList',
          ],
        ]
  actionPopup(
    goods ? 'Товары' : route === 'expenses' ? 'Затраты' : 'Документы',
    options.concat([['guide', 'Справка', 'CircleHelp']]),
  )
}
function exportList(print, selected) {
  let table
  if (route === 'catalog')
    table = [
      ['Наименование', 'Артикул', 'Штрихкод', 'Количество', 'Ед.', ...exportColumns('goods')],
      ...filtered().map((p) => [p.name, p.sku, p.code, stock(p), p.unit, ...exportColumns('goods', p)]),
    ]
  else if (route === 'expenses')
    table = [
      ['Затраты', 'Категория', 'Дата', 'Сумма, ₽'],
      ...shownExpenses.map((x) => [x.name, x.cat, x.date, x.amount]),
    ]
  else {
    const docs = selected ? myDocs().filter((d) => docSelection?.has(d.id)) : shownDocs
    if (!docs.length) return toast('Выберите документы')
    table = [
      ['Дата', 'Документ', 'Склад', 'Количество', 'Сумма, ₽', 'Статус', ...exportColumns('docs')],
      ...docs.map((d) => [
        d.date,
        types[d.k][0] + ' №' + d.id,
        db.places[d.wh],
        volume(d),
        priced(d.k) && cashVisible(d.k) ? d.total : '',
        d.cancel ? 'Отменён' : order(d.k) ? 'Заказ' : 'Проведён',
        ...exportColumns('docs', d),
      ]),
    ]
  }
  shut()
  if (print)
    return printTable(route === 'catalog' ? 'Товары' : route === 'expenses' ? 'Затраты' : 'Документы', table)
  if (!canFiles()) return deny()
  return download('список', table)
}
let shownExpenses = [],
  cloneSource = null
function terminalAction(a, s, n, d) {
  switch (a) {
    case 'findList': {
      const open = searchIn !== route && !query
      searchIn = open ? route : ''
      query = ''
      refresh()
      if (open) $('#search')?.focus()
      return
    }
    case 'searchLines':
      go('choose')
      $('#search')?.focus()
      return
    case 'editMenu':
      return sheet(
        types[doc.k][0],
        card(
          row('draft', 'Сохранить в черновики', '', 'FileText') + row('discard', 'Отменить ввод', '', 'X'),
        ),
      )
    case 'reports':
      return go('reportHub')
    case 'terminalMenu':
      return listMenu()
    case 'targetWh': {
      if (!admin() || !aggregate() || !pendingStore || !sourceWarehouse({ wh: n })) return
      const act = pendingStore
      pendingStore = null
      shut()
      return act()
    }
    case 'resume': {
      const draft = db.drafts?.find((x) => x.temp === n)
      if (!draft || !permit(draft.k) || !sourceWarehouse(draft)) return deny()
      return false
    }
    case 'restock':
      if (aggregate()) return chooseWarehouse('order', () => doAction('restock'))
      return false
    case 'expenseTabs':
      pref[route + role + 'categories'] = !setting('categories', false)
      group = 'Все'
      save()
      return refresh()
    case 'sortList':
      return sortList(true)
    case 'sortField': {
      const [key, v] = s.split(':'),
        prior = sortDraft.findIndex((x) => x[0] === key)
      if (prior >= 0) sortDraft.splice(prior, 1)
      if (+v) sortDraft.splice(prior < 0 ? sortDraft.length : prior, 0, [key, +v])
      sortList(false)
      $('dialog [data-a="sortField:' + s + '"]')?.focus()
      return
    }
    case 'priority':
      return reorderSort(s, sortOrder.indexOf(s) - 1)
    case 'acceptSort': {
      const key = (['catalog', 'choose'].includes(route) ? 'goods' : 'docs') + 'Sort' + role
      pref[key + 'Order'] = sortOrder.slice()
      pref[key] = sortOrder.flatMap((k) => sortDraft.filter(([id]) => id === k))
      sort = 'name'
      save()
      return refresh()
    }
    case 'selectDocs':
      docSelection = docSelection ? null : new Set()
      return refresh()
    case 'markDoc':
      docSelection.has(n) ? docSelection.delete(n) : docSelection.add(n)
      return refresh()
    case 'printSelected':
    case 'printList':
    case 'exportCurrent':
    case 'exportSelected':
      return exportList(a.startsWith('print'), a.endsWith('Selected'))
    case 'filterMenu':
      return sheet(
        'Тип документа',
        card(
          [...$('.terminal .filter button')]
            .map((b) =>
              row(b.dataset.a, esc(b.textContent), '', '', b.classList.contains('on') ? I('Check') : ''),
            )
            .join(''),
        ),
      )
    case 'listPrefs':
      return listPreferences()
    case 'minView':
      pref.showMin = !pref.showMin
      save()
      return refresh()
    case 'toggleFolders':
      pref[route + role + 'hideFolders'] = !setting('hideFolders', false)
      save()
      return refresh()
    case 'folderOpen':
      group = db.groups[n]
      query = ''
      view = 'all'
      return render()
    case 'folderAdd':
      return folderEditor()
    case 'folderCode':
      $('dialog [name=code]').value = nextProductCode()
      return
    case 'cloneMode':
      if (!canEdit()) return deny()
      copyMode = !copyMode
      return refresh()
    case 'duplicateItem': {
      if (!canEdit() || !copyMode || !product(n)) return deny()
      copyMode = false
      cloneSource = {
        ...product(n),
        name: product(n).name + ' · копия',
        sku: '',
        code: '',
        alt: '',
        stock: db.places.map(() => 0),
      }
      go('edit', -2)
      $('main [name=name]')?.select()
      return
    }
    case 'favoriteReport': {
      const key = 'pin' + role + s
      pref[key] = !pref[key]
      save()
      render()
      $('main [data-a="favoriteReport:' + s + '"]')?.focus()
      return
    }
    case 'openReport':
      return askReport(s)
    case 'reportOptions':
      return sheet(
        ledgers[s] || reportNames[s],
        card(
          (canFiles() ? row('excelReport:' + s, 'Экспорт в Excel', '', 'FileSpreadsheet') : '') +
            row('pdfReport:' + s, 'Печать или PDF', '', 'Printer'),
        ),
      )
    case 'excelReport':
      return canFiles() ? askReport(s, 'excel') : deny()
    case 'pdfReport':
      return askReport(s, 'pdf')
    case 'printLedger':
      return printTable(ledgers[report], rowsOut)
  }
  return false
}
function terminalForm(k, f, formEl) {
  if (k === 'folderCreate') return createFolder(f)
  if (k === 'listPrefs') {
    for (const el of formEl.querySelectorAll('input[type=checkbox]')) {
      if (el.name === 'hideZero') pref.hideZero = el.checked
      else pref[route + role + el.name] = el.checked
    }
    if (f.mode !== undefined) pref[route + role + 'mode'] = Number(f.mode)
    save()
    return render()
  }
  if (k === 'reportRange') {
    if (f.range === 'custom') {
      if (!f.from || !f.until || f.from > f.until || f.until > day())
        return fail('Проверьте начало и конец периода.')
      start = f.from
      end = f.until
      period = 'custom'
    } else doAction('period:' + f.range)
    return showReport()
  }
  return false
}
const terminalScenes = {
  whPop: ['home', 'locations'],
  whAll: ['home'],
  whReady: ['catalog'],
  whIn: ['home', 'new:inc'],
  whOut: ['home', 'new:sale'],
  whMenu: ['catalog', 'terminalMenu'],
  sortT: ['catalog', 'sortList'],
  searchT: ['catalog', 'findList'],
  tList: ['catalog', 'listPrefs'],
  pickCopy: ['catalog', 'cloneMode'],
  copyOpen: ['catalog', 'cloneMode', 'duplicateItem:0'],
  tGroup: ['catalog', 'folderAdd'],
  journalAll: ['docs'],
  journalSort: ['docs', 'sortList'],
  dSort: ['docs', 'listPrefs'],
  dSelect: ['docs', 'selectDocs'],
  dSelected: ['docs', 'selectDocs', 'markDoc:127'],
  whDots: ['docs', 'terminalMenu'],
  repLive: ['reportHub'],
  repOpt: ['reportHub', 'reportOptions:need'],
  repCustom1: ['reportHub', 'openReport:cash', 'customRange'],
  repStart: ['reportHub', 'openReport:cash'],
  cashReport: ['reportHub', 'openReport:cash', 'showCash'],
  repPin: ['reportHub', 'pinCash'],
}
function terminalScene(key) {
  if (
    window.frameElement?.hasAttribute('data-comparison') &&
    (Object.hasOwn(terminalScenes, key) ||
      ['whConfirm', 'whProps', 'chooseGoods', 'qGoods', 'calculatorGoods'].includes(key))
  ) {
    // Только для парного сравнения. Отдельная сцена с контрольными остатками APK.
    const p = product(0)
    Object.assign(p, { name: 'NGK CR7HSA', code: '2000000000015', stock: [10, 0] })
    db.items.slice(1).forEach((x) => (x.hidden = true))
    Object.assign(product(1), {
      name: 'CR7-Test',
      unit: 'кор.',
      sku: '',
      code: '',
      stock: [0, 0],
      hidden: false,
      tags: 'Jog',
    })
    db.docs = ['sale', 'inc'].map((k, i) => {
      const d = structuredClone(db.docs.find((x) => x.k === k)),
        q = i ? 12 : 2,
        price = i ? p.buy : p.sell
      return {
        ...d,
        date: day(-1),
        lines: [{ p: 0, q, price, buy: p.buy }],
        wh: 0,
        discount: 0,
        paid: price * q,
        total: price * q,
      }
    })
    db.next = 129
    db.drafts = []
    db.expenses = []
    pref.showMin = false
  }
  if (key === 'components') {
    go('catalog')
    sheet(
      'Выберите готовый товар',
      card(
        active()
          .map((p) => partRow(p, 'composition'))
          .join(''),
      ) + primary('edit', 'Создать товар', 'Plus'),
    )
    return true
  }
  if (key === 'supplierMore') {
    doAction('suppliers')
    doAction('partyMenu')
    return true
  }
  if (['whConfirm', 'whProps', 'chooseGoods', 'qGoods', 'calculatorGoods'].includes(key)) {
    newDoc('sale')
    if (key === 'whConfirm') doAction('properties')
    else if (key !== 'whProps') {
      doAction('additems')
      if (key !== 'chooseGoods') doAction('line:0')
      if (key === 'calculatorGoods') doAction('moneyCalc')
    }
    return true
  }
  if (key === 'repCustom1') reportExport = ''
  if (!Object.hasOwn(terminalScenes, key)) return false
  allStores = true
  const [screen, ...steps] = terminalScenes[key]
  go(screen)
  for (const a of steps) {
    if (a === 'customRange') $('dialog [value=custom]').click()
    else if (a === 'pinCash') {
      pref['pin' + role + 'cash'] = true
      refresh()
    } else if (a === 'showCash') {
      doAction('period:month')
      showReport()
    } else doAction(a)
  }
  return true
}

function chooseScreen() {
  terminal(
    'Товары',
    icon('sortList', 'ArrowDownAZ', 'Сортировка') + icon('docscan', 'ScanBarcode', 'Сканировать в документ'),
    '<div id="results">' + results() + '</div>',
    btn('editor', 'В документ · ' + doc.lines.length, 'FileText', 'btn primary'),
    '<span id="goodsTotal">' + esc(goodsTotal()) + '</span>',
    '<div class="termQuery">' + search('Во всех полях') + icon('filters', 'Filter', 'Фильтры') + '</div>',
    'editor',
  )
}
function secondaryScreen(body, d) {
  const view = document.createElement('template')
  view.innerHTML = body
  const heading = view.content.firstElementChild
  const label = heading.firstElementChild
  const sub = label.querySelector('small')?.outerHTML || ''
  const extra = [...heading.children]
    .slice(1)
    .map((el) => el.outerHTML)
    .join('')
  const name = label.querySelector('h1').innerHTML
  heading.remove()
  $('main').innerHTML =
    '<div class="page secondaryPage" data-route="' +
    route +
    '"><header>' +
    (route === 'setup' ? icon('drawer', 'Menu', 'Меню') : icon('back', 'ArrowLeft', 'Назад')) +
    '<div class="grow"><h1>' +
    name +
    '</h1>' +
    sub +
    '</div>' +
    extra +
    (route === 'setup' ? icon('guide', 'CircleHelp', 'Справка') : '') +
    '</header>' +
    (db.offline ? btn('online', 'Нет связи · Восстановить', 'WifiOff', 'offline') : '') +
    '<div class="body">' +
    view.innerHTML +
    '<div class="error" role="alert"></div></div>' +
    (d ? dock(d) : '') +
    '</div>'
}
document.addEventListener('keydown', (e) => {
  if (
    e.key !== 'Escape' ||
    e.defaultPrevented ||
    $('dialog').open ||
    route === 'home' ||
    route === 'login' ||
    !$('.terminal,.secondaryPage')
  )
    return
  e.preventDefault()
  terminalBack(true)
})
function terminalBack(keyboard = false) {
  if (searchIn === route || (query && route === 'catalog')) return doAction('findList')
  if (route === 'catalog' && (selecting || copyMode)) return doAction(selecting ? 'multi' : 'cloneMode')
  if (docSelection && ['docs', 'orders'].includes(route)) return doAction('selectDocs')
  if (route === 'catalog' && (keyboard || $('.gesture.open'))) return reveal()
  doAction('back')
}
function actionPopup(title, entries) {
  sheet(
    title,
    '<div class="actionPopup">' +
      entries
        .filter(Boolean)
        .map(([a, t, i]) => btn(a, esc(t), i, 'optionAction'))
        .join('') +
      '</div>',
  )
}
let sortOrder = [],
  draggingSort
function reorderSort(key, index) {
  const from = sortOrder.indexOf(key)
  if (from < 0 || index < 0 || index >= sortOrder.length || from === index) return
  sortOrder.splice(index, 0, ...sortOrder.splice(from, 1))
  const host = $('.sortRows')
  const focus = host.querySelector('[data-key="' + key + '"] .handle')
  for (const id of sortOrder) host.append(host.querySelector('[data-key="' + id + '"]'))
  focus.focus({ preventScroll: true })
  focus.scrollIntoView({ block: 'nearest' })
}
document.addEventListener('keydown', (e) => {
  const handle = e.target.closest('.sortRows .handle')
  if (!handle || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
  e.preventDefault()
  const key = handle.parentElement.dataset.key
  reorderSort(key, sortOrder.indexOf(key) + (e.key === 'ArrowDown' ? 1 : -1))
})
document.addEventListener('pointerdown', (e) => {
  const handle = e.target.closest('.sortRows .handle')
  if (!handle || e.button !== 0 || !e.isPrimary) return
  handle.setPointerCapture(e.pointerId)
  draggingSort = { handle, id: e.pointerId, start: e.clientY, key: handle.parentElement.dataset.key }
})
document.addEventListener('pointermove', (e) => {
  const drag = draggingSort
  if (!drag || drag.id !== e.pointerId || (Math.abs(e.clientY - drag.start) < 5 && !drag.moved)) return
  drag.moved = true
  const rows = $$('.sortRows .sortField')
  const panel = $('dialog')
  const box = panel.getBoundingClientRect()
  if (e.clientY > box.bottom - 64) panel.scrollTop += 14
  if (e.clientY < box.top + 64) panel.scrollTop -= 14
  const y = e.clientY
  let nearest = Infinity
  for (const [i, row] of rows.entries()) {
    const b = row.getBoundingClientRect()
    const distance = Math.abs(y - b.top - b.height / 2)
    if (distance < nearest) {
      nearest = distance
      drag.to = i
    }
    row.classList.remove('beforeRow', 'afterRow')
  }
  const from = sortOrder.indexOf(drag.key)
  if (from !== drag.to) rows[drag.to]?.classList.add(drag.to < from ? 'beforeRow' : 'afterRow')
  drag.handle.parentElement.classList.add('sorting')
})
function finishSort(e) {
  const drag = draggingSort
  if (!drag || drag.id !== e.pointerId) return
  draggingSort = null
  if (!drag.moved) return
  for (const row of $$('.sortField')) row.classList.remove('sorting', 'afterRow', 'beforeRow')
  if (e.type === 'pointerup' && drag.handle.isConnected) {
    const blockClick = (ev) => {
      if (ev.detail && ev.target.closest('.sortRows')) {
        ev.stopImmediatePropagation()
        ev.preventDefault()
      }
    }
    document.addEventListener('click', blockClick, true)
    setTimeout(() => document.removeEventListener('click', blockClick, true), 140)
    if (drag.to !== undefined) reorderSort(drag.key, drag.to)
  }
}
document.addEventListener('pointerup', finishSort)
document.addEventListener('pointercancel', finishSort)
let onBackdrop = false
document.addEventListener(
  'pointerdown',
  (event) => {
    onBackdrop = event.target.tagName === 'DIALOG'
  },
  true,
)
document.addEventListener('click', (e) => {
  if (!onBackdrop) return
  onBackdrop = false
  const dialog = e.target
  if (dialog.tagName !== 'DIALOG' || !dialog.querySelector('.actionPopup,.holdActions,.drawerBody,.sortRows'))
    return
  const b = dialog.getBoundingClientRect()
  if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) shut()
})
