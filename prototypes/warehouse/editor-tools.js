const editorLineFields = [
  ['sku', 'Артикул', true],
  ['code', 'Штрихкод', true],
  ['note', 'Описание', true],
  ['img', 'Изображение', true],
  ['amount', 'Суммы', true],
  ['unit', 'Единица измерения', false],
  ['cat', 'Группа', false],
]
function editorSettings() {
  const fields = editorLineFields.filter(
    ([k]) => k !== 'amount' || (priced(doc.k) && cashVisible(doc.k)) || (doc.k === 'count' && canCost()),
  )
  sheet(
    'Настройки списка',
    form(
      'listPrefs',
      headline('Показывать поля') +
        fields
          .map(
            ([name, t, initial]) =>
              '<label class="line"><span class="grow">' +
              t +
              '</span><input type="checkbox" class="option" name="' +
              name +
              '" ' +
              (setting(name, name === 'amount' ? doc.k !== 'count' : initial) ? 'checked' : '') +
              '></label>',
          )
          .join(''),
      'Применить',
    ),
  )
}
function editorMenu() {
  const hasRows = doc.lines.length > 0
  const actions = [
    doc.k === 'count' && ['invMissing', 'Отсутствующие товары', 'Eye'],
    doc.k === 'count' && ['countall', 'Добавить весь склад', 'ListChecks', 'Подставить остатки по учёту'],
    doc.returnPool && !hasRows && ['retSources', 'Выбрать исходный документ', 'FileText'],
    hasRows
      ? ['draftPrint', 'Печать', 'Printer']
      : admin() && Object.hasOwn(pfStockTypes, doc.k) && ['draftForms', 'Печатные формы', 'Printer'],
    hasRows && canFiles() && ['draftExport', 'Экспорт в Excel', 'FileSpreadsheet'],
    ['inc', 'count'].includes(doc.k) &&
      exchangeAllowed(doc.k) && ['xlOpen:' + doc.k, 'Импорт из Excel', 'Upload'],
    ['listPrefs', 'Настройки списка', 'SlidersHorizontal'],
    ['sortList', 'Сортировка', 'ArrowDownAZ'],
    ['draft', 'Сохранить в черновики', 'FileText'],
    ['discard', 'Отменить ввод', 'X'],
    ['draftHelp', 'Справка', 'CircleHelp'],
  ]
  return sheet(
    types[doc.k][0],
    card(
      actions
        .filter(Boolean)
        .map(([action, label, ic, sub]) => row(action, label, sub, ic))
        .join(''),
    ),
  )
}
function editorHelp() {
  return sheet(
    'Работа с документом',
    card(
      row(
        'additems',
        'Добавить товар',
        doc.returnPool ? 'Выберите товар и исходный документ.' : 'Укажите количество для каждой позиции.',
        'Plus',
      ) +
        row('docscan', 'Отсканировать код', 'Проверьте товар перед добавлением.', 'ScanBarcode') +
        (doc.k === 'count'
          ? row(
              'invMissing',
              'Отсутствующие товары',
              'Выберите то, чего нет на полке. В ведомости появится ноль.',
              'Eye',
            )
          : '') +
        row(
          'draft',
          'Продолжить позже',
          'Черновик сохранит введённые данные. Остатки изменятся после проведения.',
          'FileText',
        ),
    ),
  )
}
function editorSortRows(d) {
  const sort = pref['editorSort' + role] || []
  const values = d.lines.map((l, i) => ({ l, i }))
  if (sort.length)
    values.sort((a, b) => {
      const get = (o, key) => (key === 'qty' ? o.l.q : key === 'added' ? o.i : (product(o.l.p)[key] ?? ''))
      for (const [k, direction] of sort) {
        const x = get(a, k),
          y = get(b, k)
        const difference =
          typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'ru', { numeric: true })
        if (difference) return direction * difference
      }
      return a.i - b.i
    })
  return values
}
function editLines(d) {
  return editorSortRows(d)
    .map(({ l, i }) => {
      const p = product(l.p)
      const hint = [
        l.sourceDoc && docNumber(findDoc(l.sourceDoc)),
        setting('sku') && p.sku,
        setting('code') && p.code,
        setting('note') && p.note,
        setting('cat', false) && folderPath(p.cat),
      ]
        .filter(Boolean)
        .map(esc)
      const count = setting('unit', false) ? itemQty(p, l.q) : num(l.q)
      let value = d.k === 'count' ? num(l.before) + ' → ' + count : count
      if (setting('amount') && priced(d.k) && cashVisible(d.k)) {
        hint.push('<span class="priceUnits">' + count + ' × ' + money(l.price) + '</span>')
        value = money(round(l.q * l.price))
      } else if (setting('amount', false) && d.k === 'count' && canCost() && l.q !== l.before) {
        hint.push('Разница ' + money(round((l.q - l.before) * l.buy)))
      }
      const sub =
        hint.join(' · ') +
        lineFieldText(d, l) +
        (modifiedDate(l) ? '<span class="changedAt">Изм. ' + modifiedDate(l) + '</span>' : '')
      return swipeEditorRow(
        i,
        row(
          l.sourceDoc ? 'retEdit:' + i : 'line:' + p.id,
          esc(p.name),
          sub,
          setting('img') ? art(p) : '',
          '<b>' + value + '</b>',
        ),
      )
    })
    .join('')
}
function draftSnapshot() {
  if (route !== 'editor' || !doc || !doc.lines.length || !permit(doc.k) || !checkNumber()) return
  if (!doc.date || doc.date > day()) return fail('Проверьте дату документа.')
  if (
    priced(doc.k) &&
    (!Number.isFinite(doc.total) ||
      doc.discount < 0 ||
      doc.discount > 100 ||
      doc.paid > doc.total ||
      doc.paid < 0)
  )
    return fail('Проверьте скидку и оплату.')
  return {
    ...structuredClone(doc),
    previewDraft: true,
    serialNo: upcomingNumber(doc.k),
    time: time(),
    lines: editorSortRows(doc).map(({ l }) => ({ ...l })),
  }
}
function exportEditor(fmt) {
  if (!canFiles()) return deny()
  const source = draftSnapshot()
  if (!source) return
  if (fmt) return saveLines(source, fmt)
  sheet(
    'Экспорт черновика',
    card(
      row('draftFile:xlsx', 'Excel (.xlsx)', '', 'FileSpreadsheet') +
        row('draftFile:csv', 'CSV (.csv)', '', 'FileText'),
    ),
  )
}
