// В выгрузках StoDo тип определяется справочником. Для общего файла сохраняем колонку типа.
const contactHeaders = {
  name: 'Наименование',
  address: 'Адрес',
  email: 'Эл. почта',
  tel: 'Телефон',
  tax: 'ИНН',
  bank: 'Банковские реквизиты',
  note: 'Примечание',
  discount: 'Скидка(%)',
  kind: 'Тип',
}
const addressFields = () =>
  group === 'Все'
    ? [...partyKeys, 'discount']
    : Object.keys(contactHeaders).slice(0, group === 'Покупатель' ? 8 : 7)
const contactTitle = () =>
  group === 'Все' ? 'Контрагенты' : group === 'Покупатель' ? 'Покупатели' : 'Поставщики'
let addressBook
function openAddressBook(file) {
  addressBook = {
    role,
    route,
    group,
    file,
    keys: addressFields(),
    map: [...addressFields()],
    skip: 1,
    index: 0,
  }
  if (!file) return addressExport()
  if (quickExcel()) {
    addressBook.quick = true
    return addressExport()
  }
  return addressPicker()
}
function addressPicker() {
  sheet(
    'Импорт из Excel или CSV',
    '<input type="file" id="contactsFile" accept=".xlsx,.csv" aria-label="Выбрать файл Excel">' +
      goLink('addressTemplate', 'Скачать шаблон'),
    'addressFile',
  )
  $('#contactsFile').click()
}
const addressValid = (b) =>
  b &&
  b === addressBook &&
  b.role === role &&
  b.route === route &&
  inPartyList() &&
  group === b.group &&
  canFiles()
