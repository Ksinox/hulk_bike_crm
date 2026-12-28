// Условия поиска привязаны к роли и разделу. Введённый запрос живёт в истории экрана.
function lookupFields() {
  const fields = [
    ['all', 'Во всех полях'],
    ['name', 'По названию'],
    ['sku', 'По артикулу'],
    ['code', 'По штрихкоду'],
    ['note', 'По описанию'],
  ]
  if (pref.show_tags !== false) fields.push(['tags', 'По меткам'])
  for (const f of columnList('goods'))
    if (f.enabled) fields.push([f.id, f.name, f.kind === 'Список значений' ? f.options : null])
  return fields
}
const lookupKey = () => 'lookup-' + route + '-' + role
function lookupState() {
  const s = pref[lookupKey()] || {}
  const fields = lookupFields()
  const [field, label, options] = fields.find(([key]) => key === s.field) || fields[0]
  return { field, label, options, exact: !!s.exact, local: !!s.local }
}
const lookupNorm = (s) =>
  String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
function lookupPredicate() {
  const { field, exact, options } = lookupState()
  const value = lookupNorm(query)
  if (!value) return () => true
  const tokens = exact ? [value] : value.split(/\s+/)
  const custom = columnList('goods').filter((f) => f.enabled)
  const tags = field === 'tags' ? tagNames(value) : []
  return (p) => {
    if (field === 'tags') {
      const have = tagNames(lookupNorm(p.tags))
      return tags.every((t) => have.includes(t))
    }
    if (options) return lookupNorm(p[field]) === value
    const values =
      field === 'all'
        ? [
            p.name,
            p.sku,
            p.place,
            ...codeList(p),
            p.fit,
            p.note,
            (pref.show_tags !== false && p.tags) || '',
            p.field,
            ...custom.map((f) => p[f.id]),
          ]
        : field === 'code'
          ? codeList(p)
          : [p[field]]
    const parts = values.map(lookupNorm)
    return tokens.every((t) => parts.some((part) => part.includes(t)))
  }
}
function lookupScope() {
  return query.trim() && !lookupState().local ? 'Все' : group
}
function lookupBar() {
  if (route === 'prices' && scannedRate)
    return (
      '<div class="termQuery lookupBar rateScan">' +
      I('ScanBarcode') +
      '<b class="grow">' +
      esc(query) +
      '</b>' +
      icon('lookupClear', 'X', 'Сбросить сканирование') +
      '</div>'
    )
  const { field, label, exact, local, options } = lookupState()
  const select = field === 'tags' || options
  const tools = route !== 'choose'
  const value = select
    ? '<div class="lookupSelect">' +
      btn(
        'lookupChoose',
        query ? (options ? esc(query) : tagsHTML(query)) : '<span>' + esc(label) + '</span>',
        '',
        'lookupChoice',
        label,
      ) +
      (query ? icon('lookupClear', 'X', 'Сбросить выбор') : '') +
      '</div>'
    : '<div class="search"><input id="search" autocomplete="off" type="search" placeholder="' +
      esc(label) +
      '" aria-label="' +
      esc(label) +
      '" value="' +
      esc(query) +
      '">' +
      icon('mic', 'Mic', 'Голосовой поиск') +
      (tools ? icon('scan', 'ScanBarcode', 'Найти по коду') : '') +
      '</div>'
  return (
    '<div class="termQuery lookupBar' +
    (exact || local || field !== 'all' ? ' hasFilter' : '') +
    '">' +
    value +
    icon('filters', 'Filter', 'Фильтры') +
    '</div>'
  )
}
function lookupMenu() {
  const state = lookupState()
  const flag = (key, text) =>
    '<label class="line"><b class="grow">' +
    text +
    '</b><input type="checkbox" class="option" data-lookup="' +
    key +
    '" ' +
    (state[key] ? 'checked' : '') +
    '></label>'
  sheet(
    'Фильтры',
    '<div class="lookupMenu">' +
      flag('exact', 'Точное совпадение') +
      flag('local', 'В текущей группе') +
      '<div class="lookupFields">' +
      lookupFields()
        .map(
          ([k, label], i) =>
            '<button type="button" class="line" data-a="lookupBy:' +
            i +
            '" aria-pressed="' +
            (k === state.field) +
            '"><span class="grow">' +
            esc(label) +
            '</span>' +
            (k === state.field ? I('Check') : '') +
            '</button>',
        )
        .join('') +
      '</div>' +
      (route === 'prices'
        ? ''
        : row('catalogView', 'Вид каталога', 'Группа, сортировка и остатки', 'SlidersHorizontal')) +
      '</div>',
    'lookupFilters',
  )
}
let lookupChoices, lookupChecked
function lookupPick() {
  const { options, field, label } = lookupState()
  if (!options && field !== 'tags') return
  const multiple = field === 'tags'
  if (multiple) {
    const visible = new Set((db.tags || []).map((t) => t.name))
    for (const p of active())
      if (aggregate() || folderVisible(p.cat)) for (const tag of tagNames(p.tags)) visible.add(tag)
    lookupChoices = tagPool().filter((t) => visible.has(t.name))
  } else lookupChoices = options.map((name) => ({ name }))
  lookupChecked = new Set(multiple ? tagNames(query) : [query])
  const pick = (x, i) => {
    const checked = lookupChecked.has(x.name)
    return (
      '<button type="button" class="line" aria-pressed="' +
      checked +
      '" data-a="lookupPick:' +
      i +
      '">' +
      '<span class="lookupDisc" style="--label:' +
      safeColor(x.color || '#245ef1') +
      '">' +
      I('Check', 20) +
      '</span><b class="grow">' +
      esc(x.name) +
      '</b></button>'
    )
  }
  sheet(
    multiple ? 'Выберите метки' : esc(label),
    '<div class="lookupPicker"><div class="search">' +
      I('Search') +
      '<input type="search" id="lookupFilter" placeholder="Поиск" aria-label="Поиск по списку">' +
      icon('mic', 'Mic', 'Голосовой поиск по списку') +
      '</div><div class="error" role="status"></div>' +
      '<div class="lookupRows">' +
      lookupChoices.map(pick).join('') +
      '<div class="note" id="lookupEmpty"' +
      (lookupChoices.length ? ' hidden' : '') +
      '>Нет доступных значений</div></div>' +
      (multiple ? primary('lookupApply', 'Готово', 'Check') : '') +
      '</div>',
    'lookupValues',
  )
}
function lookupUpdate() {
  const bar = $('.lookupBar')
  if (bar) bar.outerHTML = lookupBar()
  if (route === 'prices') return updateRateRows()
  if ($('#folders')) $('#folders').innerHTML = folderList()
  if ($('#results')) $('#results').innerHTML = results()
  if ($('#goodsTotal')) $('#goodsTotal').textContent = goodsTotal()
  const pane = $('.body')
  if (pane) pane.scrollTop = 0
  const path = $('.folderTrail')
  if (path) path.hidden = lookupScope() === 'Все'
}
function lookupAction(a, n) {
  if (!['catalog', 'choose', 'prices'].includes(route) || !$('.lookupBar')) return false
  if (a === 'filters') return lookupMenu()
  if (!a.startsWith('lookup')) return false
  const { field, options } = lookupState()
  if (a === 'lookupChoose') return lookupPick()
  if (a === 'lookupBy') {
    const k = lookupFields()[n]?.[0]
    if (!k) return
    if (field !== k) query = ''
    pref[lookupKey()] = { ...pref[lookupKey()], field: k }
    save()
  } else if (a === 'lookupPick' && modal === 'lookupValues') {
    const value = lookupChoices[n]?.name
    if (!value) return
    if (!options) {
      if (lookupChecked.has(value)) lookupChecked.delete(value)
      else lookupChecked.add(value)
      $('dialog [data-a="lookupPick:' + n + '"]').setAttribute(
        'aria-pressed',
        String(lookupChecked.has(value)),
      )
      return
    }
    query = value
  } else if (a === 'lookupApply' && modal === 'lookupValues') query = [...lookupChecked].join(', ')
  else if (a === 'lookupClear') {
    scannedRate = false
    query = ''
  } else return
  shut()
  lookupUpdate()
  $('#search,.lookupChoice')?.focus({ preventScroll: true })
}
document.addEventListener('change', (e) => {
  const k = e.target.dataset.lookup
  if (modal !== 'lookupFilters' || !['exact', 'local'].includes(k)) return
  pref[lookupKey()] = { ...pref[lookupKey()], [k]: e.target.checked }
  save()
  lookupUpdate()
})
document.addEventListener('input', (e) => {
  if (e.target.id !== 'lookupFilter') return
  const needle = lookupNorm(e.target.value)
  let count = 0
  for (const item of $$('.lookupRows button')) {
    item.hidden = !lookupNorm(item.textContent).includes(needle)
    if (!item.hidden) count++
  }
  $('#lookupEmpty').hidden = !!count
})

