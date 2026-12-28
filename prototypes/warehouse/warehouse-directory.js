// Справочник со стабильной адресацией по индексу в базе, даже при сортировке.
function warehouseDirectory() {
  const list = db.places
    .map((name, w) => ({ name, w, hidden: db.placeInfo?.[w]?.hidden }))
    .filter((x) => (dir() || !x.hidden) && x.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort(
      (a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true }) * (setting('reverse', false) ? -1 : 1),
    )
  const rows = list
    .map(({ name, w, hidden }) => {
      const mark =
        '<span class="storeMark" style="color:' +
        safeColor(db.placeInfo?.[w]?.color) +
        '">' +
        I('Package', 24) +
        '</span>'
      const item = row(
        (dir() ? 'storeForm:' : 'wh:') + w,
        esc(name),
        (hidden ? 'Скрыт' : '') + rateBadge(db.storeTariffs?.[w]),
        mark,
      )
      if (!dir()) return item
      return (
        '<div class="gesture rateSwipe" data-store="' +
        w +
        '"><div class="behind" inert>' +
        icon('storeRemove:' + w, 'Trash2', 'Удалить склад · ' + name) +
        '</div><div class="face">' +
        item +
        '</div></div>'
      )
    })
    .join('')
  terminal(
    'Склады',
    searchTool() +
      icon('storeSort', setting('reverse', false) ? 'ArrowUp' : 'ArrowDownAZ', 'Порядок по имени') +
      icon('storeMenu', 'EllipsisVertical', 'Другие действия'),
    '<div class="storeRows">' + (rows || empty('Нет совпадений', '', '', 'Warehouse')) + '</div>',
    dir() ? fab('create:stock', 'Plus', 'Добавить склад') : '',
    '',
    queryField('Название склада'),
  )
}
function storeAction(a, n) {
  if (route !== 'stock') return false
  switch (a) {
    case 'storeSort':
      pref[route + role + 'reverse'] = !setting('reverse', false)
      save()
      return render()
    case 'storeMenu':
      return sheet(
        'Склады',
        card(
          (permit('move') ? row('new:move', 'Переместить товары', '', 'ArrowLeftRight') : '') +
            row('guide', 'Справка', '', 'CircleHelp'),
        ),
      )
    case 'storeRemove':
    case 'storeDelete': {
      if (!dir() || !Number.isInteger(n) || !db.places[n]) return deny()
      const reason = storeLock(n)
      const title = esc(db.places[n])
      if (reason)
        return sheet('Склад нельзя удалить', row('', title, reason, 'Warehouse') + primary('shut', 'Понятно'))
      if (a === 'storeRemove')
        return sheet(
          'Удалить склад?',
          row('', title, 'Склад пуст. Отменить удаление нельзя.', 'Warehouse') +
            actionRow(
              btn('shut', 'Отмена') + btn('storeDelete:' + n, 'Удалить', 'Trash2', 'btn storeDanger'),
            ),
          'storeRemove:' + n,
        )
      if (modal !== 'storeRemove:' + n) return deny()
      if (
        commitDirectory((log) => {
          log('Удалён пустой склад · ' + db.places[n])
          removeEmptyStore(n)
        }, 'Не удалось сохранить изменения. Склад остался на месте.')
      )
        shut()
      return
    }
    default:
      return false
  }
}
function storeLock(n) {
  if (!n) return 'Основной склад нужен для работы приложения.'
  if (n === db.wh) return 'Сначала выберите другой склад.'
  const references = (d) => d.wh === n || (d.k === 'move' && d.to === n) || d.costLog?.some((x) => x.w === n)
  if (db.docs.some(references) || db.expenses.some((x) => x.wh === n))
    return 'Есть документы или затраты. Чтобы убрать склад из выбора, скройте его в карточке.'
  if (db.drafts?.some(references) || db.cart.some((x) => x.wh === n) || doc)
    return 'Сначала завершите операцию и проверьте черновики.'
  if (db.items.some((p) => stock(p, n) || db.valuation?.[stockKey(p, n)]))
    return 'Сначала перенесите остатки на другой склад.'
  if (
    Object.values(db.folderInfo || {}).some((g) => g.stores?.includes(n)) ||
    db.items.some((p) => p.only?.includes(n))
  )
    return 'Склад выбран в ограничениях товаров или групп.'
}
// Индекс склада также используется для учёта себестоимости и отмены документов.
function removeEmptyStore(n) {
  const shift = (w) => (w > n ? w - 1 : w)
  const compact = (obj) =>
    Object.fromEntries(
      Object.entries(obj)
        .filter(([w]) => +w !== n)
        .map(([w, v]) => [shift(+w), v]),
    )
  db.places.splice(n, 1)
  db.wh = shift(db.wh)
  for (const p of db.items) {
    p.stock.splice(n, 1)
    if (p.only) p.only = p.only.map(shift)
  }
  for (const g of Object.values(db.folderInfo || {})) if (g.stores) g.stores = g.stores.map(shift)
  for (const x of [...db.docs, ...(db.drafts || []), ...db.expenses, ...db.cart]) {
    x.wh = shift(x.wh)
    if (x.to != null) x.to = x.to === n ? -1 : shift(x.to)
    for (const e of x.costLog || []) e.w = shift(e.w)
  }
  for (const k of ['placeInfo', 'storeTariffs']) if (db[k]) db[k] = compact(db[k])
  if (db.valuation)
    db.valuation = Object.fromEntries(
      Object.entries(db.valuation).flatMap(([key, value]) => {
        const [w, p] = key.split(':')
        return +w === n ? [] : [[shift(+w) + ':' + p, value]]
      }),
    )
  for (const key of Object.keys(pref)) if (/^lastLow\d+-\d+$/.test(key)) delete pref[key]
}
document.addEventListener('keydown', (e) => {
  const item = e.target.closest?.('[data-store]')
  if (item && e.key === 'Delete' && !e.repeat && !$('dialog').open) {
    e.preventDefault()
    doAction('storeRemove:' + item.dataset.store)
  }
})