function addressExport() {
  const { keys, map, quick } = addressBook
  sheet(
    quick ? 'Столбцы файла' : 'Экспорт в Excel',
    card(
      keys
        .map((k) =>
          row(
            'addressKey:' + k,
            contactHeaders[k],
            '',
            '',
            chip(map.includes(k) ? excelLetters(map.indexOf(k)) : 'Пропустить'),
          ),
        )
        .join(''),
    ) +
      (quick
        ? primary('addressPick', 'Выбрать файл', 'FolderOpen') +
          goLink('addressNormal', 'Вернуть предпросмотр')
        : primary('addressOptions', 'Экспортировать · ' + directoryRows.length, 'FileSpreadsheet')),
    'addressOut',
  )
}
function addressKey(k) {
  const { keys, map } = addressBook
  if (!keys.includes(k)) return deny()
  addressBook.field = k
  sheet(
    contactHeaders[k],
    form(
      'addressLetter',
      inp(
        'letter',
        'Столбец Excel',
        map.includes(k) ? excelLetters(map.indexOf(k)) : '',
        'A – IV',
        'text',
        'required maxlength="2" autocomplete="off"',
      ),
      'Назначить',
    ) +
      card(
        (['name', 'kind'].includes(k) ? '' : row('addressBind:-1', 'Не использовать', '', 'X')) +
          Array.from({ length: Math.max(26, map.length) }, (_, j) =>
            row(
              'addressBind:' + j,
              excelLetters(j),
              '',
              map[j] === k ? 'Check' : '',
              contactHeaders[map[j]] || '',
            ),
          ).join(''),
      ),
    'addressKey',
  )
}
function addressBind(j) {
  const b = addressBook
  if (!addressValid(b) || modal !== 'addressKey') return deny()
  const { field: k, map } = b
  if (!Number.isInteger(j) || j < -1 || j > 255 || (j < 0 && ['name', 'kind'].includes(k)))
    return fail('Введите буквы от A до IV.')
  if (map[j] && map[j] !== k)
    return fail('Столбец ' + excelLetters(j) + ' уже занят · ' + contactHeaders[map[j]])
  if (map.includes(k)) map[map.indexOf(k)] = ''
  while (map.length <= j) map.push('')
  if (j >= 0) map[j] = k
  while (!map.at(-1) && map.length) map.pop()
  addressExport()
}
function addressOptions() {
  sheet(
    'Выберите действие',
    card(
      row('addressPreview', 'Открыть', '', 'Expand') +
        row('addressShare', 'Отправить', '', 'Share2') +
        row('addressSave', 'Сохранить', '', 'Download'),
    ),
    'addressOptions',
  )
}
function addressTable(template = false) {
  const map = template ? addressFields() : addressBook.map
  const head = map.map((k) => contactHeaders[k] || '')
  return template
    ? [head]
    : [
        head,
        ...directoryRows.map((p) =>
          map.map((k) =>
            k === 'discount' && p.kind === 'Покупатель' ? Number(p[k] || 0) : String(p[k] ?? ''),
          ),
        ),
      ]
}
async function addressLoad(el) {
  const b = addressBook,
    file = el.files[0]
  if (!file || !addressValid(b)) return
  const valid = () => addressValid(b) && el.isConnected && file === el.files[0]
  try {
    if (file.size > 5 * 1024 * 1024 || !/[.](xlsx|csv)$/i.test(file.name)) throw Error()
    $('dialog .error').textContent = ''
    const csv = /[.]csv$/i.test(file.name)
    const copy = csv ? file : await workbookCopy(file)
    const names = csv ? ['CSV'] : await readExcel.readSheetNames(copy)
    const raw = csv ? await file.text() : undefined
    if (!valid()) return
    b.csv = raw
    if (csv) b.separator = importedSeparator(raw)
    b.names = names
    if (!valid()) return
    if (!b.names.length) throw Error()
    b.file = copy
    await addressSheet(0)
  } catch {
    if (valid()) {
      el.value = ''
      fail('Выберите файл XLSX или CSV до 5 МБ.')
    }
  }
}
async function addressSheet(index) {
  const b = addressBook
  if (!addressValid(b) || !b.names[index]) return deny()
  const token = (b.token = Symbol())
  sheet('Предпросмотр файла', 'Чтение файла…', 'addressRead')
  const valid = () => addressValid(b) && b.token === token && modal === 'addressRead'
  try {
    const rows =
      b.csv !== undefined ? csvData(b.csv, b.separator) : await readExcel(b.file, { sheet: index + 1 })
    if (!valid()) return
    b.index = index
    if (rows.length > 1500 || rows.some((r) => r.length > 256)) throw Error()
    b.rows = rows
    const columns = Array.from({ length: Math.max(0, ...rows.map((r) => r.length)) }, (_, j) => j)
    const fields = { ...contactHeaders }
    const header = columns.map((j) =>
      String(rows[0]?.[j] ?? '')
        .toLowerCase()
        .trim(),
    )
    const detected = header.map((h) =>
      h === 'название' ? 'name' : Object.keys(fields).find((k) => fields[k].toLowerCase() === h) || '',
    )
    b.left = 0
    b.top = 0
    delete b.start
    b.skip = detected.includes('name') ? 1 : 0
    b.map = columns.map((j) =>
      b.skip ? (detected.indexOf(detected[j]) === j ? detected[j] : '') : b.keys[j] || '',
    )
    if (b.quick) {
      const agreed = b.selected
      const matches = detected.includes('name') && detected.every((k, j) => !k || agreed[j] === k)
      const recognized = detected.includes('name')
      if (matches || !recognized || b.manual) b.map = columns.map((j) => agreed[j] || '')
      if (matches && b.names.length === 1 && b.csv === undefined) {
        const { add, duplicate, repeated, bad, other } = addressPlan()
        if (!repeated && !bad && !other && rows.length > b.skip) return addressSummary(b, add, duplicate)
      }
    }
    addressPreview()
  } catch {
    if (valid())
      sheet(
        'Ошибка чтения',
        note('Проверьте файл. Максимум 1 500 строк и 256 столбцов.') +
          addressSheets(b) +
          (b.csv !== undefined ? csvOptions('addressDelimiter', b.separator) : ''),
        'addressError',
      )
  }
}
function addressSheets(b) {
  return b.names.length > 1
    ? filter(
        b.names.map((name, i) => [i, name]),
        'addressSheet',
        b.index,
      )
    : ''
}
function addressPlan() {
  const { map, skip, rows } = addressBook
  const add = [],
    added = new Set(),
    seen = new Set(db.parties.map((p) => p.kind + '|' + p.name.trim().toLowerCase()))
  let duplicate = 0,
    repeated = 0,
    bad = 0,
    other = 0
  for (const r of rows.slice(skip)) {
    const p = {}
    map.forEach((k, j) => {
      if (k) p[k] = String(r[j] ?? '').trim()
    })
    if (!map.includes('kind')) p.kind = group
    if (
      !skip &&
      r === rows[0] &&
      ['наименование', 'название'].includes(p.name?.toLowerCase()) &&
      map.filter(Boolean).length > 1
    ) {
      bad++
      continue
    }
    if (!p.name || p.name.length > 90 || !['Поставщик', 'Покупатель'].includes(p.kind)) {
      bad++
      continue
    }
    if (group !== 'Все' && p.kind !== group) {
      other++
      continue
    }
    const key = p.kind + '|' + p.name.toLowerCase()
    if (seen.has(key)) {
      duplicate++
      continue
    }
    if (added.has(key)) {
      repeated++
      continue
    }
    const rate = p.kind === 'Покупатель' ? (p.discount || '0').replace(',', '.') : '0'
    if (!/^\d+(?:\.\d+)?$/.test(rate) || Number(rate) > 100) {
      bad++
      continue
    }
    added.add(key)
    add.push({ ...p, discount: Number(rate) })
  }
  return { add, duplicate, repeated, bad, other }
}
function addressPreview() {
  const b = addressBook,
    { rows, map, skip } = b
  const { add, bad, other, duplicate, repeated } = addressPlan()
  const msg = [
    duplicate && 'Уже есть · ' + duplicate,
    repeated && 'Повторов в файле · ' + repeated,
    bad && 'Ошибок · ' + bad,
    other && 'Другой тип · ' + other,
  ]
    .filter(Boolean)
    .join(' / ')
  const { start, end } = previewRange(b)
  const html =
    '<div class="xlGrid" tabindex="0" aria-label="Столбцы файла"><table><thead><tr><th>№</th>' +
    map
      .map(
        (k, j) =>
          '<th>' +
          excelLetters(j) +
          btn(
            'addressColumn:' + j,
            (contactHeaders[k] || 'Выберите поле') + I('ChevronDown', 16),
            '',
            k ? 'xlMapped' : '',
          ) +
          '</th>',
      )
      .join('') +
    '</tr></thead><tbody>' +
    rows
      .slice(start, end)
      .map((r, index) => {
        const i = start + index
        return (
          '<tr class="' +
          (i < skip ? 'skip' : i === skip ? 'first' : '') +
          '"><th>' +
          (i + 1) +
          '</th>' +
          map.map((_, j) => '<td>' + esc(String(r[j] ?? '').slice(0, 120)) + '</td>').join('') +
          '</tr>'
        )
      })
      .join('') +
    '</tbody></table></div>'
  const issue = wrongDelimiter(b)
    ? 'Проверьте разделитель CSV.'
    : !rows.length
      ? 'Лист пуст'
      : !map.includes('name')
        ? 'Укажите столбец с наименованием.'
        : group === 'Все' && !map.includes('kind')
          ? 'Укажите столбец с типом контрагента.'
          : ''
  sheet(
    'Предпросмотр файла',
    '<small class="addressFileName">' +
      contactTitle() +
      ' · ' +
      esc(b.file.name) +
      '</small>' +
      addressSheets(b) +
      (b.csv !== undefined ? csvOptions('addressDelimiter', b.separator) : '') +
      (rows.length ? html + previewPages(b, 'address') : '') +
      '<div class="xlSkip"><div class="grow"><b>Пропустить строк</b><small>Строк для импорта · ' +
      Math.max(rows.length - skip, 0) +
      '</small></div>' +
      icon('addressMinus', 'Minus', 'Пропускать меньше') +
      '<strong>' +
      skip +
      '</strong>' +
      icon('addressPlus', 'Plus', 'Пропускать больше') +
      '</div>' +
      excelPreference() +
      (issue ? note(issue, 'warn') : msg ? '<small role="status">' + esc(msg) + '</small>' : '') +
      primary('addressApply', 'Добавить · ' + add.length, 'UserRoundPlus'),
    'addressPreview',
  )
  $('dialog [data-a=addressApply]').disabled = !!issue || !add.length
  $('dialog [data-a=addressMinus]').disabled = skip <= 0
  $('dialog [data-a=addressPlus]').disabled = skip >= rows.length
  const grid = $('dialog .xlGrid')
  if (grid) {
    grid.scrollLeft = b.left || 0
    grid.scrollTop = b.top || 0
  }
}
function addressColumn(j) {
  const b = addressBook
  if (j < 0 || j >= b.map.length) return deny()
  b.left = $('dialog .xlGrid').scrollLeft
  b.top = $('dialog .xlGrid').scrollTop
  b.column = j
  const choices = b.keys.includes('kind') ? b.keys : [...b.keys, 'kind']
  sheet(
    'Столбец ' + excelLetters(j),
    card(
      row('addressChoose:off', 'Не используется', '', 'X') +
        choices
          .map((k) => {
            const current = b.map.indexOf(k)
            return row(
              'addressChoose:' + k,
              contactHeaders[k],
              '',
              current === j ? 'Check' : '',
              current >= 0 && current !== j ? excelLetters(current) : '',
            )
          })
          .join(''),
    ),
    'addressColumn',
  )
}
function addressBack() {
  if (!addressValid(addressBook)) return false
  if (modal === 'addressColumn') {
    addressPreview()
    return true
  }
  if (modal === 'addressOptions' || modal === 'addressKey') {
    addressExport()
    return true
  }
  if (modal === 'addressTable') {
    addressOptions()
    return true
  }
  return false
}
function addressAction(a, s, n) {
  if (!a.startsWith('address')) return false
  const b = addressBook
  if (!addressValid(b) || !$('dialog').open) return deny()
  if (modal === 'addressOut') {
    if (a === 'addressPick' && b.quick) {
      b.selected = b.map.slice()
      b.manual = b.selected.join('|') !== b.keys.join('|')
      return addressPicker()
    }
    if (a === 'addressNormal' && b.quick) {
      pref['quickExcel' + role] = false
      save()
      b.quick = false
      return addressPicker()
    }
    if (a === 'addressKey') return addressKey(s)
    if (a === 'addressOptions') return addressOptions()
  }
  if (a === 'addressBind') return addressBind(n)
  if (
    (modal === 'addressOptions' || modal === 'addressTable' || modal === 'addressFile') &&
    ['addressPreview', 'addressSave', 'addressTemplate', 'addressShare'].includes(a)
  ) {
    const template = a === 'addressTemplate'
    const title = template ? 'Шаблон · ' + contactTitle() : contactTitle()
    return exportContactTable(
      addressTable(template),
      a === 'addressPreview' ? 'preview' : a === 'addressShare' ? 'share' : 'save',
      title,
      title + '.xlsx',
      template ? 'addressTemplate' : 'addressSave',
      template,
    )
  }
  if (a === 'addressSheet' && ['addressPreview', 'addressError'].includes(modal)) return addressSheet(n)
  if (modal === 'addressColumn' && a === 'addressChoose') {
    const k = s === 'off' ? '' : s
    if (k && !b.keys.includes(k) && k !== 'kind') return deny()
    if (k && b.map.includes(k) && b.map.indexOf(k) !== b.column)
      return fail('Поле уже используется в столбце ' + excelLetters(b.map.indexOf(k)) + '.')
    b.map[b.column] = k
    return addressPreview()
  }
  if (
    a === 'addressDelimiter' &&
    b.csv !== undefined &&
    separators[n] &&
    ['addressPreview', 'addressError'].includes(modal)
  ) {
    b.separator = separators[n][0]
    return addressSheet(0)
  }
  if (modal === 'addressSummary' && a === 'addressReview') return addressPreview()
  if (modal !== 'addressPreview' && !(modal === 'addressSummary' && a === 'addressApply')) return deny()
  if (a === 'addressMore' || a === 'addressEarlier') {
    b.left = $('dialog .xlGrid').scrollLeft
    b.top = 0
    flipPreview(b, a === 'addressMore')
    addressPreview()
    $('dialog .xlGrid')?.focus({ preventScroll: true })
    return
  }
  if (a === 'addressColumn') return addressColumn(n)
  if (a === 'addressPlus' || a === 'addressMinus') {
    b.left = $('dialog .xlGrid').scrollLeft
    b.top = 0
    delete b.start
    b.skip = Math.max(0, Math.min(b.rows.length, b.skip + (a === 'addressPlus' ? 1 : -1)))
    addressPreview()
    $('dialog [data-a=' + a + ']:not(:disabled)')?.focus({ preventScroll: true })
    return
  }
  if (a === 'addressApply') {
    const { add } = addressPlan()
    if (
      wrongDelimiter(b) ||
      !add.length ||
      !b.map.includes('name') ||
      (group === 'Все' && !b.map.includes('kind'))
    )
      return deny()
    if (
      commitDirectory((log) => {
        db.parties.push(...add)
        query = ''
        if (route === 'people') pref['people' + role + 'archive'] = false
        log('Импорт · ' + contactTitle() + ' · ' + add.length)
      }, 'Не удалось сохранить записи. Справочник не изменён.')
    )
      toast('Добавлено · ' + add.length)
    return
  }
  return deny()
}
document.addEventListener('change', (e) => {
  if (e.target.id === 'contactsFile') addressLoad(e.target)
})

