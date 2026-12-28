// Значения сохраняются по неизменяемому ключу. Скрытие поля не меняет документы задним числом.
const columnList = (scope, archived = false) =>
  (db.columns || []).filter((x) => x.scope === scope && !!x.archived === archived)
const columnAllowed = (x, k) => x.scope === 'goods' || x.docs.includes(k)
// Поле в шапке задаёт общее значение. Отдельная строка может его переопределить, в том числе очистить.
function documentLineFields(d, line, kind = d.k) {
  return Object.fromEntries(
    columnList('docs')
      .filter((x) => columnAllowed(x, kind) && columnAllowed(x, d.k))
      .map((x) => [x.id, line?.[x.id] ?? d[x.id] ?? '']),
  )
}
function lineFieldText(d, line) {
  if (!admin()) return ''
  const values = documentLineFields(d, line)
  const fields = columnList('docs')
    .filter((x) => x.enabled && values[x.id] !== undefined && String(values[x.id]) !== '')
    .map((x) => esc(x.name) + ' · ' + esc(values[x.id]))
  return fields.length ? '<span class="lineFields">' + fields.join(' · ') + '</span>' : ''
}
function docFieldSummary(d, id) {
  if (!d.lines?.length) return d[id] ?? ''
  return [...new Set(d.lines.map((l) => l[id] ?? d[id] ?? '').filter((v) => v !== ''))].join(' · ')
}
const exportColumns = (scope, obj) =>
  columnList(scope)
    .filter((x) => x.excel && x.enabled)
    .map((x) => {
      if (!obj) return x.name
      const v = scope === 'docs' && obj.lines ? docFieldSummary(obj, x.id) : obj[x.id]
      return v !== undefined && v !== '' && x.kind === 'Число' && Number.isFinite(Number(v))
        ? Number(v)
        : (v ?? '')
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
        '<div class="optionPalette" role="group" aria-label="Цвет значка"><b>Цвет значка</b>' +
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
      host.scrollIntoView({ block: 'nearest', behavior: 'instant' })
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
  bindRowSort(list, '.fieldOrder', label, $('dialog.settingPage > .pad') || $('dialog'))
  label()
}
const fieldTemplates = [
  { name: 'Цвет', options: ['Чёрный', 'Синий', 'Серебристый'], colors: ['#1F2937', '#245BF5', '#CAD2DE'] },
  { name: 'Размер', options: ['S', 'M', 'L', 'XL'] },
  { name: 'Бренд', options: [] },
]
function productTemplates() {
  const names = [pref.field, ...(db.columns || []).filter((f) => f.scope === 'goods').map((f) => f.name)]
  return (
    headline('Шаблоны') +
    card(
      pfSwitch('show_expiry', 'Срок годности', { show_expiry: pref.show_expiry !== false }) +
        fieldTemplates
          .map(({ name, options }, i) =>
            names.some((n) => n?.trim().toLowerCase() === name.toLowerCase())
              ? ''
              : row('presetField:' + i, name, options.length ? 'Список значений' : 'Строка', 'Plus'),
          )
          .join(''),
    )
  )
}
function newFieldTemplate(index) {
  if (!dir() || modal !== 'columnList' || !fieldTemplates[index]) return deny()
  const t = fieldTemplates[index]
  columnEditor('goods')
  const f = $('[data-form=columnSave]')
  f.elements.name.value = t.name
  if (!t.options.length) return
  f.elements.kind.value = 'Список значений'
  $('#fieldValues').hidden = false
  $('#fieldOptions').innerHTML = t.options.map((v, i) => optionLine(v, t.colors?.[i])).join('')
  $('#fieldOptions').dispatchEvent(new Event('input', { bubbles: true }))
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
                x.kind +
                  (x.enabled ? '' : ' · Скрыто') +
                  (x.excel
                    ? ' · Excel' +
                      (excelDefaults().includes(x.id)
                        ? ' ' + excelLetters(excelDefaults().indexOf(x.id))
                        : '')
                    : ''),
                'ListFilter',
              ) +
              (columnList(scope).length > 1 ? fieldHandle(x.name) : '') +
              '</div>',
          )
          .join('') +
        '</div>' +
        row('column:' + scope, 'Создать своё поле', '', 'Plus') +
        (columnList(scope, true).length
          ? row('archivedFields:' + scope, 'Архив полей', String(columnList(scope, true).length), 'Archive')
          : ''),
    ) + (isGood ? productTemplates() : ''),
    'columnList',
  )
  const expiry = $('dialog [name=show_expiry]')
  if (isGood && expiry)
    expiry.onchange = () => {
      if (!dir()) return deny()
      pref.show_expiry = expiry.checked
      record('Срок годности · ' + (expiry.checked ? 'показан' : 'скрыт'))
      updateFieldVisibility()
    }
  bindRowSort(
    $('#fieldOrder'),
    '.fieldOrder',
    (_, rows) => {
      if (!dir()) return
      const fields = columnList(scope)
      const next = rows.map((el) => fields.find((f) => f.id === el.dataset.fieldId))
      if (next.some((x) => !x) || next.every((x, i) => x === fields[i])) return
      let idx = 0
      db.columns = db.columns.map((x) => (x.scope === scope && !x.archived ? next[idx++] : x))
      record('Изменён порядок полей · ' + (isGood ? 'Товары' : 'Документы'))
    },
    $('dialog'),
  )
}
function archiveFields(scope) {
  if (!dir() || !['docs', 'goods'].includes(scope)) return deny()
  sheet(
    'Архив полей',
    card(
      columnList(scope, true)
        .map((f) => row('restoreField:' + f.id, esc(f.name), 'Восстановить', 'History'))
        .join(''),
    ),
    'columnEdit:' + scope,
  )
}
function archiveField(key, action) {
  const field = db.columns?.find((f) => f.id === key)
  if (!dir() || !field) return deny()
  const restoring = action === 'restoreField'
  if (restoring !== !!field.archived) return deny()
  if (action === 'askArchive') {
    sheet(
      'Убрать «' + esc(field.name) + '»?',
      note('Поле исчезнет из форм и Excel. Введённые значения сохранятся в архиве.') +
        primary('archiveField:' + key, 'В архив', 'Archive') +
        goLink('column:' + key, 'Отмена'),
      'returnColumn:' + key,
    )
    return
  }
  if (!restoring) saveFieldExcel(field.id, 'off', false)
  field.archived = !restoring
  record((restoring ? 'Восстановлено поле · ' : 'Поле в архиве · ') + field.name)
  columnsMenu(field.scope)
}
function columnEditor(key) {
  if (!dir()) return deny()
  const old = db.columns?.find((x) => x.id === key)
  if (old?.archived) return deny()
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
              .map(
                (k, i) =>
                  (i === 4
                    ? '<button class="moreDocKinds" type="button" aria-controls="extraDocKinds" aria-expanded="false">Другие документы' +
                      I('ChevronDown', 19) +
                      '</button><div id="extraDocKinds" hidden>'
                    : '') +
                  pfSwitch('doc_' + k, types[k][0], {
                    ['doc_' + k]: old ? old.docs.includes(k) : ['inc', 'sale'].includes(k),
                  }),
              )
              .join('') +
            '</div>') +
        fieldExcelControl(old) +
        pfSwitch('enabled', 'Показывать поле', { enabled: old?.enabled ?? true }),
    ),
    'columnEdit:' + scope,
  )
  const formEl = $('[data-form=columnSave]')
  if (formEl.closest('.settingPage')) {
    formEl.id = 'columnEditForm'
    const submit = formEl.querySelector('[type=submit]')
    submit.setAttribute('form', formEl.id)
    $('dialog').append(submit)
  }
  const more = $('.moreDocKinds')
  if (more) {
    const box = $('#extraDocKinds')
    more.onclick = () => {
      box.hidden = !box.hidden
      more.setAttribute('aria-expanded', String(!box.hidden))
    }
    if (box.querySelector(':checked')) more.click()
  }
  if (old)
    $('dialog .top').insertAdjacentHTML(
      'beforeend',
      icon('askArchive:' + old.id, 'Archive', 'Убрать поле в архив'),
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
    (scope === 'goods' && ['срок годности', 'годен до'].includes(name.toLowerCase())) ||
    all.some((x) => x.scope === scope && x !== old && name.toLowerCase() === x.name.toLowerCase()) ||
    name === pref[scope === 'goods' ? 'field' : 'docField']
  )
    return fail('Укажите другое название. Проверьте также архив полей.')
  if (old?.archived || (old && old.scope !== scope)) return deny()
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
    excel: f.excel !== 'off',
    enabled: !!f.enabled,
  }
  if (!saveFieldExcel(column.id, f.excel, column.enabled)) return fail('Этот столбец занят. Выберите другой.')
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

