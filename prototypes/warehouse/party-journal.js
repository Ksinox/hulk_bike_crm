// Документы контрагента. Номер записи — индекс справочника, у новой карточки его ещё нет.
const canSeePartyMoney = (p) => cashVisible(p?.kind === 'Поставщик' ? 'inc' : 'sale')
const isPartyReturn = (d) => ['back', 'vendor'].includes(d.k)
const partyMovement = (d) => (['sale', 'vendor', 'quote'].includes(d.k) ? -1 : 1)

function partyStatement(index, hideOrders = false) {
  const party = db.parties[index]
  const docs =
    !admin() || !party
      ? []
      : myDocs()
          .filter(
            (d) =>
              priced(d.k) &&
              d.party === index &&
              partnerType(d.k) === party.kind &&
              !(hideOrders && order(d.k)),
          )
          .sort(
            (a, b) =>
              b.date.localeCompare(a.date) || (b.time || '').localeCompare(a.time || '') || b.id - a.id,
          )
  const actual = docs.filter(posted)
  const amount = (field) => sum(actual, (d) => (isPartyReturn(d) ? -1 : 1) * (d[field] || 0))
  const moved = amount('total'),
    paid = amount('paid')
  return { docs, moved, paid, balance: round(moved - paid) }
}
function partyJournal(index) {
  if (!admin() || (index !== -1 && !db.parties[index])) return deny()
  const editor = $('dialog[open] #partyEdit')
  const host = editor && {
    nodes: [...$('dialog').childNodes],
    scroll: $('dialog').scrollTop,
    label: $('dialog').getAttribute('aria-label'),
    role,
  }
  const kind = editor?.elements.kind?.value
  go('partyDocs', index)
  if (kind && index === -1) {
    journalCriteria.kind = kind
    refresh()
  }
  if (host) trail.at(-1).partyHost = host
  if (trail.at(-1)?.route === 'partyPick') trail.at(-1).partyDraft = doc
}
function resumeParty(host) {
  if (!host || !admin() || host.role !== role) return
  const dialog = $('dialog')
  dialog.replaceChildren(...host.nodes)
  dialog.setAttribute('aria-label', host.label)
  dialog.showModal()
  dialog.scrollTop = host.scroll
  dialog.querySelector('[data-a="partyHistory"]')?.focus({ preventScroll: true })
}
function statementStatus(d) {
  return d.cancel
    ? 'Отменён'
    : order(d.k)
      ? d.fulfilled
        ? 'Выполнен'
        : 'В работе'
      : !debt(d)
        ? 'Оплачен'
        : d.paid
          ? 'Частично оплачен'
          : 'Не оплачен'
}
function partyDocuments() {
  if (!admin() || (id !== -1 && !db.parties[id])) return restricted()
  const party = db.parties[id]
  const moneyOK = canSeePartyMoney(party || { kind: journalCriteria.kind })
  const { docs, moved, paid, balance } = partyStatement(id, setting('hideOrders', false))
  const line = (label, amount) => '<div><span>' + label + '</span><b>' + money(amount) + '</b></div>'
  const balanceLabel =
    balance === 0 ? 'Долг' : balance > 0 === (party?.kind === 'Поставщик') ? 'Мы должны' : 'Нам должны'
  const totals = moneyOK
    ? '<div class="partyBalance">' +
      line(party?.kind === 'Поставщик' ? 'Получено' : 'Отгружено', moved) +
      line('Оплачено', paid) +
      line(balanceLabel, Math.abs(balance)) +
      '</div>'
    : ''
  const rows = docs
    .map((d) => {
      const meta = [
        date(d.date),
        aggregate() && db.places[d.wh],
        d.cancel || order(d.k) || (moneyOK && debt(d)) ? statementStatus(d) : '',
      ]
        .filter(Boolean)
        .map(esc)
        .join(' · ')
      return row(
        'doc:' + d.id,
        esc(docLabel(d)),
        meta,
        stockDocIcon(d.k),
        '<b>' +
          (partyMovement(d) > 0 ? '+' : '') +
          num(partyMovement(d) * volume(d)) +
          '</b>' +
          (moneyOK ? '<small>' + money(d.total) + '</small>' : ''),
        d.k === 'inc' ? 'good' : '',
      )
    })
    .join('')
  terminal(
    'Документы контрагента',
    (canFiles() && moneyOK ? icon('partyExcel', 'FileSpreadsheet', 'Выгрузить Excel') : '') +
      icon('partyDocMenu', 'EllipsisVertical', 'Другие действия'),
    (party ? '<div class="partyDocName">' + esc(party.name) + '</div>' : '') +
      (rows || empty('Нет документов', '', '', 'FileText')),
    '',
    totals,
    '',
    'back',
  )
}
const partyFileName = 'Документы контрагента.xlsx'
function partyTable() {
  const rows = partyStatement(id, setting('hideOrders', false)).docs.map((d) => [
    d.k === 'sale' ? 'Расход' : d.k === 'back' ? 'Возврат от покупателя' : types[d.k][0],
    statementStatus(d),
    db.parties[id].name,
    docNumber(d).slice(1),
    d.date,
    d.note || '',
    db.places[d.wh],
    partyMovement(d) * volume(d),
    order(d.k) ? 'Заказы' : 'Документы',
    d.total,
    d.paid || 0,
  ])
  return [
    [
      'Тип',
      'Состояние',
      'Контрагент',
      '№',
      'Дата',
      'Примечание',
      'Склад',
      'Кол-во',
      'Статус',
      'Сумма',
      'Оплачен',
    ],
    ...rows,
  ]
}
async function partyExport(mode) {
  return exportContactTable(partyTable(), mode, 'Документы контрагента', partyFileName, 'partySave')
}
async function exportContactTable(table, mode, title, filename, action, keepOpen = false) {
  const journal = action === 'partySave'
  const bookOwner = addressBook
  if (mode === 'preview') {
    const [head, ...rows] = table
    const cells = (vs, tag) =>
      '<tr>' + vs.map((v) => '<' + tag + '>' + esc(String(v)) + '</' + tag + '>').join('') + '</tr>'
    return sheet(
      title,
      '<div class="partyTable" tabindex="0"><table><thead>' +
        cells(head, 'th') +
        '</thead><tbody>' +
        rows.map((v) => cells(v, 'td')).join('') +
        '</tbody></table></div>' +
        primary(action, 'Сохранить Excel', 'Download'),
      journal ? '' : 'addressTable',
    )
  }
  const trigger = $('dialog[open] [data-a=' + action + ']')
  if (!trigger || trigger.disabled) return
  const owner = role
  const share = mode === 'share'
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  const values = table.map((row, i) =>
    row.map((value, j) =>
      journal && i && j === 4
        ? { type: Date, value: new Date(value + 'T00:00:00Z'), format: 'dd.mm.yyyy' }
        : { value, type: typeof value === 'number' ? Number : String },
    ),
  )
  $$('dialog button[data-a^=' + (journal ? 'party' : 'address') + ']').forEach((x) => (x.disabled = true))
  try {
    const output = await writeExcel(values, {})
    const data = new Uint8Array(await output.arrayBuffer())
    if (
      !trigger.isConnected ||
      role !== owner ||
      !canFiles() ||
      (journal ? route !== 'partyDocs' : !addressValid(bookOwner))
    )
      return
    if (share && window.WarehousePreview?.batchFiles)
      window.WarehousePreview.batchFiles(
        JSON.stringify([{ name: filename, data: batchBase64(data) }]),
        0,
        true,
      )
    else if (window.WarehousePreview?.exportFile)
      window.WarehousePreview.exportFile(filename, batchBase64(data), mime, false)
    else await giveBatch([{ name: filename, data }], share, mime)
    if (!keepOpen && trigger.isConnected) shut()
  } catch (e) {
    if (trigger.isConnected && e.name !== 'AbortError') fail('Не удалось подготовить таблицу.')
  } finally {
    if (trigger.isConnected)
      $$('dialog button[data-a^=' + (journal ? 'party' : 'address') + ']').forEach(
        (x) => (x.disabled = false),
      )
  }
}
function partyJournalAction(a, n) {
  if (!admin()) return false
  if (a === 'partyHistory') {
    const editor = $('dialog[open] #partyEdit:not([hidden])')
    if (editor) return partyJournal(editor.partyIndex)
    if (db.parties[n] && inPartyList()) return partyJournal(n)
    return deny()
  }
  if (route !== 'partyDocs') return false
  if (a === 'partyDocMenu') {
    const hidden = setting('hideOrders', false)
    return actionPopup('Документы контрагента', [
      ['partyOrders', hidden ? 'Показать заказы' : 'Скрыть заказы', hidden ? 'Eye' : 'EyeOff'],
    ])
  }
  if (a === 'partyOrders') {
    pref[route + role + 'hideOrders'] = !setting('hideOrders', false)
    save()
    return refresh()
  }
  if (!['partyExcel', 'partyPreviewFile', 'partyShare', 'partySave'].includes(a)) return false
  if (!canFiles() || !canSeePartyMoney(db.parties[id] || { kind: journalCriteria.kind })) return deny()
  if (a === 'partyExcel')
    return sheet(
      'Выберите действие',
      card(
        row('partyPreviewFile', 'Открыть', '', 'Expand') +
          row('partyShare', 'Отправить', '', 'Share2') +
          row('partySave', 'Сохранить', '', 'Download'),
      ),
    )
  return partyExport(a === 'partyPreviewFile' ? 'preview' : a === 'partyShare' ? 'share' : 'save')
}
// Только для изолированного терминала в сравнении, не для рабочего справочника.
function partyScene(key) {
  if (
    ![
      'partyQuick',
      'partyEdit',
      'partyPhone',
      'partyEmpty',
      'partyHistory',
      'partyOrders',
      'partyExcel',
      'partyNet',
    ].includes(key)
  )
    return false
  const buyer = db.parties.length
  db.parties.push({ name: 'HB224', kind: 'Покупатель', tel: '', discount: 0 })
  const base = db.docs[0]
  const entry = (id, k, t, total, paid, extra = {}) => ({
    ...base,
    id,
    k,
    serialNo: k === 'sale' ? 2 : 1,
    party: buyer,
    total,
    paid,
    date: '2026-12-28',
    time: t,
    lines: [{ p: 0, q: 1, buy: 0, price: total }],
    ...extra,
  })
  const amount = key === 'partyNet'
  const sale = entry(210, 'sale', '12:00', amount ? 1200 : 0, amount ? 450 : 0)
  const refund = entry(211, 'back', '12:15', amount ? 300 : 0, amount ? 140 : 0, { origin: sale.id })
  db.docs = [refund, sale, ...db.docs]
  if (amount) db.docs.unshift(entry(212, 'quote', '12:25', 8700, 0))
  db.next = 213
  db.items[0].name = 'Гайка М6'
  db.items[0].code = '4601111100111'
  db.items[0].stock[0] = 15
  doAction('buyers')
  if (key === 'partyQuick') {
    partyActions(buyer)
    return true
  }
  if (key === 'partyEmpty' || key === 'partyPhone') create('people')
  else partyForm(db.parties[buyer])
  if (key === 'partyPhone') {
    showContactChannels()
    return true
  }
  if (key === 'partyEdit') return true
  doAction('partyHistory')
  if (key === 'partyOrders') doAction('partyDocMenu')
  if (key === 'partyExcel') doAction('partyExcel')
  return true
}
