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
    .map((x) => [esc(x.name), optionMark(x.optionColors?.[obj[x.id]]) + esc(obj[x.id])])
const columnInputs = (scope, obj) =>
  columnList(scope)
    .filter((x) => x.enabled && columnAllowed(x, obj.k))
    .map((x) => {
      const value = obj[x.id] ?? ''
      const opts = ['', ...x.options]
      if (value && !opts.includes(value)) opts.push(value)
      return x.kind === 'Список значений'
        ? sel(x.id, esc(x.name), opts, value)
        : x.kind === 'Многострочный текст'
          ? '<label>' +
            esc(x.name) +
            '<textarea rows="3" name="' +
            esc(x.id) +
            '">' +
            esc(value) +
            '</textarea></label>'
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
function fieldHandle(label) {
  return (
    '<button class="plGrip" type="button" aria-label="Переместить · ' +
    esc(label) +
    '">' +
    I('GripVertical', 22) +
    '</button>'
  )
}
const fieldPalette = {
  '': 'Без цвета',
  '#1F2937': 'Чёрный',
  '#64748B': 'Серый',
  '#CAD2DE': 'Серебристый',
  '#F8FAFC': 'Белый',
  '#245BF5': 'Синий',
  '#149ABB': 'Голубой',
  '#178458': 'Зелёный',
  '#FBC23C': 'Жёлтый',
  '#DF6334': 'Оранжевый',
  '#CA3752': 'Красный',
  '#8C4EC4': 'Фиолетовый',
}
function optionMark(color, empty = false) {
  return color && /^#[a-f0-9]{6}$/i.test(color)
    ? '<i class="optionDot" style="background:' + color + '"></i>'
    : empty
      ? '<i class="optionDot empty"></i>'
      : ''
}
function optionLine(value, color = '') {
  return (
    '<div class="fieldOrder"><button type="button" class="colorPick" aria-expanded="false" data-color="' +
    (/^#[a-f0-9]{6}$/i.test(color) ? color : '') +
    '">' +
    optionMark(color, true) +
    '</button><input aria-label="Вариант" autocomplete="off" placeholder="Новое значение" value="' +
    esc(value) +
    '"><button type="button" class="icbtn" aria-label="Убрать вариант">' +
    I('Minus', 19) +
    '</button>' +
    fieldHandle(value || 'Вариант') +
    '</div>'
  )
}
function setupOptions() {
  const list = $('#fieldOptions')
  if (!list) return
  function clearOptionError() {
    const el = $('dialog .error')
    if (el && el.textContent.includes('вариант')) el.textContent = ''
  }
  list.addEventListener('input', clearOptionError)
  function hideColors(restore = false) {
    const open = list.querySelector('.colorPick[aria-expanded=true]')
    if (!open) return
    open.setAttribute('aria-expanded', 'false')
    list.querySelector('.optionPalette')?.remove()
    if (restore) open.focus({ preventScroll: true })
  }
  list.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && list.querySelector('.optionPalette')) {
      e.preventDefault()
      e.stopPropagation()
      hideColors(true)
    }
  })
  const label = () =>
    Array.from(list.children).forEach((el, i) => {
      const v = el.querySelector('input').value.trim() || 'Вариант ' + (i + 1)
      const btn = el.querySelector('.colorPick')
      btn.setAttribute(
        'aria-label',
        'Цвет · ' + v + ' · ' + (fieldPalette[btn.dataset.color] ?? btn.dataset.color),
      )
      el.querySelector('.plGrip').setAttribute('aria-label', 'Переместить · ' + v)
      el.querySelector('.icbtn').setAttribute('aria-label', 'Убрать · ' + v)
    })
  const add = () => {
    hideColors()
    if (!list.lastElementChild?.querySelector('input').value.trim())
      list.lastElementChild?.querySelector('input').focus()
    else {
      list.insertAdjacentHTML('beforeend', optionLine(''))
      list.lastElementChild.querySelector('input').focus()
    }
    label()
  }
  $('#addOption').onclick = add
  list.addEventListener('keydown', (e) => {
    if (e.target.matches('.fieldOrder > input') && e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      const next = e.target.parentNode.nextElementSibling
      if (next) next.querySelector('input').focus()
      else add()
    }
  })
  list.addEventListener('click', (e) => {
    if (e.target.closest('.customSwatch')) return
    const btn = e.target.closest('.colorPick')
    const choice = e.target.closest('[data-swatch]')
    if (choice) {
      const host = choice.closest('.fieldOrder').querySelector('.colorPick')
      host.dataset.color = choice.dataset.swatch
      host.innerHTML = optionMark(choice.dataset.swatch, true)
      hideColors(true)
      label()
      return
    }
    const expanded = btn?.getAttribute('aria-expanded') === 'true'
    hideColors()
    if (btn && !expanded) {
      btn.setAttribute('aria-expanded', 'true')
      const host = btn.parentNode
      host.insertAdjacentHTML(
        'beforeend',
        '<div class="optionPalette" role="group" aria-label="Цвет значка">' +
          Object.entries(fieldPalette)
            .map(
              ([v, name]) =>
                '<button type="button" data-swatch="' +
                v +
                '" aria-pressed="' +
                (btn.dataset.color === v) +
                '" aria-label="' +
                name +
                '">' +
                optionMark(v, true) +
                '</button>',
            )
            .join('') +
          '<label class="customSwatch">Другой цвет<input type="color" aria-label="Другой цвет" value="' +
          (btn.dataset.color || '#245bf5') +
          '"></label></div>',
      )
      const custom = host.querySelector('.customSwatch input')
      custom.oninput = () => {
        btn.dataset.color = custom.value
        btn.innerHTML = optionMark(custom.value, true)
        host.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false')
        label()
      }
      custom.onchange = () => {
        custom.oninput()
        hideColors(true)
      }
      ;(host.querySelector('[aria-pressed=true]') || custom).focus({ preventScroll: true })
      host.querySelector('.optionPalette').scrollIntoView({ block: 'nearest' })
      return
    }
    const del = e.target.closest('.icbtn')
    if (!del) return
    clearOptionError()
    const row = del.closest('.fieldOrder'),
      next = row.nextElementSibling || row.previousElementSibling
    if (!next) {
      row.querySelector('input').value = ''
      const color = row.querySelector('.colorPick')
      color.dataset.color = ''
      color.innerHTML = optionMark('', true)
      row.querySelector('input').focus()
    } else {
      row.remove()
      next.querySelector('input').focus()
    }
    label()
  })
  list.addEventListener('input', label)
  bindRowSort(list, '.fieldOrder', label, $('dialog'))
  label()
}
function columnsMenu(scope) {
  if (!dir()) return deny()
  const isGood = scope === 'goods'
  sheet(
    isGood ? 'Поля товаров' : 'Доп. поля в документах',
    card(
      '<div id="fieldOrder">' +
        columnList(scope)
          .map(
            (x) =>
              '<div class="fieldOrder" data-field-id="' +
              esc(x.id) +
              '">' +
              row(
                'column:' + x.id,
                esc(x.name),
                x.kind + (x.enabled ? '' : ' · Скрыто') + (x.excel ? ' · Excel' : ''),
                'ListFilter',
              ) +
              (columnList(scope).length > 1 ? fieldHandle(x.name) : '') +
              '</div>',
          )
          .join('') +
        '</div>' +
        row('column:' + scope, 'Создать своё поле', '', 'Plus'),
    ),
    'columnList',
  )
  bindRowSort(
    $('#fieldOrder'),
    '.fieldOrder',
    (_, rows) => {
      if (!dir()) return
      const fields = columnList(scope)
      const next = rows.map((el) => fields.find((f) => f.id === el.dataset.fieldId))
      if (next.some((x) => !x) || next.every((x, i) => x === fields[i])) return
      let idx = 0
      db.columns = db.columns.map((x) => (x.scope === scope ? next[idx++] : x))
      record('Изменён порядок полей · ' + (isGood ? 'Товары' : 'Документы'))
    },
    $('dialog'),
  )
}
function columnEditor(key) {
  if (!dir()) return deny()
  const old = db.columns?.find((x) => x.id === key)
  const scope = old?.scope || key
  if (!['goods', 'docs'].includes(scope)) return
  const goods = scope === 'goods'
  const typesList = ['Строка', 'Число', 'Дата', 'Многострочный текст', ...(goods ? ['Список значений'] : [])]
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
            headline('Варианты выбора') +
            '<div id="fieldOptions">' +
            (old?.options?.length ? old.options : [''])
              .map((v) => optionLine(v, old?.optionColors?.[v]))
              .join('') +
            '</div><button type="button" class="btn link full" id="addOption">' +
            I('Plus', 19) +
            'Добавить вариант</button>' +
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
    ),
    'columnEdit:' + scope,
  )
  setupOptions()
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
  const options =
    kind === 'Список значений'
      ? $$('#fieldOptions .fieldOrder > input')
          .map((x) => x.value.trim())
          .filter(Boolean)
      : []
  const keys = options.map((x) => x.toLocaleLowerCase('ru'))
  if (new Set(keys).size !== keys.length) return fail('Уберите повторяющиеся варианты.')
  const docs = docKeys.filter((k) => f['doc_' + k])
  if (kind === 'Список значений' && !options.length) return fail('Добавьте варианты выбора.')
  if (scope === 'docs' && f.enabled && !docs.length) return fail('Выберите хотя бы один вид документа.')
  const column = {
    id: old?.id || 'attr' + (all.length + 1),
    scope,
    name,
    kind,
    options,
    optionColors: Object.fromEntries(
      $$('#fieldOptions .colorPick').flatMap((btn) => {
        const key = btn.parentNode.querySelector('input').value.trim()
        return options.includes(key) && btn.dataset.color ? [[key, btn.dataset.color]] : []
      }),
    ),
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
