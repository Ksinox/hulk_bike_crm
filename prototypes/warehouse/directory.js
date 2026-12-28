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
const inPartyList = () => route === 'people' || route === 'partyPick'
function directory() {
  const picking = route === 'partyPick'
  const title = group === 'Поставщик' ? 'Поставщики' : group === 'Покупатель' ? 'Покупатели' : 'Контрагенты'
  const hidden = !picking && setting('archive', false)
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
      const amount = setting('pending', false) && canSeePartyMoney(p) ? partyStatement(i).balance : 0
      return (
        '<div class="contactLine">' +
        row((picking ? 'chooseParty:' : 'changeContact:') + i, esc(p.name), info + rateBadge(p.tariff), 'Contact', picking && i === doc.party ? I('Check') : amount ? money(amount) : '') +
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
    queryField(picking ? (group === 'Поставщик' ? 'Поиск поставщика' : 'Поиск покупателя') : 'Название, ИНН или телефон'),
    picking ? 'back' : hidden ? 'showHidden' : '',
  )
}
function partyMenu() {
  sheet(
    'Контрагенты',
    card(
      row('partyColumns', 'Настройки списка', '', 'SlidersHorizontal') +
        row('importContact','Импорт из контактов','','UserRoundPlus') +
        (canFiles()
          ? row('importPeople', 'Импорт из Excel', '', 'Upload') +
            row('exportPeople', 'Экспорт в Excel', '', 'FileSpreadsheet')
          : '') +
        (route === 'partyPick' ? '' : row('showHidden', setting('archive', false) ? 'Вернуться к списку' : 'Скрытые записи', '', 'EyeOff') +
        row('guide', 'Справка', '', 'CircleHelp')),
    ),
  )
}
function partyActions(i) {
  const p = db.parties[i]
  sheet(
    esc(p.name),
    card(
      row('partyHistory:' + i, 'Документы контрагента', '', 'History') +
        row('quickContact:mailto:'+i,'Отправить письмо','','Mail') +
        row('quickContact:sms:'+i,'Отправить SMS','','MessageSquare') +
        row('quickContact:tel:'+i,'Позвонить','','Phone') +
        row('quickContact:wa:'+i,'WhatsApp','','MessageCircle') +
        (route === 'partyPick' ? '' : row('who:' + i, 'Информация', '', 'Contact') +
        row('hideContact:' + i, p.hidden ? 'Показать' : 'Скрыть', '', p.hidden ? 'Eye' : 'EyeOff')),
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
      if (route === 'partyPick' && p.kind !== group) continue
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
      if(!db.parties[n])return deny()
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
      if (route !== 'partyPick') query = ''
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
      if (route !== 'partyPick') group = 'Все'
      return render()
  }
  return false
}

// Вложенный состав — отдельная операция, без выручки и денежных проводок.
const lineDelta = (d, l) =>
  d.k === 'count' ? roundQty(l.q - l.before) : d.k === 'kit' ? (l.output ? l.q : -l.q) : types[d.k][2] * l.q
const NEW_KIT = -3
let composition, kitId, kitValues, kitParent, preparedKits
function openComposition(i) {
  if (!canEdit() || !canCost() || !active().includes(product(i))) return deny()
  kitPreview = null
  kitParent = null
  preparedKits = []
  kitValues = { k: 'kit' }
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
      return active().includes(p) && validQty(p, l.q) ? Math.floor(roundQty(Math.max(0,stock(p)) / l.q)) : 0
    }),
  )
}
function kitHeading(kit, wh, count) {
  return (
    '<div class="kitHeading">' +
    art(kit) +
    '<div class="grow"><b>' +
    esc(kit.name) +
    '</b><small>' +
    esc(wh == null ? warehouse() : db.places[wh]) +
    (count ? ' · ' + itemQty(kit, count) : '') +
    '</small></div></div>'
  )
}
function kitRequirements(q, capacity, plan) {
  const requirements = composition.map(l => l.p)
  for(const id of plan?.shortage.keys() || []) if(!requirements.includes(id)) requirements.push(id)
  const summary = plan
    ? plan.shortage.size
      ? 'Не хватает деталей'
      : 'Деталей достаточно'
    : 'Можно собрать'
  return (
    '<div class="kitCapacity">' + summary + ' <strong>' +
    (plan ? 'на ' + num(q) : num(capacity)) +
    ' компл.</strong></div>' +
    requirements
      .map((id,i) => {
        const p = product(id)
        const direct = roundQty((composition[i]?.q || 0) * q)
        const need = plan?.demand.get(id) ?? direct
        const missing = plan?.shortage.get(id) ?? roundQty(need - Math.max(0, stock(p)))
        return row(
          '',
          esc(p.name),
          '<span>' + (need > direct ? 'Всего нужно ' : 'Нужно ') + itemQty(p, need) + '</span> · <span>есть ' + itemQty(p) + '</span>',
          art(p),
          missing <= 0 ? I('Check', 20)
            : plan?.jobs.has(id)
              ? '<b class="kitProduce">Собрать<br>' + itemQty(p, missing) + '</b>'
              : '<b class="kitShort">Не хватает<br>' + itemQty(p, missing) + '</b>',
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
  const capacity = kitCapacity()
  const submit = $('[data-form=kitCount] [type=submit]')
  submit.disabled = !valid || q > capacity
  let nested
  if (valid && q > capacity && !kitParent) {
    try {
      const plan = kitPlan(q)
      if (plan.jobs.size) nested = plan
    } catch (e) {
      $('#kitNeeds').replaceChildren()
      return fail(e.message)
    }
  }
  $('#kitNeeds').innerHTML = valid ? kitRequirements(q, capacity, nested) : note('Укажите целое число от 1 до 999 999.', 'bad')
  submit.hidden = !!nested
  if (valid && q > capacity)
    $('#kitNeeds').insertAdjacentHTML('beforeend', nested && !nested.shortage.size
      ? primary('kitDeficit', 'Выбрать способ сборки', 'Boxes')
      : goLink('kitDeficit', 'Чего не хватает', 'List'))
  $('dialog .error').textContent = ''
}
document.addEventListener('input', (e) => {
  if (e.target.matches('[data-form=kitCount] [name=q]')) kitAvailability()
  if (
    e.target.closest('[data-form=kitCount]') &&
    columnList('docs').some((x) => x.id === e.target.name && x.enabled && columnAllowed(x, 'kit'))
  )
    kitValues[e.target.name] = e.target.value.trim()
  if (e.target.id === 'kitFilter') {
    $('dialog .error').textContent = ''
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
// Вложенный набор списывается как единица. Для плана закупки раскрываем лишь недостающие наборы.
function kitPlan(q) {
  const balances = new Map(),
    demand = new Map(),
    shortage = new Map(),
    jobs = new Map(),
    roots = []
  let partialBatch = false
  function need(id, count, path, branch) {
    const p = product(id)
    if (!p || path.has(id)) throw Error('Проверьте состав комплекта.')
    demand.set(id, roundQty((demand.get(id) || 0) + count))
    const available = balances.get(id) ?? (active().includes(p) ? Math.max(0,stock(p)) : 0)
    const node = { p, count, used: Math.min(count, available), children: [] }
    branch.push(node)
    const left = roundQty(count - available)
    balances.set(id, Math.max(0, roundQty(available - count)))
    if (left <= 0) return
    if (!p.kit?.length || !active().includes(p)) {
      shortage.set(id, roundQty((shortage.get(id) || 0) + left))
      return
    }
    const n = Math.ceil(left)
    if (left !== n) partialBatch = true
    balances.set(id, roundQty(n - left))
    for (const l of p.kit) need(l.p, roundQty(n * l.q), new Set([...path, id]), node.children)
    jobs.set(id, (jobs.get(id) || 0) + n)
  }
  for (const l of composition) need(l.p, roundQty(q * l.q), new Set([kitId]), roots)
  return { shortage, jobs, roots, demand, partialBatch }
}
function kitBranch(nodes, depth = 0, snapshot = false) {
  return (
    '<div class="' +
    (depth < 3 ? 'kitBranch' : '') +
    '">' +
    nodes
      .map(({ p, count, used, children }) => {
        const rest = roundQty(count - used)
        const note = !rest
          ? 'Со склада'
          : (used ? 'Со склада ' + itemQty(p, used) + ' · ' : '') +
            (children.length ? (snapshot ? 'Внутри сборки' : 'Собрать') : 'Не хватает') +
            (used ? ' ' + itemQty(p, rest) : '')
        const info =
          '<span class="grow"><b>' +
          esc(p.name) +
          '</b><small>' +
          note +
          '</small></span><strong>' +
          itemQty(p, count) +
          '</strong>'
        if (!children.length)
          return '<div class="kitNode">' + (depth ? I('Package', 18) : art(p)) + info + '</div>'
        return (
          '<button type="button" class="kitNode" data-branch aria-expanded="true">' +
          I('ChevronDown', 20) +
          info +
          '</button>' +
          kitBranch(children, depth + 1, snapshot)
        )
      })
      .join('') +
    '</div>'
  )
}
function kitDeficit(q = Number($('[data-form=kitCount] [name=q]')?.value)) {
  if (!Number.isInteger(q) || q <= kitCapacity() || q > 999999) return
  kitCount = q
  let plan
  try {
    plan = kitPlan(q)
  } catch (e) {
    return fail(e.message)
  }
  const list = (map) =>
    [...map]
      .map(([i, v]) => {
        const p = product(i)
        return row('', esc(p.name), esc(p.sku), art(p), itemQty(p, v))
      })
      .join('')
  sheet(
    plan.shortage.size ? 'Что нужно для сборки' : 'Вложенные комплекты',
    kitHeading(product(kitId), undefined, q) +
      (plan.shortage.size ? block('Не хватает на ' + num(q) + ' компл.', list(plan.shortage)) : '') +
      (plan.jobs.size ? block(plan.shortage.size ? 'Нужна сборка' : 'Соберём из деталей', list(plan.jobs)) : '') +
      (plan.jobs.size
        ? '<button type="button" class="kitReveal" aria-expanded="false" aria-controls="kitTree" data-a="kitTree">Состав на ' +
          num(q) +
          ' компл.' +
          I('ChevronDown', 19) +
          '</button><div hidden id="kitTree">' +
          kitBranch(plan.roots) +
          '</div>'
        : '') +
      (!plan.shortage.size && plan.jobs.size && !kitParent
        ? plan.partialBatch
          ? note('Нужна часть готового компонента. Соберите его отдельно, чтобы остаток сохранился на складе.') +
            primary('kitNext', 'Подготовить · ' + esc(product(plan.jobs.keys().next().value).name), 'Boxes')
          : primary('kitTogether', 'Собрать одним документом', 'Boxes') +
            btn('kitNext', 'Отдельно · ' + esc(product(plan.jobs.keys().next().value).name), 'Plus', 'btn white full')
        : '') +
      goLink('kitBuild', 'К количеству', 'ArrowLeft'),
    'kitDeficit',
  )
}
document.addEventListener('click', e => {
  if (e.target.closest('.kitSnapshot summary')) $('#toast').textContent = ''
  const branch = e.target.closest('[data-branch]')
  if (!branch || !branch.closest('#kitTree,.kitSnapshot')) return
  if (branch.closest('.kitSnapshot')) $('#toast').textContent = ''
  const child = branch.nextElementSibling
  child.hidden = !child.hidden
  branch.setAttribute('aria-expanded', String(!child.hidden))
})
// Промежуточный выпуск — самостоятельный документ. Возвращаемся к исходному количеству и полям.
function prepareKitPart() {
  if (modal !== 'kitDeficit' || kitParent || aggregate() || !permit('kit')) return deny()
  let plan
  try {
    plan = kitPlan(kitCount)
  } catch {
    return fail('Проверьте состав комплекта.')
  }
  if (plan.shortage.size || !plan.jobs.size) return fail('Остатки изменились. Проверьте комплект заново.')
  const [next, count] = plan.jobs.entries().next().value
  if (!canJoin(next) || !active().includes(product(next))) return deny()
  const parent = { kitId, kitCount, composition, kitValues, preparedKits, wh: db.wh }
  openComposition(next)
  kitParent = parent
  kitCount = count
  kitAction('kitBuild')
}
function returnToKit(issued = false) {
  if (!kitParent || db.wh !== kitParent.wh) return deny()
  ;({ kitId, kitCount, composition, kitValues, preparedKits } = kitParent)
  kitPreview = null
  kitParent = null
  if (issued && kitCapacity() < kitCount) return kitDeficit(kitCount)
  kitAction('kitBuild')
}
function kitAutoPick(e) {
  if (e.target.id !== 'kitFilter' || e.key !== 'Enter') return
  e.preventDefault()
  const t = e.target.value.trim()
  if (!t) return
  const rows = $$('dialog .kitPicker .line').filter((l) => !l.hidden)
  const exact = rows.filter((l) => {
    const p = product(+l.dataset.a.split(':')[1])
    return [...codeList(p), p.sku].some((v) => v && String(v).toLowerCase() === t.toLowerCase())
  })
  const match = exact.length === 1 ? exact[0] : rows.length === 1 ? rows[0] : null
  if (match) match.click()
  else fail(rows.length ? 'Выберите нужную позицию.' : 'По этому коду нет доступных товаров.')
}
document.addEventListener('keydown', kitAutoPick)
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
              (product(l.p).note ? esc(product(l.p).note) + ' · ' : '') +
                'На складе ' +
                itemQty(product(l.p)),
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
// Складываем только номера фактически проведённых операций этой сессии.
// У товара со склада нет гарантированного источника, подбирать его по имени или дате нельзя.
function linkedKitDocuments(d) {
  if (!d || d.k !== 'kit' || !permit('kit')) return []
  return db.docs.filter(
    (x) =>
      x.k === 'kit' &&
      x.wh === d.wh &&
      ((x.id < d.id && d.prepared?.includes(x.id)) || (x.id > d.id && x.prepared?.includes(d.id))),
  )
}
function kitLinks(d) {
  const linked = linkedKitDocuments(d).filter(x=>x.id>d.id ||
    !d.lines.some(l=>!l.output && x.lines.some(y=>y.output && y.p===l.p)))
  if (!linked.length) return ''
  return block(
    'Связанные сборки',
    linked
      .map((x) => {
        const line = x.lines.find((l) => l.output)
        const p = line && product(line.p)
        if (!p) return ''
        return row(
          'kitLinked:' + x.id,
          esc(p.name),
          (x.id < d.id ? 'Подготовка' : 'Итоговая сборка') + ' ' + docNumber(x) + '<br>' + date(x.date),
          art(p),
          x.cancel ? 'Отменена' : itemQty(p, line.q),
        )
      })
      .join(''),
  )
}
function kitAction(a, n) {
  if (a === 'kitLinked') {
    if (route !== 'doc' || !permit('kit')) return deny()
    if (!linkedKitDocuments(findDoc(id)).some((d) => d.id === n) && !kitDescendant(findDoc(id), n)) return deny()
    if (trail.at(-1)?.route === 'doc' && trail.at(-1).id === n) return back()
    const openedKitRows = Array.from(document.querySelectorAll('.kitPart button[aria-expanded=true]'), x => x.dataset.a.slice('expandKit:'.length))
    trail.push({ route, id, y: $('.body')?.scrollTop || 0, q: query, g: group, openedKitRows })
    return go('doc', n, true)
  }
  if (a === 'composition') return openComposition(n)
  if (!a.startsWith('kit')) return false
  if (a === 'kitCosts') {
    const d = findDoc(id)
    return route === 'doc' && d?.k === 'kit' ? kitCostCard(d) : deny()
  }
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
    case 'kitOptions':
      if (modal !== 'kitConfirm' || !kitPreview?.assembly) return deny()
      return kitDeficit(kitCount)
    case 'kitTogether':
      if (modal !== 'kitDeficit' || kitParent || !permit('kit')) return deny()
      return kitForm('kitTogether', {...kitValues, q:kitCount})
    case 'kitNext':
      return prepareKitPart()
    case 'kitParent':
      return returnToKit()
    case 'kitTree': {
      const tree = $('#kitTree')
      if (!tree || modal !== 'kitDeficit') return
      tree.hidden = !tree.hidden
      $('.kitReveal').setAttribute('aria-expanded', String(!tree.hidden))
      return
    }
    case 'kitDeficit':
      return kitDeficit()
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
      if (!canJoin(n) || !p || !active().includes(p))
        return line
          ? sheet(
              'Компонент недоступен',
              note(esc(p?.name || 'Товар удалён')) + btn('kitDrop:' + n, 'Убрать из состава', 'Trash2'),
              'kitEdit',
            )
          : fail('Компонент недоступен.')
      return sheet(
        esc(p.name),
        form(
          'kitQuantity',
          '<input type="hidden" name="p" value="' +
            n +
            '">' +
            countButtons('q', 'На один комплект, ' + esc(p.unit), line?.q ?? 1, 1e-10, 999999, true),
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
      if (
        composition.some(
          (l) => !canJoin(l.p) || !active().includes(product(l.p)) || !validQty(product(l.p), l.q),
        )
      )
        return fail('Состав устарел. Уберите недоступные компоненты.')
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
        kitParent ? 'Подготовка компонента' : 'Сборка комплекта',
        (kitParent ? headline('Для комплекта · ' + esc(product(kitParent.kitId).name)) : '') +
          kitHeading(product(kitId)) +
          form(
            'kitCount',
            countButtons('q', 'Количество комплектов', kitCount, 1, 999999, true) +
              '<div id="kitNeeds"></div>' +
              columnInputs('docs', kitValues),
            'Проверить',
          ) +
          (kitParent
            ? goLink('kitParent', 'Вернуться к комплекту', 'ArrowLeft')
            : goLink('kitView', 'Изменить состав')),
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
      if (
        kitPreview.lines.slice(1).some((l) => !canJoin(l.p) || costOf(product(l.p), db.wh, l.q) !== l.basis)
      )
        return fail('Состав или стоимость изменились. Проверьте сборку ещё раз.')
      if (kitPreview.assembly ? !checkCombinedKit(kitPreview) : kitCapacity() < kitPreview.lines[0].q) return fail('Остаток изменился. Проверьте состав ещё раз.')
      doc = kitPreview
      post()
      if (doc === kitPreview) doc = null
      else {
        kitPreview = null
        if (kitParent) {
          const issued = findDoc(id)
          if (issued?.k === 'kit' && issued.lines[0].p === kitId) kitParent.preparedKits.push(issued.id)
          return returnToKit(true)
        }
      }
      return
    }
  }
  return false
}
function kitForm(k, f) {
  if (!canEdit() || !canCost() || !composition) return deny()
  const q = Number(f.q)
  if (k === 'kitCount' && q > kitCapacity() && !kitParent && Number.isInteger(q) && q <= 999999)
    return kitDeficit(q)
  if (k === 'kitQuantity') {
    const p = product(+f.p)
    if (!active().includes(p) || !canJoin(+f.p) || !enteredQty(p, q))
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
  let combined
  if (k === 'kitTogether') {
    try {
      combined = combinedKitPlan(q)
    } catch (e) {
      return fail(e.message)
    }
  }
  const lines = [{ p: kitId, q, output: true }, ...(combined?.inputs ?? composition.map((l) => ({ p: l.p, q: roundQty(q * l.q) })))]
  for (const l of lines) {
    const p = product(l.p)
    if (!active().includes(p) || !validQty(p, l.q) || (!l.output && (!canJoin(l.p) || l.q > stock(p))))
      return fail('Проверьте остаток · ' + p.name + ' · доступно ' + itemQty(p))
    l.price = 0
    l.basis = l.output ? 0 : costOf(p, db.wh, l.q)
    l.buy = l.basis / (100 * l.q)
  }
  // В журнал попадают только непосредственно использованные сборки.
  // Остальные уровни доступны по цепочке их собственных документов.
  const inputs = new Set(lines.slice(1).map(l => l.p))
  const prepared = (kitParent?.preparedKits || preparedKits).filter(number => {
    const source = findDoc(number)
    return source?.k === 'kit' && posted(source) && source.wh === db.wh &&
      source.lines.some(l => l.output && inputs.has(l.p))
  })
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
    ...(combined ? {assembly:combined.assembly} : {}),
    ...(prepared.length ? { prepared } : {}),
  }
  for (const x of columnList('docs')) {
    if (!x.enabled || !columnAllowed(x, 'kit')) continue
    const v = f[x.id] || ''
    if (v && x.kind === 'Число' && !Number.isFinite(Number(v))) return fail('Проверьте значение поля.')
    kitValues[x.id] = plan[x.id] = v
  }
  kitPreview = plan
  return sheet(
    combined ? 'Сборка одним документом' : 'Проверить сборку',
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
      kitAssemblyDetails(plan) +
      (columnPairs('docs', plan).length ? bill(columnPairs('docs', plan)) : '') +
      costSummary(plan) +
      (kitParent
        ? note(
            'Будет создан отдельный документ на компонент. После сборки вернёмся к комплекту «' +
              esc(product(kitParent.kitId).name) +
              '».',
          )
        : '') +
      primary('kitConfirm', 'Собрать · ' + q, 'Check') +
      (combined ? goLink('kitOptions', 'К выбору способа') : goLink('kitBuild', 'Изменить количество')),
    'kitConfirm',
  )
}
let kitPreview
