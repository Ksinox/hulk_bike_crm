// Вложенные экраны работают с тем же товаром и документом, что и каталог.
const tagColors = [
  '#cf3030',
  '#c2185b',
  '#7b1fa2',
  '#512da8',
  '#303f9f',
  '#1976d2',
  '#0288d1',
  '#0097a7',
  '#00796b',
  '#388e3c',
  '#689f38',
  '#afb42b',
  '#fbc02d',
  '#f57c00',
  '#e64a19',
]
const safeColor = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : tagColors[5])
const tagNames = (s) => [
  ...new Set(
    (s || '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
  ),
]
function tagPool() {
  const list = [...(db.tags || [])]
  for (const name of db.items.flatMap((p) => tagNames(p.tags)))
    if (!list.some((t) => t.name === name)) list.push({ name, color: tagColors[5] })
  return list
}
function tagsHTML(s) {
  const pool = tagPool()
  return tagNames(s)
    .map(
      (name) =>
        '<span class="tagToken" style="--mark:' +
        safeColor(pool.find((t) => t.name === name)?.color) +
        '">' +
        esc(name) +
        '</span>',
    )
    .join('')
}
let selectedNames, newTag, newTagColor
function chooseTags(first = false) {
  if (!canEdit() || route !== 'edit') return deny()
  if (first) selectedNames = new Set(tagNames($('main [name=tags]').value))
  const rows = tagPool()
    .map(({ name, color }, i) =>
      btn(
        'pickTag:' + i,
        '<span class="mark" style="background:' +
          safeColor(color) +
          '">' +
          (selectedNames.has(name) ? I('Check') : '') +
          '</span>' +
          esc(name),
        '',
        'tagChoice',
      ),
    )
    .join('')
  sheet(
    'Метки',
    '<div class="flex"><input type="search" aria-label="Поиск меток" placeholder="Найти метку" id="tagSearch">' +
      icon('addTag', 'Plus', 'Новая метка') +
      '</div>' +
      (rows ? '<div id="tagChoices">' + rows + '</div>' : btn('addTag', 'Добавить метку', 'Tag')) +
      primary('applyTags', 'Готово', 'Check'),
    'tags',
  )
  $$('.tagChoice').forEach((el, i) =>
    el.setAttribute('aria-pressed', String(selectedNames.has(tagPool()[i].name))),
  )
}
function tagEditor() {
  sheet(
    'Новая метка',
    form(
      'tag',
      inp('name', 'Название', newTag, 'Например, Jog', 'text', 'required maxlength="40"') +
        row(
          'tagColor',
          'Выбрать цвет',
          '',
          '',
          '<span class="mark" style="background:' + safeColor(newTagColor) + '"></span>',
        ),
      'Добавить',
    ) + goLink('cancelTag', 'Вернуться к меткам'),
  )
}
function palette(tag) {
  sheet(
    'Выбор цвета',
    '<div class="swatches">' +
      tagColors
        .map((c, i) =>
          btn(
            (tag ? 'newColor:' : 'minColor:') + i,
            '<span style="background:' +
              c +
              '">' +
              ((tag ? newTagColor : pref.minColor) === c ? I('Check') : '') +
              '</span>',
            '',
            'colorChoice',
            'Цвет ' + c,
          ),
        )
        .join('') +
      '</div>' +
      (tag
        ? '<label>Другой цвет<input type="color" id="tagCustom" value="' +
          safeColor(newTagColor) +
          '"></label>'
        : '') +
      btn(tag ? 'returnTag' : 'lowSettings', 'Назад'),
  )
}
function minimumSettings() {
  sheet(
    'Минимальный остаток',
    card(
      toggle('minCard', 'Показывать в карточке товара', '', pref.minCard !== false) +
        toggle('showMin', 'Показывать в списке товаров') +
        row(
          'minPalette',
          'Цвет остатка ниже минимума',
          '',
          '',
          '<span class="mark" style="background:' + safeColor(pref.minColor || '#ba3444') + '"></span>',
        ),
    ) +
      card(
        toggle('lowNotify', 'Сообщать при открытии каталога') +
          row(
            'lowInterval',
            'Интервал проверки',
            '',
            'Clock3',
            pref.lowHours ? pref.lowHours + ' ч' : 'Сразу',
          ),
      ) +
      row('reorder', 'Нужно заказать', '', 'ShoppingBag', num(low().length)),
  )
}
function checkMinimum() {
  if (!admin() || route !== 'catalog' || !pref.lowNotify || !low().length) return
  const key = 'lastLow' + role + '-' + db.wh
  if (Date.now() - (pref[key] || 0) < (pref.lowHours || 0) * 3600000) return
  toast('Ниже минимального остатка · ' + low().length + ' поз.')
  pref[key] = Date.now()
  save()
}
function locationPicker() {
  sheet(
    'Текущий склад',
    '<input type="search" id="placeSearch" placeholder="Поиск склада" aria-label="Поиск склада">' +
      card(
        (admin() ? row('wh:-1', 'Все склады', '', 'Boxes', aggregate() ? I('Check') : '') : '') +
          db.places
            .map((t, j) =>
              db.placeInfo?.[j]?.hidden
                ? ''
                : row('wh:' + j, esc(t), '', 'Warehouse', !aggregate() && j === db.wh ? I('Check') : ''),
            )
            .join(''),
      ),
  )
}
function nestedAction(a, n) {
  switch (a) {
    case 'units':
      return unitPicker()
    case 'defaultUnit':
      if (!canEdit()) return deny()
      pref.unit = unitNames()[n]
      save()
      return unitPicker()
    case 'unitEdit':
      if (!canEdit()) return deny()
      return sheet(
        'Единица измерения',
        form(
          'unit',
          '<input type="hidden" name="old" value="' +
            esc(unitNames()[n]) +
            '">' +
            inp('unit', 'Название', unitNames()[n] || '', '', 'text', 'required maxlength="20"'),
        ) + goLink('units', 'К списку'),
      )
    case 'storeForm':
      return storeForm(n)
    case 'moneyCalc':
      return cashPad()
    case 'useAmount':
      return
    case 'newKind':
      return expenseCategory()
    case 'saveKind':
      return saveCategory()
    case 'cancelKind':
      return closeExpensePanel()
    case 'expenseView': {
      if (!canCost()) return deny()
      const x = db.expenses[n]
      return sheet(
        esc(x.name),
        bill([
          ['Дата', date(x.date)],
          ['Склад', esc(db.places[x.wh])],
          ['Категория', esc(x.cat)],
          ['Сумма', money(x.amount)],
        ]) + (x.photo ? '<img style="max-width:100%" alt="Чек" src="' + esc(x.photo) + '">' : ''),
      )
    }
    case 'chooseTags':
      return chooseTags(true)
    case 'pickTag': {
      const name = tagPool()[n].name
      if (selectedNames.has(name)) selectedNames.delete(name)
      else selectedNames.add(name)
      const el = $('[data-a="pickTag:' + n + '"]')
      el.setAttribute('aria-pressed', String(selectedNames.has(name)))
      el.querySelector('.mark').innerHTML = selectedNames.has(name) ? I('Check') : ''
      return
    }
    case 'addTag':
      newTag = ''
      newTagColor = tagColors[5]
      return tagEditor()
    case 'tagColor':
      newTag = $('dialog [name=name]').value
      return palette(true)
    case 'newColor':
      newTagColor = tagColors[n]
      return tagEditor()
    case 'returnTag':
      return tagEditor()
    case 'cancelTag':
      return chooseTags()
    case 'applyTags':
      $('main [name=tags]').value = [...selectedNames].join(', ')
      $('#tagDisplay').innerHTML = tagsHTML($('main [name=tags]').value)
      return shut()
    case 'lowSettings':
      return minimumSettings()
    case 'minPalette':
      return palette(false)
    case 'minColor':
      pref.minColor = tagColors[n]
      save()
      return minimumSettings()
    case 'lowInterval':
      return sheet(
        'Интервал проверки',
        form(
          'lowInterval',
          inp('hours', 'Часов от 0 до 24', pref.lowHours ?? 0, '', 'number', 'required max="24"') +
            '<small>0 — при каждом открытии каталога</small>',
        ),
      )
    case 'look':
      return sheet(
        'Внешний вид',
        card(
          toggle('grid', 'Плитки с фотографиями') +
            toggle('hideZero', 'Скрывать нулевые остатки') +
            row(
              'minPalette',
              'Цвет остатка ниже минимума',
              '',
              '',
              '<span class="mark" style="background:' + safeColor(pref.minColor || '#ba3444') + '"></span>',
            ),
        ),
      )
    case 'scanSettings':
      return sheet(
        'Сканирование штрихкодов',
        card(
          toggle('sound', 'Звук при считывании') +
            toggle('vibrate', 'Виброотклик') +
            toggle(
              'auto' + role,
              'Добавлять по одной',
              'При пакетном сканировании',
              pref['auto' + role] ?? pref.auto,
            ) +
            toggle(
              'weighted',
              'Весовой штрихкод',
              'Префикс 20, пять цифр артикула, пять цифр веса в граммах.',
            ) +
            row('delay', 'Сканер и пауза между кодами', '', 'Clock3', pref.delay + ' с'),
        ),
      )
    default:
      return false
  }
}
document.addEventListener('input', (e) => {
  const t = e.target
  if (t.id === 'tagSearch' || t.id === 'placeSearch') {
    const els = $$(
      t.id === 'tagSearch' ? '.tagChoice' : 'dialog [data-a^="wh:"], dialog [data-a^="targetWh:"]',
    )
    els.forEach((el) => {
      el.hidden = !el.textContent.toLowerCase().includes(t.value.trim().toLowerCase())
    })
  }
})
document.addEventListener('change', (e) => {
  if (e.target.id === 'tagCustom') {
    newTagColor = e.target.value
    tagEditor()
  }
})
function contactFields(p) {
  return (
    inp('address', 'Адрес', p.address) +
    inp('email', 'Эл. почта', p.email, '', 'email') +
    inp('tel', 'Телефон', p.tel, '', 'tel') +
    inp('tax', 'ИНН', p.tax) +
    inp('bank', 'Банковские реквизиты', p.bank)
  )
}
function printContacts() {
  return [pref.address, pref.email, pref.tel, pref.tax ? 'ИНН ' + pref.tax : '', pref.bank]
    .filter(Boolean)
    .map(esc)
    .join(' · ')
}
async function saveLines(d, ext) {
  const show = priced(d.k) && cashVisible(d.k)
  const rows = [
    [
      'Документ',
      'Дата',
      'Товар',
      'Артикул',
      'Единица',
      'Количество',
      ...(show ? ['Цена до скидки', 'Скидка, %'] : []),
      ...exportColumns('docs'),
      ...exportColumns('goods'),
    ],
    ...d.lines.map((l) => {
      const p = product(l.p)
      return [
        types[d.k][0] + ' №' + d.id,
        d.date,
        p.name,
        p.sku,
        p.unit,
        l.q,
        ...(show ? [l.price, d.discount || 0] : []),
        ...exportColumns('docs', d),
        ...exportColumns('goods', p),
      ]
    }),
  ]
  try {
    const fileName = 'Документ-' + d.id + '.' + ext
    if (ext === 'csv') {
      const quote = (v) =>
        '"' +
        String(v)
          .replace(/^([\s]*[=+@-])/, "'$1")
          .replaceAll('"', '""') +
        '"'
      const blob = new Blob(['\uFEFF', rows.map((line) => line.map(quote).join(';')).join('\r\n')], {
        type: 'text/csv;charset=utf-8',
      })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = fileName
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    } else
      await writeExcel(
        rows.map((line) =>
          line.map((value) => ({ value, type: typeof value === 'number' ? Number : String })),
        ),
        { fileName },
      )
    if ($('dialog [data-a="saveLines:csv"]')) shut()
  } catch {
    fail('Не удалось создать файл.')
  }
}
const expenseKinds = () => [
  ...new Set(['Другое', ...(db.expenseKinds || []), ...db.expenses.map((x) => x.cat)]),
]
function expenseForm() {
  if (!canCost()) return deny()
  sheet(
    'Добавить затраты',
    form(
      'expenses',
      '<div class="expenseRow">' +
        inp('date', 'Дата', day(), '', 'date', 'max="' + day() + '" required') +
        '<div class="flex">' +
        number('amount', 'Сумма, ₽') +
        icon('moneyCalc', 'Calculator', 'Калькулятор') +
        '</div></div>' +
        '<div class="flex"><div class="grow">' +
        sel('cat', 'Категория', expenseKinds(), group) +
        '</div>' +
        icon('newKind', 'Plus', 'Новая категория') +
        '</div>' +
        inp('name', 'Название', '', '', 'text', required) +
        sel(
          'wh',
          'Склад',
          options(db.places).filter(([w]) => !db.placeInfo?.[w]?.hidden),
          db.wh,
        ) +
        '<label>Прикрепить чек<input id="billPhoto" type="file" accept="image/*"></label><img hidden alt="Чек" id="billPreview" style="max-height:160px;max-width:100%;object-fit:contain">',
    ),
  )
}
function expenseCategory() {
  const form = $('dialog [data-form="expenses"]')
  if (!form) return
  if ($('#kindForm')) return $('#kindName').focus()
  form.insertAdjacentHTML(
    'beforebegin',
    '<div id="kindForm" class="stack"><label>Новая категория<input id="kindName" maxlength="60"></label>' +
      actionRow(btn('cancelKind', 'Отмена') + primary('saveKind', 'Добавить')) +
      '</div>',
  )
  form.hidden = true
  $('#kindName').focus()
}
function saveCategory() {
  const name = $('#kindName').value.trim()
  if (!name) return fail('Укажите название категории.')
  if (expenseKinds().some((t) => t.toLowerCase() === name.toLowerCase())) return fail('Категория уже есть.')
  ;(db.expenseKinds ??= []).push(name)
  save()
  $('dialog select[name=cat]').add(new Option(name, name, true, true))
  closeExpensePanel()
}
function closeExpensePanel() {
  $('#kindForm')?.remove()
  $('#cashPad')?.remove()
  $('dialog .error').textContent = ''
  $('dialog form').hidden = false
}
function cashPad() {
  const form = $('dialog form:has([name=q]),dialog [data-form="expenses"]')
  const quantity = !!form.elements.q,
    field = quantity ? form.elements.q : form.elements.amount,
    precision = quantity ? roundQty : round
  let current = field.value || '0',
    carry = null,
    op = '',
    replace = true
  const keys = [
    'C',
    '⌫',
    '%',
    '÷',
    '7',
    '8',
    '9',
    '×',
    '4',
    '5',
    '6',
    '−',
    '1',
    '2',
    '3',
    '+',
    '±',
    '0',
    ',',
    '=',
  ]
  form.hidden = true
  const panel = document.createElement('div')
  panel.id = 'cashPad'
  panel.innerHTML =
    '<output aria-live="polite"></output><div class="keypad">' +
    keys.map((k) => '<button type="button" data-key="' + k + '">' + k + '</button>').join('') +
    '</div>' +
    actionRow(btn('cancelKind', 'Отмена') + primary('useAmount', 'Применить'))
  form.before(panel)
  const show = () =>
    (panel.querySelector('output').textContent =
      (op ? num(carry) + ' ' + op + ' ' : '') + current.replace('.', ','))
  const result = () => {
    if (!op) return true
    if (op === '÷' && +current === 0) {
      fail('Делить на ноль нельзя.')
      replace = true
      return false
    }
    const n =
      op === '+'
        ? carry + +current
        : op === '−'
          ? carry - +current
          : op === '×'
            ? carry * +current
            : carry / +current
    if (!Number.isFinite(n) || Math.abs(n) > 99999999) {
      fail('Слишком большая сумма.')
      replace = true
      return false
    }
    current = String(precision(n))
    op = ''
    replace = true
    return true
  }
  const press = (k) => {
    $('dialog .error').textContent = ''
    if (k === 'C') {
      carry = null
      op = ''
      current = '0'
      replace = true
    } else if (k === '⌫') {
      current = current.slice(0, -1).replace(/^-$|^$/, '0')
      replace = false
    } else if (k === '±') current = String(-Number(current))
    else if (k === '%') {
      current = String(precision((Number(current) * (['+', '−'].includes(op) ? carry : 1)) / 100))
      replace = true
    } else if (k === '=') result()
    else if (['+', '−', '×', '÷'].includes(k)) {
      if (!replace && !result()) return
      op = k
      carry = +current
      replace = true
    } else if (k === ',') {
      if (replace) current = '0'
      if (!current.includes('.')) current += '.'
      replace = false
    } else if (/^\d$/.test(k)) {
      if (replace || current === '0') current = ''
      if (current.length < 12) current += k
      replace = false
    }
    show()
  }
  panel.addEventListener('click', (e) => {
    if (e.target.dataset.key) press(e.target.dataset.key)
  })
  panel.onkeydown = (e) => {
    const k = { '/': '÷', '*': '×', '-': '−', '.': ',', Backspace: '⌫' }[e.key] || e.key
    if (keys.includes(k)) {
      e.preventDefault()
      press(k)
    }
  }
  panel.querySelector('[data-a=useAmount]').onclick = () => {
    if (!result()) return
    if (quantity) {
      const v = precision(+current)
      if (
        !Number.isFinite(v) ||
        v < 0 ||
        v < Number(field.dataset.min || 0) ||
        (form.dataset.form === 'line' && !(v === 0 && doc?.k === 'count') && !validQty(product(part), v)) ||
        v > Number(field.max)
      )
        return fail('Проверьте количество и доступный остаток.')
      field.value = v
      closeExpensePanel()
      field.dispatchEvent(new Event('input', { bubbles: true }))
      field.focus()
      return
    }
    if (+current <= 0 || +current > 99999999) return fail('Проверьте сумму затрат.')
    form.elements.amount.value = round(+current)
    closeExpensePanel()
  }
  show()
  panel.querySelector('[data-key="C"]').focus()
}
document.addEventListener('change', (e) => {
  if (e.target.id !== 'billPhoto') return
  const img = $('#billPreview'),
    f = e.target.files[0]
  img.hidden = true
  img.removeAttribute('src')
  if (!f) return
  if (f.size > 700000 || !/^image\/(png|jpeg|webp)$/.test(f.type)) {
    e.target.value = ''
    return fail('Выберите PNG, JPEG или WebP до 700 КБ.')
  }
  const reader = new FileReader()
  reader.onload = () => {
    if (e.target.files[0] === f) {
      img.src = reader.result
      img.hidden = false
    }
  }
  reader.readAsDataURL(f)
})
function storeForm(w = -1) {
  if (!dir()) return deny()
  const info = db.placeInfo?.[w]
  sheet(
    w < 0 ? 'Добавить склад' : 'Изменить склад',
    form(
      'storeInfo',
      '<input type="hidden" name="w" value="' +
        w +
        '">' +
        inp('name', 'Название', db.places[w] || '', '', 'text', required) +
        inp('color', 'Цвет склада', safeColor(info?.color), '', 'color') +
        '<label class="line"><b>Скрыть из выбора</b><input type="checkbox" class="option" name="hidden" ' +
        (info?.hidden ? 'checked' : '') +
        '></label>',
    ),
  )
}
function updateStore(f) {
  if (!dir()) return deny()
  let w = Number(f.w)
  if (db.places.some((name, i) => i !== w && name.toLowerCase() === f.name.toLowerCase()))
    return fail('Такой склад уже есть.')
  if (
    f.hidden &&
    (w === db.wh || db.items.some((p) => stock(p, w)) || db.drafts?.some((d) => d.wh === w || d.to === w))
  )
    return fail('Сначала смените текущий склад и проверьте остатки и черновики.')
  if (w < 0) {
    w = db.places.push(f.name) - 1
    db.items.forEach((p) => p.stock.push(0))
  } else db.places[w] = f.name
  ;(db.placeInfo ??= {})[w] = { color: safeColor(f.color), hidden: Boolean(f.hidden) }
  record('Склад · ' + f.name)
  refresh()
}

const standardUnits = ['шт.', 'компл.', 'л', 'кг', 'м']
const unitNames = () => standardUnits.concat(db.units || [])
function unitPicker() {
  if (!canEdit()) return deny()
  sheet(
    'Единицы измерения',
    card(
      unitNames()
        .map(
          (u, i) =>
            '<div class="flex">' +
            row(
              'defaultUnit:' + i,
              esc(u),
              u === (pref.unit || 'шт.') ? 'По умолчанию' : '',
              'Ruler',
              u === (pref.unit || 'шт.') ? I('Check') : '',
            ) +
            (i < standardUnits.length ? '' : icon('unitEdit:' + i, 'Pencil', 'Изменить единицу')) +
            '</div>',
        )
        .join(''),
    ) +
      primary('unitEdit:-1', 'Добавить единицу', 'Plus') +
      goLink('fields', 'К полям товаров'),
  )
}
function saveUnit(f) {
  if (!canEdit()) return deny()
  if (f.unit !== f.old && unitNames().some((u) => u.toLowerCase() === f.unit.toLowerCase()))
    return fail('Единица уже существует.')
  if (f.old) {
    if (db.items.some((p) => p.unit === f.old))
      return fail('Единица используется в каталоге. Добавьте новую.')
    const at = db.units?.indexOf(f.old) ?? -1
    if (at < 0) return deny()
    db.units[at] = f.unit
    if (pref.unit === f.old) pref.unit = f.unit
  } else (db.units ??= []).push(f.unit)
  const select = $('main [name=unit]')
  if (select) {
    const current = select.value
    select.replaceChildren(
      ...unitNames().map((u) => new Option(u, u, false, u === (current === f.old ? f.unit : current))),
    )
  }
  save()
  return unitPicker()
}

function nextProductCode() {
  const alpha = pref.codeLength === '16'
  const letters = alpha ? '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ' : '0123456789'
  let value
  do {
    value = Array.from(
      crypto.getRandomValues(new Uint8Array(alpha ? 16 : 12)),
      (x) => letters[x % letters.length],
    ).join('')
  } while (db.items.some((p) => codeList(p).includes(value)))
  return value
}
