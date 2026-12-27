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
let composition, kitId
function openComposition(i) {
  if (!canEdit() || !canCost() || !active().includes(product(i))) return deny()
  kitId = i
  composition = structuredClone(product(i).kit || [])
  showComposition()
}
function canJoin(i, seen = new Set()) {
  if (i === kitId || seen.has(i)) return false
  seen.add(i)
  return (product(i)?.kit || []).every((x) => canJoin(x.p, new Set(seen)))
}
function showComposition() {
  const kit = product(kitId)
  sheet(
    'Состав комплекта',
    headline(esc(kit.name), itemQty(kit, 1)) +
      card(
        composition
          .map((l) =>
            row(
              'kitLine:' + l.p,
              esc(product(l.p).name),
              esc(product(l.p).sku),
              art(product(l.p)),
              itemQty(product(l.p), l.q),
            ),
          )
          .join('') || empty('Добавьте компоненты', '', '', 'Boxes'),
      ) +
      btn('kitPick', 'Добавить компонент', 'Plus', 'btn white') +
      actionRow(
        btn('kitSave', 'Сохранить') +
          (composition.length ? primary('kitBuild', 'Собрать', 'PackageCheck') : ''),
      ),
  )
}
function kitAction(a, n) {
  if (a === 'composition') return openComposition(n)
  if (!a.startsWith('kit')) return false
  if (!canEdit() || !canCost() || !composition || !active().includes(product(kitId))) return deny()
  switch (a) {
    case 'kitPick':
      return sheet(
        'Выберите компонент',
        card(
          active()
            .filter((p) => canJoin(p.id) && !composition.some((x) => x.p === p.id))
            .map((p) => partRow(p, 'kitLine'))
            .join('') || empty('Нет доступных компонентов'),
        ) + goLink('kitView', 'К составу'),
      )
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
            countButtons('q', 'На один комплект, ' + esc(p.unit), line?.q ?? 1, 0.001, 999999,true),
        ) +
          (line ? goLink('kitDrop:' + n, 'Убрать компонент') : '') +
          goLink('kitView', 'К составу'),
      )
    }
    case 'kitDrop':
      composition = composition.filter((l) => l.p !== n)
      return showComposition()
    case 'kitSave':
      product(kitId).kit = structuredClone(composition)
      record('Состав комплекта · ' + product(kitId).name)
      return refresh()
    case 'kitBuild':
      if (aggregate()) return chooseWarehouse('kit', () => kitAction('kitBuild'))
      return sheet(
        'Сборка комплекта',
        headline(esc(product(kitId).name), esc(warehouse())) +
          form('kitCount', countButtons('q', 'Количество комплектов', 1,1,999999,true), 'Проверить') +
          goLink('kitView', 'К составу'),
      )
    case 'kitConfirm': {
      if (!kitPreview || aggregate() || kitPreview.wh !== db.wh) return deny()
      doc = kitPreview
      post()
      if (doc === kitPreview) doc = null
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
  )
}
let kitPreview
