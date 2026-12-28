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
    case 'removeBill':
      billFiles.splice(n, 1)
      return refreshBill()
    case 'dropBill':
      return shut()
    case 'resumeBill':
      return resumeBill()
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
        ]) +
          billList(x.attachments || []) +
          (x.photo ? '<img style="max-width:100%" alt="Чек" src="' + esc(x.photo) + '">' : ''),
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
    case 'scanSettings':
      return readerSettings()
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
  const rows = mapExportFields([
    [
      'Документ',
      'Дата',
      'Товар',
      'Артикул',
      'Единица',
      'Количество',
      ...(d.k === 'kit' ? ['Движение', 'Статус'] : d.k==='count'?['По учёту','Разница']:[]),
      ...(show ? ['Цена до скидки', 'Скидка, %'] : []),
      ...exportColumns('docs'),
      ...exportColumns('goods'),
    ],
    ...d.lines.map((l) => {
      const p = product(l.p)
      return [
        (d.previewDraft?'Черновик · ':'')+docLabel(d),
        d.date,
        p.name,
        p.sku,
        p.unit,
        d.k === 'kit' ? lineDelta(d, l) : l.q,
        ...(d.k === 'kit' ? [l.output ? 'Выпуск' : 'Списание', d.cancel ? 'Отменён' : 'Проведён'] : d.k==='count'?[l.before,roundQty(l.q-l.before)]:[]),
        ...(show ? [l.price, d.discount || 0] : []),
        ...exportColumns('docs', documentLineFields(d, l)),
        ...exportColumns('goods', p),
      ]
    }),
  ],'docs','goods')
  try {
    const fileName = (d.previewDraft?'Черновик-':'Документ-') + docNumber(d).slice(1).replaceAll('/','-') + '.' + ext
    if (ext === 'csv') {
      const quote = (v) =>
        typeof v === 'number'
          ? '"' + v + '"'
          : '"' +
            String(v)
              .replace(/^([\s]*[=+@-])/, "'$1")
              .replaceAll('"', '""') +
            '"'
      const blob = new Blob(['\uFEFF', rows.map((line) => line.map(quote).join(';')).join('\r\n')], {
        type: 'text/csv;charset=utf-8',
      })
      if (window.WarehousePreview) {
        window.WarehousePreview.exportFile(fileName, '\uFEFF' + (await blob.text()), 'text/csv', false)
        shut()
        return
      }
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = fileName
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    } else
      await saveSpreadsheet(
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

let billFiles = [],
  billLoading = false
function billList(files, edit = false) {
  return (
    files
      .map(
        (f, i) =>
          '<div class="billFile">' +
          (f.src.startsWith('data:image/') ? '<img alt="" src="' + esc(f.src) + '">' : I('FileText')) +
          '<a download="' +
          esc(f.name) +
          '" href="' +
          esc(f.src) +
          '">' +
          esc(f.name) +
          '</a>' +
          (edit ? icon('removeBill:' + i, 'X', 'Убрать ' + f.name) : '') +
          '</div>',
      )
      .join('') || (edit ? '<p>Нет прикреплённых файлов</p>' : '')
  )
}
function refreshBill() {
  $('#billFiles').innerHTML = billList(billFiles, true)
}
function dismissLayer() {
  if (addressBack()) return
  const channels=$('dialog .contactChannels:popover-open')
  if(channels)return channels.hidePopover()
  if ($('dialog').bindingHost) return resumeBoundForm()
  if (discardBoundForm()) return
  if(leaveAppearance())return
  if (modal?.startsWith('returnColumn:')) return columnEditor(modal.split(':')[1])
  if ($('dialog .optionPalette')) {
    $('dialog .colorPick[aria-expanded=true]')?.click()
    return
  }
  if (modal === 'columnList') return doAction('customNames')
  if (modal?.startsWith('columnEdit:')) return columnsMenu(modal.split(':')[1])
  if (modal === 'generalChild') return generalStock()
  if (modal === 'photoAdjust' && $('#picMirror:not([hidden])')) return toggleMirror(false)
  if (modal === 'photoAdjust') draftImage = null
  if (modal === 'whileScanning') {
    shut()
    refresh()
    return useReader()
  }
  if (modal === 'readerChoice') return readerSettings(scannerOffset)
  if (modal === 'kitConfirm' && kitPreview?.assembly) return kitAction('kitOptions')
  if (modal === 'kitConfirm' || modal === 'kitDeficit') return kitAction('kitBuild')
  if (modal === 'kitNew') return kitAction('kitPick')
  if (['kitCount', 'kitEdit', 'kitPick'].includes(modal)) return showComposition()
  if (modal === 'kitView') {
    if (JSON.stringify(product(kitId).kit || []) !== JSON.stringify(composition)) {
      return sheet(
        'Сохранить состав?',
        kitHeading(product(kitId)) +
          primary('kitSave', 'Сохранить состав', 'Check') +
          goLink('kitDiscard', 'Выйти без сохранения'),
        'kitLeave',
      )
    }
    if (route === 'docs') return chooseKit()
  }
  if (modal === 'kitLeave') return showComposition()
  if ($('#cashPad') || $('#kindForm')) return closeExpensePanel()
  const f = $('dialog [data-form="expenses"]')
  if (!f) return shut()
  if ($('#closeBill')) return resumeBill()
  f.hidden = true
  f.insertAdjacentHTML(
    'beforebegin',
    '<div id="closeBill" class="stack"><h3>Закрыть без сохранения?</h3>' +
      actionRow(btn('resumeBill', 'Отмена') + primary('dropBill', 'Закрыть')) +
      '</div>',
  )
  $('dialog .error').textContent = ''
  $('dialog [data-a="resumeBill"]').focus()
}
function resumeBill() {
  $('#closeBill').remove()
  $('dialog form').hidden = false
}
document.addEventListener(
  'cancel',
  (e) => {
    if (e.target.tagName !== 'DIALOG') return
    e.preventDefault()
    dismissLayer()
  },
  true,
)
function expenseForm() {
  if (!canCost()) return deny()
  billFiles = []
  billLoading = false
  const chooser = (ic, label, attrs) =>
    '<label class="billPick" title="' +
    label +
    '">' +
    I(ic, 23) +
    '<input type="file" aria-label="' +
    label +
    '" ' +
    attrs +
    '></label>'
  sheet(
    'Добавление затрат',
    '<form class="form" data-form="expenses">' +
      '<div class="expenseRow">' +
      inp('date', 'Дата', day(), '', 'date', 'max="' + day() + '" required') +
      '<div class="flex">' +
      number('amount', currencyLabel('Сумма')) +
      icon('moneyCalc', 'Calculator', 'Калькулятор') +
      '</div></div>' +
      '<div class="flex"><div class="grow">' +
      sel('cat', 'Категория', expenseKinds(), group) +
      '</div>' +
      icon('newKind', 'Plus', 'Новая категория') +
      '</div>' +
      inp('name', 'Наименование', '', '', 'text', required) +
      sel(
        'wh',
        'Склад',
        options(db.places).filter(([w]) => !db.placeInfo?.[w]?.hidden),
        db.wh,
      ) +
      '<div class="billLabel">Прикреплённые файлы</div><div class="billButtons">' +
      chooser('Images', 'Выбрать фото', 'id="billPhoto" multiple accept="image/jpeg,image/png,image/webp"') +
      chooser('Camera', 'Снять чек', 'capture="environment" accept="image/*"') +
      chooser(
        'Paperclip',
        'Прикрепить файл',
        'multiple accept="application/pdf,image/jpeg,image/png,image/webp"',
      ) +
      '</div><div id="billFiles" aria-live="polite"></div></form>',
  )
  const top = $('dialog .top')
  top.innerHTML =
    icon('shut', 'ArrowLeft', 'Назад') +
    '<h2 class="grow">Добавление затрат</h2><button class="icbtn" form="billEdit" aria-label="Сохранить" type="submit">' +
    I('Check') +
    '</button>'
  $('dialog form').id = 'billEdit'
  refreshBill()
  $('dialog [name=amount]').focus()
}
document.addEventListener('change', async (e) => {
  const input = e.target,
    form = input.closest('#billEdit')
  if (!form || !input.closest('.billPick')) return
  const files = [...input.files]
  input.value = ''
  if (!files.length || billLoading) return
  if (files.reduce((a, f) => a + f.size, 0) + billFiles.reduce((a, f) => a + f.bytes, 0) > 1500000)
    return fail('Для макета выберите файлы общим размером до 1,5 МБ.')
  if (files.some((f) => !['image/png', 'image/jpeg', 'image/webp', 'application/pdf'].includes(f.type)))
    return fail('Можно приложить PDF, PNG, JPEG или WebP.')
  billLoading = true
  try {
    const values = await Promise.all(
      files.map(
        (f) =>
          new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve({ name: f.name, src: reader.result, bytes: f.size })
            reader.onerror = reject
            reader.readAsDataURL(f)
          }),
      ),
    )
    if (form.isConnected) {
      billFiles.push(...values)
      $('dialog .error').textContent = ''
      refreshBill()
    }
  } catch {
    if (form.isConnected) fail('Не удалось прочитать файл. Выберите его ещё раз.')
  } finally {
    if (form.isConnected) billLoading = false
  }
})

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
  const calc = $('#cashPad')
  calc?.remove()
  $('dialog .error').textContent = ''
  $('dialog form').hidden = false
  if(calc) $('dialog [data-a="moneyCalc"]')?.focus({preventScroll:true})
}
function cashPad() {
  const form = $('dialog form:has([name=q]),dialog [data-form="expenses"],dialog [data-form="payment"]')
  if(!form || $('#cashPad'))return
  const payment = form.dataset.form === 'payment',
    quantity = !!form.elements.q,
    field = payment ? form.elements.v : quantity ? form.elements.q : form.elements.amount,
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
    if(e.ctrlKey||e.altKey||e.metaKey)return
    if(e.key==='Enter'&&e.target.matches('output')){
      e.preventDefault()
      press('=')
      return
    }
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
        (form.dataset.form === 'line' && !(v === 0 && doc?.k === 'count') && !enteredQty(product(part), v)) ||
        v > Number(field.max)
      )
        return fail('Проверьте количество и доступный остаток.')
      field.value = v
      closeExpensePanel()
      field.dispatchEvent(new Event('input', { bubbles: true }))
      field.focus()
      return
    }
    if (payment) {
      const v=+current
      if (!Number.isFinite(v) || v<=0 || v!==round(v))return fail('Введите сумму в рублях и копейках.')
      if (v>Number(field.max))return fail('Можно внести до '+money(Number(field.max)))
      field.value=String(v)
      closeExpensePanel()
      field.dispatchEvent(new Event('input',{bubbles:true}))
      field.focus()
      return
    }
    if (+current <= 0 || +current > 99999999) return fail('Проверьте сумму затрат.')
    form.elements.amount.value = round(+current)
    closeExpensePanel()
  }
  show()
  const output = panel.querySelector('output')
  output.tabIndex = -1
  output.setAttribute('aria-label','Результат вычисления')
  output.focus()
}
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
        bindingField(false,db.storeTariffs?.[w] || 0) +
        '<label class="line"><b>Скрыть из выбора</b><input type="checkbox" class="option" name="hidden" ' +
        (info?.hidden ? 'checked' : '') +
        '></label>',
    ),
  )
}
function updateStore(f,formEl) {
  if (!dir()) return deny()
  let w = Number(f.w)
  if (db.places.some((name, i) => i !== w && name.toLowerCase() === f.name.toLowerCase()))
    return fail('Такой склад уже есть.')
  if (
    f.hidden &&
    (w === db.wh || db.items.some((p) => stock(p, w)) || db.drafts?.some((d) => d.wh === w || d.to === w))
  )
    return fail('Сначала смените текущий склад и проверьте остатки и черновики.')
  return commitBinding(formEl, index => {
    if (w < 0) {
      w = db.places.push(f.name) - 1
      db.items.forEach((p) => p.stock.push(0))
    } else db.places[w] = f.name
    ;(db.placeInfo ??= {})[w] = { color: safeColor(f.color), hidden: Boolean(f.hidden) }
    if(index!==undefined) (db.storeTariffs??={})[w]=index
    if (route === 'stock' && !f.name.toLowerCase().includes(query.trim().toLowerCase())) query = ''
    return 'Склад · '+ f.name
  })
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

function nextProductCode(length = pref.codeLength) {
  const alpha = length === '16'
  const letters = alpha ? '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ' : '0123456789'
  let value
  do {
    value = Array.from(
      crypto.getRandomValues(new Uint8Array(alpha ? 16 : 12)),
      (x) => letters[x % letters.length],
    ).join('')
  } while (knownCode(value))
  return value
}
