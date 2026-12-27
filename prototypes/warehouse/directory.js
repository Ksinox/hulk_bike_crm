// Справочник контрагентов. Запись с историей можно скрыть, индексы документов остаются неизменными.
const partyFields = [
  ['address', 'Адрес'],
  ['email', 'Эл. почта'],
  ['tel', 'Телефон'],
  ['note', 'Примечание'],
  ['pending', 'Задолженность'],
]
const partyColumns = [
  'Название',
  'Тип',
  'Телефон',
  'Адрес',
  'Эл. почта',
  'ИНН',
  'Банковские реквизиты',
  'Примечание',
]
const partyKeys = ['name', 'kind', 'tel', 'address', 'email', 'tax', 'bank', 'note']
let directoryRows = [],
  pendingContacts = []
function directory() {
  const title = group === 'Поставщик' ? 'Поставщики' : group === 'Покупатель' ? 'Покупатели' : 'Контрагенты'
  const hidden = setting('archive', false)
  directoryRows = db.parties
    .filter(
      (p) =>
        (group === 'Все' || group === p.kind) &&
        !!p.hidden === hidden &&
        partyKeys
          .map((k) => p[k])
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'ru') * (setting('reverse', false) ? -1 : 1))
  const rows = directoryRows
    .map((p) => {
      const i = db.parties.indexOf(p)
      const info = partyFields
        .slice(0, 4)
        .filter(([k]) => setting(k, k === 'tel') && p[k])
        .map(([k]) => esc(p[k]))
        .join('<br>')
      const amount = setting('pending', false)
        ? sum(
            myDocs().filter((d) => d.party === i && cashVisible(d.k)),
            debt,
          )
        : 0
      return (
        '<div class="contactLine">' +
        row('who:' + i, esc(p.name), info, 'Contact', amount ? money(amount) : '') +
        icon('partyActions:' + i, 'EllipsisVertical', 'Действия · ' + p.name) +
        '</div>'
      )
    })
    .join('')
  terminal(
    hidden ? 'Скрытые' : title,
    searchTool() +
      icon('reverseParty', setting('reverse', false) ? 'ArrowUp' : 'ArrowDownAZ', 'Порядок по имени') +
      icon('partyMenu', 'EllipsisVertical', 'Другие действия'),
    rows ||
      empty(
        hidden
          ? 'Нет скрытых записей'
          : query
            ? 'Нет совпадений'
            : group === 'Покупатель'
              ? 'Добавьте покупателей'
              : 'Добавьте контрагентов',
        '',
        '',
        'Users',
      ),
    hidden ? '' : fab('create:people', 'Plus', 'Добавить'),
    '',
    queryField('Название, ИНН или телефон'),
    hidden ? 'showHidden' : '',
  )
}
function partyMenu() {
  sheet(
    'Контрагенты',
    card(
      row('partyColumns', 'Настройки списка', '', 'SlidersHorizontal') +
        (canFiles()
          ? row('importPeople', 'Импорт из Excel', '', 'Upload') +
            row('exportPeople', 'Экспорт в Excel', '', 'FileSpreadsheet')
          : '') +
        row('showHidden', setting('archive', false) ? 'Вернуться к списку' : 'Скрытые записи', '', 'EyeOff') +
        row('guide', 'Справка', '', 'CircleHelp'),
    ),
  )
}
function partyActions(i) {
  const p = db.parties[i]
  sheet(
    esc(p.name),
    card(
      row('who:' + i, 'Информация', '', 'Contact') +
        row('changeContact:' + i, 'Изменить', '', 'Pencil') +
        row('hideContact:' + i, p.hidden ? 'Показать' : 'Скрыть', '', p.hidden ? 'Eye' : 'EyeOff'),
    ),
  )
}
async function loadPeople(el) {
  const file = el.files[0]
  if (!file || !canFiles()) return
  const target = $('#confirmContacts')
  target.disabled = true
  pendingContacts = []
  try {
    if (file.size > 5 * 1024 * 1024) throw Error()
    const [h, ...rows] = await readExcel(file)
    if (!el.isConnected || file !== el.files[0]) return
    if (!h || h[0] !== 'Название' || h[1] !== 'Тип')
      return fail('Скачайте шаблон и оставьте первую строку без изменений.')
    const seen = new Set(db.parties.map((p) => p.kind + '|' + p.name.toLowerCase()))
    for (const row of rows) {
      const p = Object.fromEntries(partyKeys.map((k, i) => [k, String(row[i] ?? '').trim()]))
      const key = p.kind + '|' + p.name.toLowerCase()
      if (!p.name || !['Поставщик', 'Покупатель'].includes(p.kind) || seen.has(key) || p.name.length > 90)
        continue
      seen.add(key)
      pendingContacts.push({ ...p, discount: 0 })
    }
    $('dialog .error').textContent = ''
    $('#partyPreview').textContent =
      'К добавлению ' + pendingContacts.length + ' · пропущено ' + (rows.length - pendingContacts.length)
    target.disabled = !pendingContacts.length
  } catch {
    if (el.isConnected) fail('Проверьте файл Excel. Размер до 5 МБ.')
  }
}
document.addEventListener('change', (e) => {
  if (e.target.id === 'contactsFile') loadPeople(e.target)
})
function directoryAction(a, n) {
  if (!admin()) return false
  switch (a) {
    case 'partyMenu':
      return partyMenu()
    case 'partyActions':
      return partyActions(n)
    case 'changeContact':
      go('who', n)
      return partyForm(db.parties[n])
    case 'hideContact': {
      const p = db.parties[n]
      if (!p.hidden && !db.parties.some((x) => x !== p && !x.hidden && x.kind === p.kind))
        return fail('Сначала добавьте ещё одного контрагента этого типа.')
      p.hidden = !p.hidden
      record((p.hidden ? 'Скрыт' : 'Восстановлен') + ' · ' + p.name)
      return refresh()
    }
    case 'reverseParty':
    case 'showHidden': {
      const k = a === 'showHidden' ? 'archive' : 'reverse'
      pref[route + role + k] = !setting(k, false)
      query = ''
      save()
      return render()
    }
    case 'partyColumns':
      return sheet(
        'Настройки списка',
        form(
          'listPrefs',
          partyFields
            .map(
              ([k, t]) =>
                '<label class="line"><span class="grow">' +
                t +
                '</span><input type="checkbox" class="option" name="' +
                k +
                '" ' +
                (setting(k, k === 'tel') ? 'checked' : '') +
                '></label>',
            )
            .join(''),
          'Применить',
        ),
      )
    case 'exportPeople':
      if (!canFiles()) return deny()
      shut()
      return download('контрагенты', [
        partyColumns,
        ...directoryRows.map((p) => partyKeys.map((k) => p[k] || '')),
      ])
    case 'templatePeople':
      if (!canFiles()) return deny()
      return download('шаблон-контрагентов', [partyColumns])
    case 'importPeople':
      if (!canFiles()) return deny()
      pendingContacts = []
      return sheet(
        'Импорт из Excel',
        goLink('templatePeople', 'Скачать шаблон') +
          '<label>Файл Excel<input type="file" id="contactsFile" accept=".xlsx"></label><p id="partyPreview"></p><button id="confirmContacts" class="btn primary" data-a="applyPeople" disabled>Добавить</button>',
      )
    case 'applyPeople':
      if (!canFiles() || !pendingContacts.length) return deny()
      db.parties.push(...pendingContacts)
      record('Добавлено контрагентов · ' + pendingContacts.length)
      pendingContacts = []
      query = ''
      group = 'Все'
      return render()
  }
  return false
}