// Только изолированное интерактивное сравнение с Android.
function contactScene(key) {
  if (
    ![
      'contactSwipe',
      'contactHidden',
      'contactDelete',
      'contactGuard',
      'contactExport',
      'contactLetter',
      'contactSave',
      'contactImport',
      'contactAssign',
      'contactDuplicate',
    ].includes(key)
  )
    return false
  const vendor = ['contactHidden', 'contactLetter'].includes(key)
  const i = db.parties.length
  if (vendor) db.parties.push({ name: 'Vendor232', kind: 'Поставщик', hidden: key === 'contactHidden' })
  else if (!['contactAssign', 'contactImport'].includes(key)) {
    db.parties.push(
      { name: 'HB224', kind: 'Покупатель', discount: 0 },
      { name: 'HB232', kind: 'Покупатель', discount: 10 },
    )
  }
  if (key === 'contactGuard')
    db.docs.unshift({
      ...db.docs[0],
      k: 'sale',
      id: 221,
      party: i,
      total: 300,
      paid: 300,
      lines: [{ p: 0, q: 1, buy: 0, price: 300 }],
    })
  doAction(vendor ? 'suppliers' : 'buyers')
  if (key === 'contactHidden') return true
  if (key === 'contactSwipe') reveal($('[data-person="' + i + '"]'))
  else if (key === 'contactDelete' || key === 'contactGuard') removeContact(i, false)
  else {
    openAddressBook(false)
    if (key === 'contactLetter') addressKey('name')
    if (key === 'contactSave') addressOptions()
    if (['contactAssign', 'contactImport', 'contactDuplicate'].includes(key)) {
      const b = addressBook
      b.file = { name: 'Покупатели.xlsx' }
      b.names = ['Покупатели']
      b.rows = [
        b.keys.map((k) => contactHeaders[k]),
        ['HB224', '', '', '', '', '', '', 0],
        ['HB232', '', '', '', '', '', '', 10],
      ]
      addressPreview()
      if (key === 'contactAssign') addressColumn(0)
    }
  }
  return true
}
