// Режим импорта общий для справочников и товаров, отдельный для каждой роли макета.
const quickExcel = () => !!pref['quickExcel' + role]
function excelPreference(settings = false) {
  const label = settings ? 'Сначала выбрать столбцы' : 'Больше не показывать'
  return (
    '<label class="line importPreference"><span class="grow"><b>' +
    label +
    '</b><small>' +
    (settings
      ? 'Вместо предпросмотра сразу открыть настройку импорта'
      : 'В следующий раз сначала выберите столбцы') +
    '</small></span><input type="checkbox" class="option" data-import-pref ' +
    (quickExcel() ? 'checked' : '') +
    '></label>'
  )
}
document.addEventListener('change', (e) => {
  if (!e.target.matches('[data-import-pref]') || !canFiles()) return
  const key = 'quickExcel' + role,
    previous = pref[key]
  pref[key] = e.target.checked
  try {
    localStorage.setItem('hb-stock-model-v1', JSON.stringify(db))
  } catch {
    pref[key] = previous
    e.target.checked = !!previous
    fail('Не удалось сохранить настройку. Освободите место и повторите.')
  }
})
// В таблице держим ограниченное число ячеек даже для широких книг.
function previewRange(state) {
  const total = state.rows.length,
    size = Math.max(20, Math.min(50, Math.floor(6000 / Math.max(1, state.map.length))))
  const start = Math.min(
    Math.max(0, Math.floor((total - 1) / size) * size),
    state.start ?? Math.floor(Math.max(0, state.skip - 1) / size) * size,
  )
  const end = Math.min(start + size, total)
  return { start, end, total, size }
}
function previewPages(state, prefix) {
  const { start, end, total, size } = previewRange(state)
  if (total <= size) return ''
  return (
    '<div class="previewPages">' +
    (start ? icon(prefix + 'Earlier', 'ChevronLeft', 'Предыдущие строки') : '') +
    '<span aria-live="polite">' +
    (start + 1) +
    '–' +
    end +
    ' из ' +
    total +
    '</span>' +
    (end < total
      ? btn(prefix + 'More', 'Ещё строки' + I('ChevronRight', 16), '', 'btn', 'Показать ещё строки')
      : '') +
    '</div>'
  )
}
function flipPreview(state, next) {
  const { start, size, total } = previewRange(state)
  const offset = start + (next ? size : -size)
  if (offset >= 0 && offset < total) state.start = offset
}
function csvOptions(prefix, separator) {
  return (
    '<div class="csvOptions"><b>Разделитель</b>' +
    filter(
      separators.map(([x, t], i) => [i, x === '\t' ? t : x]),
      prefix,
      separators.findIndex(([v]) => v === separator),
    ) +
    '</div>'
  )
}
function importedSeparator(raw) {
  // Учитываем кавычки, например название «Болт, М6» в файле с разделителем ;.
  const preferred = pref.excelDelimiter || ';'
  let inQuotes = false
  const hits = new Map([preferred, ...separators.map(([s]) => s)].map((ch) => [ch, 0]))
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]
    if (c === '"') {
      inQuotes = !inQuotes
      continue
    }
    if (inQuotes) continue
    if (c === '\r' || c === '\n') break
    if (hits.has(c)) hits.set(c, hits.get(c) + 1)
  }
  return [...hits].sort((a, b) => b[1] - a[1])[0][0]
}
function wrongDelimiter(b) {
  if (b.csv === undefined) return false
  const detected = importedSeparator(b.csv)
  const header = b.csv.split(/\r?\n/, 1)[0]
  return b.separator !== detected && header.includes(detected) && !header.includes(b.separator)
}
function offerImportSetup() {
  sheet(
    'Настроить столбцы Excel?',
    '<label class="line importPreference"><b class="grow">Больше не спрашивать</b><input type="checkbox" class="option" id="skipColumnQuestion"></label>' +
      actionRow(btn('xlContinue', 'Нет', '', 'btn grow') + btn('xlSetup', 'Да', '', 'btn primary grow')),
    'xlQuestion',
  )
}
function xlQuickSummary(b, plan) {
  return box(
    headline('Проверка загрузки') +
      bill([
        ['Строк для импорта', b.sets[b.index].rows.length - b.sets[b.index].skip],
        ['Новых товаров', plan.newItems.length],
        ['Уже в каталоге', plan.matches],
        b.kind !== 'goods' && ['В документе', xlVolume(plan)],
      ]) +
      (plan.opening
        ? note('Будет проведён приход на «' + esc(warehouse()) + '». Сумма ' + money(0) + '.')
        : b.kind === 'goods'
          ? note('Остатки не изменятся.')
          : note('Остатки изменятся после проведения документа.')) +
      btn('xlReview', 'Проверить строки', 'FileSpreadsheet'),
  )
}
function addressSummary(b, add, duplicate) {
  sheet(
    contactTitle(),
    '<small class="addressFileName">' +
      esc(b.file.name) +
      '</small>' +
      bill([
        ['Строк для импорта', b.rows.length - b.skip],
        ['Уже есть', duplicate],
      ]) +
      btn('addressReview', 'Проверить строки', 'FileSpreadsheet') +
      primary('addressApply', 'Добавить · ' + add.length, 'UserRoundPlus'),
    'addressSummary',
  )
  $('dialog [data-a=addressApply]').disabled = !add.length
}

function filePreviewScene(key) {
  if (
    ![
      'guideGesture',
      'guidePeople',
      'importSkip',
      'importBuyerMap',
      'importSupplierMap',
      'importAsk',
      'importPrefs',
    ].includes(key)
  )
    return false
  // Сцены сравнения используют только изолированный набор учебных данных.
  delete pref.stockGuide
  pref.partyGuide = key === 'guidePeople'
  pref.swipeGuide = key === 'guideGesture'
  pref['quickExcel' + role] = true
  delete pref['skipColumnQuestion' + role]
  if (key === 'guideGesture') {
    pref.catalog2mode = 0
    go('catalog')
  } else if (key === 'importAsk') {
    go('files')
    xlOpen('goods')
  } else if (key === 'importPrefs') {
    go('files')
    go('xlConfig')
  } else if (key === 'importSkip') {
    contactScene('contactImport')
  } else {
    doAction(key === 'importSupplierMap' ? 'suppliers' : 'buyers')
    if (key !== 'guidePeople') openAddressBook(true)
  }
  return true
}