// Прайс и экспорт используют один отбор. Внутри папки поиск можно ограничить её веткой.
const rateFlat = () => !!pref['rateFlat' + role]
let scannedRate = false
function rateItems() {
  const ids = scannedRate && new Set(scanMatches(query).matches.map((p) => p.id))
  const match = ids ? (p) => ids.has(p.id) : lookupPredicate(),
    scope = lookupScope()
  return active().filter(
    (p) => (aggregate() || folderVisible(p.cat)) && belongsToFolder(p.cat, scope) && match(p),
  )
}
function rateBreadcrumbs() {
  const path = folderLineage(group)
  if (!path.length && group !== 'Все') path.push(group)
  const global = query.trim() && lookupScope() === 'Все'
  return (
    '<div class="rateNav"><nav class="folderTrail" aria-label="Группа товаров">' +
    (global || !path.length
      ? btn('rateGroup', global ? 'По всему складу' : 'Все группы', 'ChevronDown', 'link')
      : icon('rateFolder:-1', 'Home', 'Все группы') +
        path
          .map(
            (k, i) =>
              I('ChevronRight', 15) +
              btn(
                i === path.length - 1 ? 'rateGroup' : 'rateFolder:' + db.groups.indexOf(k),
                esc(folderName(k)),
                i === path.length - 1 ? 'ChevronDown' : '',
                'folderJump',
              ),
          )
          .join('')) +
    '</nav>' +
    icon('rateFlat', rateFlat() ? 'Folder' : 'List', rateFlat() ? 'Показать группы' : 'Скрыть группы') +
    '</div>'
  )
}
function positionRatePath() {
  const trail = $('.rateNav nav')
  if (trail) trail.scrollLeft = trail.scrollWidth
}
function enterRateFolder(index) {
  const key = db.groups[index]
  if (index !== -1 && (!key || (!aggregate() && !folderVisible(key)))) return deny()
  const from = group
  scannedRate = false
  group = key || 'Все'
  query = ''
  render()
  const previous = $('[data-a="rateEnter:' + db.groups.indexOf(from) + '"]')
  if (previous) {
    previous.scrollIntoView({ block: 'nearest' })
    previous.focus({ preventScroll: true })
  }
}
function priceBody(items) {
  const folderCounts = new Map(),
    rows = []
  const flat = rateFlat() || !!query.trim()
  for (const p of items) {
    if (!flat && p.cat && db.groups.includes(p.cat) && p.cat !== group) {
      const path = folderLineage(p.cat)
      const key = path.length ? path[group === 'Все' ? 0 : path.indexOf(group) + 1] : p.cat
      if (key) {
        folderCounts.set(key, (folderCounts.get(key) || 0) + 1)
        continue
      }
    }
    const sub = [p.sku, p.code].filter(Boolean).map(esc).join(' · ')
    rows.push(
      row(
        canEdit() ? 'rate:' + p.id : 'part:' + p.id,
        esc(p.name),
        sub,
        art(p),
        '<b>' + money(sell(p, priceKey)) + '</b>',
      ),
    )
  }
  const folders = [...folderCounts]
    .sort(([a], [b]) => folderName(a).localeCompare(folderName(b), 'ru', { numeric: true }))
    .map(([k, n]) =>
      row(
        'rateEnter:' + db.groups.indexOf(k),
        esc(folderName(k)),
        '',
        folderData(k) ? folderBadge(k) : tile('Folder'),
        num(n) + ' поз.',
      ),
    )
  return (
    rateBreadcrumbs() +
    (items.length
      ? '<div id="paper" class="stack' +
        (rows.length > 48 ? ' priceLong' : '') +
        '">' +
        card(folders.join('') + rows.join('')) +
        '</div>'
      : empty(
          'Товары не найдены',
          query ? 'Проверьте запрос и условия поиска.' : 'В группе нет доступных товаров.',
          query
            ? goLink('lookupClear', 'Очистить поиск')
            : group !== 'Все'
              ? goLink('rateFolder:-1', 'Все группы')
              : '',
          'Search',
        ))
  )
}
function rateArea() {
  const items = rateItems()
  return '<div id="priceResults">' + priceBody(items) + '</div>'
}
function updateRateRows() {
  const dest = $('#priceResults')
  if (!dest) return
  const items = rateItems()
  dest.innerHTML = priceBody(items)
  for (const button of $$('[data-a="export:price"],[data-a="print"]')) button.disabled = !items.length
  positionRatePath()
  $('.body').scrollTop = 0
}
function ratePrint() {
  if (!admin() || !cashVisible('sale') || !id || !tariffs()[priceKey]) return deny()
  const items = rateItems()
  if (!items.length) return toast('Нет товаров для печати')
  const scope = lookupScope()
  return printPage(
    '<h2>' +
      esc(pref.company) +
      '</h2><h3>' +
      esc(tariffs()[priceKey]) +
      '</h3>' +
      (scope !== 'Все' ? '<p>' + esc(folderPath(scope)) + '</p>' : '') +
      '<table><thead><tr><th>Товар</th><th>Артикул</th><th>Цена</th></tr></thead><tbody>' +
      items
        .map(
          (p) =>
            '<tr><td>' +
            esc(p.name) +
            '</td><td>' +
            esc(p.sku) +
            '</td><td>' +
            formatValue(sell(p, priceKey), 'print') +
            '</td></tr>',
        )
        .join('') +
      '</tbody></table>',
  )
}