// Вложенный состав — отдельная операция, без выручки и денежных проводок.
const lineDelta = (d, l) =>
  d.k === 'count' ? roundQty(l.q - l.before) : d.k === 'kit' ? (l.output ? l.q : -l.q) : types[d.k][2] * l.q
const NEW_KIT = -3
let composition, kitId
function openComposition(i) {
  if (!canEdit() || !canCost() || !active().includes(product(i))) return deny()
  kitPreview = null
  kitCount = 1
  kitId = i
  composition = structuredClone(product(i).kit || [])
  showComposition()
}
function canJoin(i, seen = new Set()) {
  if (i === kitId || seen.has(i)) return false
  seen.add(i)
  return (product(i)?.kit || []).every((x) => canJoin(x.p, new Set(seen)))
}
let kitCount = 1
function kitCapacity() {
  if (!composition.length || aggregate()) return 0
  return Math.min(
    ...composition.map((l) => {
      const p = product(l.p)
      return active().includes(p) && validQty(p, l.q) ? Math.floor((stock(p) + 1e-8) / l.q) : 0
    }),
  )
}
function kitHeading(kit) {
  return (
    '<div class="kitHeading">' +
    art(kit) +
    '<div class="grow"><b>' +
    esc(kit.name) +
    '</b><small>' +
    esc(warehouse()) +
    '</small></div></div>'
  )
}
function kitRequirements(q) {
  const capacity = kitCapacity()
  return (
    '<div class="kitCapacity">Можно собрать <strong>' +
    num(capacity) +
    ' компл.</strong></div>' +
    composition
      .map((l) => {
        const p = product(l.p),
          need = roundQty(l.q * q),
          missing = roundQty(need - stock(p))
        return row(
          '',
          esc(p.name),
          '<span>Нужно ' + itemQty(p, need) + '</span> · <span>есть ' + itemQty(p) + '</span>',
          art(p),
          missing > 0 ? '<b class="kitShort">Не хватает<br>' + itemQty(p, missing) + '</b>' : I('Check', 20),
        )
      })
      .join('')
  )
}
function kitAvailability() {
  const input = $('[data-form=kitCount] [name=q]')
  if (!input) return
  const q = Number(input.value)
  const valid = Number.isInteger(q) && q > 0 && q <= 999999
  $('#kitNeeds').innerHTML = valid ? kitRequirements(q) : note('Укажите целое число от 1 до 999 999.', 'bad')
  $('[data-form=kitCount] [type=submit]').disabled = !valid || q > kitCapacity()
  $('dialog .error').textContent = ''
}
document.addEventListener('input', (e) => {
  if (e.target.matches('[data-form=kitCount] [name=q]')) kitAvailability()
  if (e.target.id === 'kitFilter') {
    const search = e.target.value.trim().toLowerCase()
    let found = 0
    for (const line of $$('dialog .kitPicker .line')) {
      const p = product(+line.dataset.a.split(':')[1])
      const match = [p.name, p.code, p.alt, p.sku].join(' ').toLowerCase().includes(search)
      line.hidden = !match
      if (match) found++
    }
    $('#kitEmpty').hidden = found > 0
  }
})
function kitSearch(items, action, summary) {
  return (
    '<input id="kitFilter" type="search" aria-label="Поиск товара" placeholder="Название, артикул или штрихкод">' +
    '<div class="kitPicker">' +
    items.map((p) => row(action + ':' + p.id, esc(p.name), summary(p), art(p), itemQty(p))).join('') +
    '<p id="kitEmpty" ' +
    (items.length ? 'hidden' : '') +
    '>Подходящих товаров нет</p></div>'
  )
}
function showComposition() {
  const kit = product(kitId)
  sheet(
    'Состав комплекта',
    kitHeading(kit) +
      (composition.length ? headline('На один комплект') : '') +
      card(
        composition
          .map((l) =>
            row(
              'kitLine:' + l.p,
              esc(product(l.p).name),
              'На складе ' + itemQty(product(l.p)),
              art(product(l.p)),
              itemQty(product(l.p), l.q),
            ),
          )
          .join('') || empty('Добавьте компоненты', '', '', 'Boxes'),
      ) +
      btn('kitPick', 'Добавить компонент', 'Plus', 'btn white') +
      '<div class="kitFooter">' +
      btn('kitSave', 'Сохранить состав', 'Check', 'btn white') +
      (composition.length ? primary('kitBuild', 'Собрать', 'PackageCheck') : '') +
      '</div>',
    'kitView',
  )
}
function kitAction(a, n) {
  if (a === 'composition') return openComposition(n)
  if (!a.startsWith('kit')) return false
  if (a === 'kitCreate') {
    if (!permit('kit') || aggregate()) return deny()
    codeFor = ''
    return go('edit', NEW_KIT)
  }
  if (a === 'kitRepeat') {
    const source = findDoc(id)
    if (!permit('kit') || source?.k !== 'kit' || source.cancel || source.wh !== db.wh || aggregate())
      return deny()
    const target = product(source.lines[0].p)
    if (!active().includes(target)) return fail('Товар больше не доступен на складе.')
    openComposition(target.id)
    composition = structuredClone(source.recipe)
    kitCount = source.lines[0].q
    return showComposition()
  }
  if (!canEdit() || !canCost() || !composition || !active().includes(product(kitId))) return deny()
  switch (a) {
    case 'kitPick':
      return sheet(
        'Выберите компонент',
        kitSearch(
          active().filter((p) => canJoin(p.id) && !composition.some((x) => x.p === p.id)),
          'kitLine',
          (p) => esc(p.sku),
        ),
        'kitPick',
      )
    case 'kitDiscard':
      return route === 'docs' ? chooseKit() : shut()
    case 'kitView':
      return showComposition()
    case 'kitLine': {
      const p = product(n),
        line = composition.find((l) => l.p === n)
      if (!canJoin(n) || !p || !active().includes(p)) return fail('Компонент недоступен.')
      return sheet(
        esc(p.name),
        form(
          'kitQuantity',
          '<input type="hidden" name="p" value="' +
            n +
            '">' +
            countButtons('q', 'На один комплект, ' + esc(p.unit), line?.q ?? 1, 0.001, 999999, true),
        ) +
          (line ? goLink('kitDrop:' + n, 'Убрать компонент') : '') +
          goLink('kitView', 'К составу'),
        line ? 'kitEdit' : 'kitNew',
      )
    }
    case 'kitDrop':
      composition = composition.filter((l) => l.p !== n)
      return showComposition()
    case 'kitSave':
      product(kitId).kit = structuredClone(composition)
      record('Состав комплекта · ' + product(kitId).name)
      if (route === 'edit') {
        shut()
        const badge = $('main [data-a="composition:' + kitId + '"] .end')
        if (badge) badge.textContent = String(composition.length)
        return toast('Состав сохранён')
      }
      return refresh()
    case 'kitBuild':
      if (aggregate()) return chooseWarehouse('kit', () => kitAction('kitBuild'))
      sheet(
        'Сборка комплекта',
        kitHeading(product(kitId)) +
          form(
            'kitCount',
            countButtons('q', 'Количество комплектов', kitCount, 1, 999999, true) +
              '<div id="kitNeeds"></div>',
            'Проверить',
          ) +
          goLink('kitView', 'Изменить состав'),
        'kitCount',
      )
      return kitAvailability()
    case 'kitConfirm': {
      if (
        !kitPreview ||
        modal !== 'kitConfirm' ||
        aggregate() ||
        kitPreview.wh !== db.wh ||
        kitPreview.lines[0].p !== kitId
      )
        return deny()
      if (kitCapacity() < kitPreview.lines[0].q) return fail('Остаток изменился. Проверьте состав ещё раз.')
      doc = kitPreview
      post()
      if (doc === kitPreview) doc = null
      else kitPreview = null
      return
    }
  }
  return false
}
function kitForm(k, f) {
  if (!canEdit() || !canCost() || !composition) return deny()
  const q = Number(f.q)
  if (k === 'kitQuantity') {
    const p = product(+f.p)
    if (!active().includes(p) || !canJoin(+f.p) || !validQty(p, q))
      return fail('Проверьте количество и единицу измерения.')
    const old = composition.find((l) => l.p === p.id)
    if (old) old.q = q
    else composition.push({ p: p.id, q })
    return showComposition()
  }
  const kit = product(kitId)
  if (
    aggregate() ||
    !active().includes(kit) ||
    !Number.isInteger(q) ||
    !validQty(kit, q) ||
    !composition.length
  )
    return fail('Укажите целое количество комплектов.')
  kitCount = q
  const lines = [{ p: kitId, q, output: true }, ...composition.map((l) => ({ p: l.p, q: roundQty(q * l.q) }))]
  for (const l of lines) {
    const p = product(l.p)
    if (!active().includes(p) || !validQty(p, l.q) || (!l.output && (!canJoin(l.p) || l.q > stock(p))))
      return fail('Проверьте остаток · ' + p.name + ' · доступно ' + itemQty(p))
    l.price = 0
    l.buy = p.buy
  }
  const plan = {
    k: 'kit',
    wh: db.wh,
    lines,
    discount: 0,
    total: 0,
    paid: 0,
    date: day(),
    who: role,
    recipe: structuredClone(composition),
  }
  kitPreview = plan
  return sheet(
    'Проверить сборку',
    headline(esc(warehouse()), date(plan.date)) +
      card(
        lines
          .map((l) => {
            const p = product(l.p)
            return row(
              '',
              esc(p.name),
              l.output ? 'Получим' : 'Спишем',
              art(p),
              num(stock(p)) + ' → ' + itemQty(p, stock(p) + lineDelta(plan, l)),
            )
          })
          .join(''),
      ) +
      primary('kitConfirm', 'Собрать · ' + q, 'Check') +
      goLink('kitBuild', 'Изменить количество'),
    'kitConfirm',
  )
}
let kitPreview
