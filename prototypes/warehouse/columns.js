// Значения сохраняются по неизменяемому ключу. Скрытие поля не меняет документы задним числом.
const columnList = (scope) => (db.columns || []).filter((x) => x.scope === scope)
const columnAllowed = (x, k) => x.scope === 'goods' || x.docs.includes(k)
const exportColumns = (scope, obj) =>
  columnList(scope)
    .filter((x) => x.excel && x.enabled)
    .map((x) => {
      if (!obj) return x.name
      const v = obj[x.id]
      return v !== undefined && v !== '' && x.kind === 'Число' ? Number(v) : (v ?? '')
    })
const columnPairs = (scope, obj) =>
  columnList(scope)
    .filter((x) => obj[x.id] !== undefined && obj[x.id] !== '')
    .map((x) => [esc(x.name), esc(obj[x.id])])
const columnInputs = (scope, obj) =>
  columnList(scope)
    .filter((x) => x.enabled && columnAllowed(x, obj.k))
    .map((x) => {
      const value = obj[x.id] ?? ''
      const opts = ['', ...x.options]
      if (value && !opts.includes(value)) opts.push(value)
      return x.kind === 'Список значений'
        ? sel(x.id, esc(x.name), opts, value)
        : inp(
            x.id,
            esc(x.name),
            value,
            '',
            x.kind === 'Дата' ? 'date' : x.kind === 'Число' ? 'number' : 'text',
          )
    })
    .join('')
const docKeys = ['inc', 'sale', 'count', 'move', 'back', 'vendor', 'loss', 'quote', 'order', 'kit']
function columnsMenu(scope) {
  if (!dir()) return deny()
  const isGood = scope === 'goods'
  sheet(
    isGood ? 'Поля товаров' : 'Доп. поля в документах',
    card(
      columnList(scope)
        .map((x) => row('column:' + x.id, esc(x.name), x.kind + (x.enabled ? '' : ' · Скрыто'), 'ListFilter'))
        .join('') + row('column:' + scope, 'Создать своё поле', '', 'Plus'),
    ) + goLink('customNames', 'Назад'),
  )
}
function columnEditor(key) {
  if (!dir()) return deny()
  const old = db.columns?.find((x) => x.id === key)
  const scope = old?.scope || key
  if (!['goods', 'docs'].includes(scope)) return
  const goods = scope === 'goods'
  const typesList = ['Строка', 'Число', 'Дата', ...(goods ? ['Список значений'] : [])]
  sheet(
    old ? 'Изменить поле' : 'Создать своё поле',
    form(
      'columnSave',
      '<input type="hidden" name="scope" value="' +
        scope +
        '"><input type="hidden" name="key" value="' +
        (old?.id || '') +
        '">' +
        inp('name', 'Наименование', old?.name || '', '', 'text', required) +
        (old ? '<div>' + esc(old.kind) + '</div>' : sel('kind', 'Тип значения', typesList, 'Строка')) +
        (goods
          ? '<div id="fieldValues" ' +
            (old?.kind === 'Список значений' ? '' : 'hidden') +
            '>' +
            inp('options', 'Значения через запятую', old?.options.join(', ') || '') +
            '</div>'
          : headline('Использовать в документах') +
            docKeys
              .map((k) =>
                pfSwitch('doc_' + k, types[k][0], {
                  ['doc_' + k]: old ? old.docs.includes(k) : ['inc', 'sale'].includes(k),
                }),
              )
              .join('')) +
        pfSwitch('excel', 'Столбец Excel', { excel: old?.excel ?? true }) +
        pfSwitch('enabled', 'Показывать поле', { enabled: old?.enabled ?? true }),
    ) + goLink('columns:' + scope, 'Назад'),
  )
}
function saveColumn(f) {
  if (!dir()) return deny()
  const all = (db.columns ??= [])
  const old = all.find((x) => x.id === f.key)
  const scope = f.scope,
    name = f.name.trim(),
    kind = old?.kind || f.kind
  if (
    !name ||
    !['goods', 'docs'].includes(scope) ||
    columnList(scope).some((x) => x !== old && name.toLowerCase() === x.name.toLowerCase()) ||
    name === pref[scope === 'goods' ? 'field' : 'docField']
  )
    return fail('Укажите уникальное название поля.')
  const options = [
    ...new Set(
      (f.options || '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ]
  const docs = docKeys.filter((k) => f['doc_' + k])
  if (kind === 'Список значений' && !options.length) return fail('Добавьте варианты выбора.')
  if (scope === 'docs' && f.enabled && !docs.length) return fail('Выберите хотя бы один вид документа.')
  const column = {
    id: old?.id || 'attr' + (all.length + 1),
    scope,
    name,
    kind,
    options,
    docs,
    excel: !!f.excel,
    enabled: !!f.enabled,
  }
  if (old) Object.assign(old, column)
  else all.push(column)
  record('Настроено поле · ' + name)
  if (route === 'edit') {
    const host = $('#productColumns')
    if (host) host.innerHTML = columnInputs('goods', { ...product(id), ...editData() })
  }
  columnsMenu(scope)
}
document.addEventListener('change', (e) => {
  if (e.target.closest('[data-form=columnSave]') && e.target.name === 'kind' && $('#fieldValues'))
    $('#fieldValues').hidden = e.target.value !== 'Список значений'
})