// Карточка поля и экран обмена используют одну карту столбцов.
function fieldExcelControl(field) {
  const pos = field ? excelDefaults().indexOf(field.id) : -1
  const options = [
    ['off', 'Не выгружать'],
    ['auto', 'Автоматически · в конец'],
  ]
  const fields = exchangeFields()
  const map = excelDefaults()
  const list = Array.from({ length: 256 }, (_, i) => {
    const occupied = map[i] && map[i] !== field?.id
    const l = excelLetters(i)
    return (
      '<option value="' +
      i +
      '" ' +
      (i === pos ? 'selected ' : '') +
      (occupied ? 'disabled' : '') +
      '>' +
      l +
      (occupied ? ' · ' + esc(fields[map[i]] || 'Занят') : '') +
      '</option>'
    )
  }).join('')
  return sel('excel', 'Столбец Excel', options, field?.excel === false ? 'off' : 'auto').replace(
    '</select>',
    list + '</select>',
  )
}
function saveFieldExcel(id, position, enabled) {
  const map = [...excelDefaults()]
  const old = map.indexOf(id)
  if (!enabled || position === 'off' || position === 'auto') position = -1
  else {
    position = Number(position)
    if (
      !Number.isInteger(position) ||
      position < 0 ||
      position > 255 ||
      (map[position] && map[position] !== id)
    )
      return false
  }
  if (old === position) return true
  if (old >= 0) map[old] = ''
  if (position >= 0) map[position] = id
  while (!map.at(-1) && map.length) map.pop()
  pref.excelMap = Array.from(map, (x) => x || '')
  return true
}
// Выделяем заданные столбцы под доп. поля, не затирая обязательные реквизиты.
function mapExportFields(rows, ...scopes) {
  const fields = scopes.flatMap((scope) => columnList(scope).filter((f) => f.excel && f.enabled))
  const first = rows[0].length - fields.length
  const slots = [],
    fixed = new Set()
  fields.forEach((f, i) => {
    const to = excelDefaults().indexOf(f.id)
    if (to < 0) return
    slots[to] = first + i
    fixed.add(first + i)
  })
  if (!fixed.size) return rows
  let k = 0
  for (let i = 0; i < rows[0].length; i++) {
    if (fixed.has(i)) continue
    while (slots[k] != null) k++
    slots[k++] = i
  }
  return rows.map((row) => Array.from(slots, (i) => (i == null ? '' : row[i])))
}
