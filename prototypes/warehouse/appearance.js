const themeNames = ['Системная', 'Тёмная', 'Светлая']
const stockScheme = matchMedia('(prefers-color-scheme: dark)')
const displayColors = {
  inc: '#c12063',
  sale: '#007f99',
  count: '#677d00',
  move: '#6b57d8',
  back: '#c74b1b',
  vendor: '#007963',
}
const operationLabels = {
  inc: 'Приходные',
  sale: 'Расходные',
  count: 'Инвентаризации',
  move: 'Перемещения',
  back: 'Возврат от покупателя',
  vendor: 'Возврат поставщику',
}
const appearanceKey = (k) => 'look' + role + k
const catalogModes = ['Таблица', 'Маленькие карточки', 'Средние карточки', 'Большие карточки']
const docTone = (k) => safeColor(pref[appearanceKey(k)] || displayColors[k])
const colorSample = (c) => '<span class="lookSample" style="background:' + safeColor(c) + '"></span>'
const modifiedVisible = () => Boolean(pref[appearanceKey('dates')])
let activeBars
function useWarehouseTheme() {
  const choice = pref[appearanceKey('theme')] || 0
  const dark = choice === 1 || (!choice && stockScheme.matches)
  document.documentElement.classList.toggle('stockDark', dark)
  const bars = route === 'lesson' || (route === 'intro' && !dark) ? 'lesson' : dark ? 'dark' : 'light'
  if (bars !== activeBars && window.WarehousePreview?.systemBars) {
    window.WarehousePreview.systemBars(bars)
    activeBars = bars
  }
}
stockScheme.addEventListener('change', useWarehouseTheme)
function appearance(scroll = 0) {
  sheet(
    'Внешний вид',
    card(
      row('lookTheme', 'Тема приложения', themeNames[pref[appearanceKey('theme')] || 0], 'Monitor') +
        row(
          'lookCatalog',
          'Каталог товаров',
          catalogModes[pref['catalog' + role + 'mode'] || 0],
          'LayoutGrid',
        ) +
        toggle('hideZero', 'Скрывать нулевые остатки'),
    ) +
      (admin()
        ? block(
            'Документы',
            toggle('foldHeaders', 'Свернуть свойства документа', 'При создании прихода и расхода') +
              toggle('showTotals', 'Показывать итоги в документах', '', pref.showTotals !== false) +
              toggle(
                appearanceKey('dates'),
                'Дата и время изменения',
                'В списке документов и у каждой позиции',
              ),
          )
        : '') +
      block(
        'Цвет количества',
        row('lookPalette:min', 'Остаток ниже минимума', '', '', colorSample(pref.minColor || '#ba3444')),
      ) +
      (admin()
        ? block(
            'Цвет документов',
            Object.entries(operationLabels)
              .map(([k, label]) => row('lookPalette:' + k, label, '', '', colorSample(docTone(k))))
              .join(''),
          )
        : ''),
    'lookPage',
  )
  $('dialog').scrollTop = scroll
}
let appearanceScroll = 0
function leaveAppearance() {
  if (modal === 'lookChild') {
    appearance(appearanceScroll)
    return true
  }
  return false
}
function appearanceAction(a, s, n) {
  if (a === 'look') return appearance()
  if (a === 'lookCatalog' || a === 'lookTheme' || a === 'lookPalette')
    appearanceScroll = $('dialog').scrollTop
  if (a === 'lookCatalog')
    return sheet(
      'Каталог товаров',
      form('lookMode', catalogChoice(pref['catalog' + role + 'mode'] || 0), 'Применить'),
      'lookChild',
    )
  if (a === 'lookTheme')
    return sheet(
      'Тема приложения',
      card(
        themeNames
          .map((t, i) =>
            row('lookSet:' + i, t, '', i === (pref[appearanceKey('theme')] || 0) ? 'CircleCheck' : 'Circle'),
          )
          .join(''),
      ),
      'lookChild',
    )
  if (a === 'lookSet' && themeNames[n]) {
    pref[appearanceKey('theme')] = n
    save()
    useWarehouseTheme()
    return appearance(appearanceScroll)
  }
  if (a === 'lookPalette' && (s === 'min' || Object.hasOwn(displayColors, s))) {
    const current = s === 'min' ? pref.minColor || '#ba3444' : docTone(s)
    return sheet(
      'Выбор цвета',
      '<div class="swatches">' +
        tagColors
          .map((c, i) =>
            btn(
              'lookTint:' + s + ':' + i,
              '<span style="background:' + c + '">' + (current === c ? I('Check') : '') + '</span>',
              '',
              'colorChoice',
              'Цвет ' + c,
            ),
          )
          .join('') +
        '</div>' +
        btn('lookTint:' + s + ':default', 'По умолчанию', 'RotateCcw', 'btn full'),
      'lookChild',
    )
  }
  if (a === 'lookTint') {
    const [key, i] = s.split(':')
    if (key !== 'min' && !Object.hasOwn(displayColors, key)) return
    const dest = key === 'min' ? 'minColor' : appearanceKey(key)
    if (i === 'default') delete pref[dest]
    else if (tagColors[i]) pref[dest] = tagColors[i]
    save()
    return appearance(appearanceScroll)
  }
}
function stampDocument(d) {
  if (d.id && !d.customNo) {
    const next=upcomingNumber(d.k,d.id)
    if(db.sequenceStart || next!==d.id)d.serialNo=next
  }
  const at = new Date().toISOString()
  d.changedAt = at
  for (const l of d.lines) l.changedAt ??= at
  return d
}
function modifiedDate(obj, visible = modifiedVisible()) {
  if (!visible || !obj.changedAt) return ''
  return new Date(obj.changedAt)
    .toLocaleString('ru-RU', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
    .replace(',', '')
}
function stockDocIcon(k) {
  if (!Object.hasOwn(displayColors, k)) return types[k][1]
  return (
    '<span class="tile docTint" style="--label:' +
    docTone(k) +
    '">' +
    I(k === 'sale' ? 'ArrowUpRight' : types[k][1]) +
    '</span>'
  )
}