// Только для интерактивного сравнения. Модель сравнения изолирована от терминала.
function lookupScene(key) {
  const cases = {
    findAll: ['all'],
    findWhere: ['all'],
    findTags: ['tags', 'Jog'],
    findTagged: ['tags', 'Jog'],
    findWords: ['name', 'CR7 Test'],
    findExact: ['name', 'CR7 Test'],
    findLocal: ['name', 'CR7'],
    findFolders: ['name', 'Parts'],
  }
  if (!Object.hasOwn(cases, key)) return false
  const [field, value = ''] = cases[key]
  Object.assign(db.items[0], { name: 'NGK CR7HSA', sku: 'CR7HSA', tags: '' })
  Object.assign(db.items[1], { name: 'CR7-Test', tags: 'Jog', hidden: false, stock: [0, 0] })
  db.groups.push('Moto165', 'Parts165')
  db.folderInfo = {
    Moto165: { name: 'Moto165', parent: '' },
    Parts165: { name: 'Parts165', parent: 'Moto165' },
  }
  pref.show_tags = true
  const local = key === 'findLocal' || key === 'findFolders'
  go('catalog')
  pref[lookupKey()] = { field, exact: key === 'findExact', local }
  group = local ? 'Moto165' : 'Все'
  searchIn = route
  query = value
  render()
  if (key === 'findWhere') lookupMenu()
  if (key === 'findTags') lookupPick()
  return true
}

function lookupSpeech() {
  const panel = $('dialog[open] .lookupPicker')
  const input = panel?.querySelector('#lookupFilter') || $('#search')
  if (!input) return
  const hint = (text) => {
    if (!input.isConnected) return
    if (panel) panel.querySelector('.error').textContent = text
    else if (text) toast(text)
  }
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition
  if (!Rec) return hint('Голосовой поиск здесь недоступен. Введите текст.')
  const failVoice = () => hint('Не удалось распознать речь. Введите текст.')
  try {
    const rec = new Rec()
    rec.lang = 'ru-RU'
    rec.onresult = (e) => {
      if (!input.isConnected || (panel && !panel.closest('dialog[open]'))) return
      hint('')
      input.value = e.results[0][0].transcript
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    rec.onerror = failVoice
    hint('Говорите')
    rec.start()
  } catch {
    failVoice()
  }
}
