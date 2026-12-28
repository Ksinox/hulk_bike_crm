// В черновиках ключ temp не связан с номером проведённого документа.
const draftKey = (d) => 'draft:' + d.temp
const batchLabel = (d) =>
  shownDrafts.includes(d) ? 'Черновик · ' + (d.customNo ? docLabel(d) : types[d.k][0]) : docLabel(d)
const selectionRows = () => [
  ...shownDrafts.filter((d) => docSelection?.has(draftKey(d))),
  ...shownDocs.filter((d) => docSelection?.has(d.id)),
]
function batchSummary(rows) {
  const values = rows.filter((d) => priced(d.k) && !d.cancel)
  const amount =
    values.length && values.every((d) => cashVisible(d.k))
      ? money(sum(values, (d) => (shownDrafts.includes(d) ? total(d) : d.total)))
      : ''
  return (
    '<div class="batchSummary" role="status"><b>Выбрано: ' +
    rows.length +
    '</b>' +
    (rows.length ? '<span>' + esc(volumeLabel(rows)) + '</span>' : '') +
    (amount ? '<strong>Сумма ' + amount + '</strong>' : '') +
    '</div>'
  )
}
function batchActions(rows) {
  const action = (a, ic, label) =>
    '<button class="icbtn" data-a="' +
    a +
    '" aria-label="' +
    label +
    '" title="' +
    label +
    '"' +
    (rows.length ? '' : ' disabled') +
    '>' +
    I(ic, 22) +
    '</button>'
  return (
    (canFiles() ? action('exportSelected', 'FileSpreadsheet', 'Выгрузить Excel') : '') +
    action('printSelected', 'Printer', 'Печать выбранных') +
    (dir() ? action('batchRemove', 'Trash2', 'Удалить выбранные документы') : '')
  )
}
function markJournal(key, action) {
  if (!docSelection || !['docs', 'orders'].includes(route)) return
  if (docSelection.has(key)) docSelection.delete(key)
  else docSelection.add(key)
  refresh()
  $('main [data-a="' + action + '"]')?.focus({ preventScroll: true })
}
function selectionEntry(content, key) {
  if (!docSelection) return '<div class="docEntry">' + content + '</div>'
  const checked = docSelection.has(key)
  return (
    '<div class="docEntry choosingDoc' +
    (checked ? ' marked' : '') +
    '">' +
    content.replace('<button ', '<button aria-pressed="' + checked + '" ') +
    '</div>'
  )
}
function confirmBatchRemove() {
  if (!dir() || !docSelection || !['docs', 'orders'].includes(route)) return deny()
  const rows = selectionRows()
  if (!rows.length) return toast('Выберите документы')
  const active = rows.filter((d) => !shownDrafts.includes(d) && !d.cancel)
  const drafts = rows.filter((d) => shownDrafts.includes(d))
  const paid = sum(active, (d) => (payable(d.k) ? d.paid || 0 : 0))
  const list = rows
    .map(
      (d) =>
        '<li>' +
        esc(batchLabel(d)) +
        '<small>' +
        date(d.date) +
        ' · ' +
        esc(db.places[d.wh]) +
        '</small></li>',
    )
    .join('')
  const impact = [
    active.length ? 'Остатки и долги пересчитаются.' : '',
    paid
      ? 'Из отчётов уйдут оплаты на ' + money(paid) + '. Деньги клиентам автоматически не возвращаются.'
      : '',
    drafts.length ? 'Черновики удалятся.' : '',
    'Причина и номера останутся в журнале действий.',
  ]
    .filter(Boolean)
    .join(' ')
  sheet(
    'Удалить выбранные документы?',
    '<ul class="batchReview">' +
      list +
      '</ul>' +
      note(impact, 'warn') +
      form(
        'batchRemove',
        inp('why', 'Причина', '', '', 'text', 'required maxlength="240"'),
        'Удалить · ' + rows.length,
      ),
    'batchRemove',
  )
}
// Одно изменение состояния для всей группы. Новые движения отменяются первыми.
function cancelStockDocuments(ids, temps, reason, remove) {
  if (!dir() || !reason || snapshotJob || (!ids.length && !temps.length)) return deny()
  if (db.offline) return fail('Нет связи. Документы не изменены.')
  const before = db
  const working = structuredClone(db)
  const now = new Date().toISOString()
  const abort = (message) => {
    throw new Error(message)
  }
  const audit = (d, action) =>
    working.log.unshift({
      who: user(),
      at: date(day()) + ' · ' + time(),
      t: action + ' ' + (d.id || d.customNo ? docLabel(d) : types[d.k][0]) + ' · ' + reason,
      stockId: d.id,
      draftId: d.temp,
      amount: d.total,
      paid: d.paid,
    })
  try {
    db = working
    pref = db.settings
    for (const key of temps) {
      const match = (db.drafts || []).filter((d) => d.temp === key)
      if (match.length !== 1 || !permit(match[0].k) || !inStore(match[0].wh))
        abort('Проверьте выбранные черновики.')
      audit(match[0], 'Удалён черновик')
    }
    const drops = new Set(temps)
    if (drops.size) db.drafts = db.drafts.filter((d) => !drops.has(d.temp))
    const visible = new Set(myDocs())
    for (const key of ids.slice().sort((a, b) => b - a)) {
      const d = findDoc(key)
      if (!visible.has(d) || d.removed || (!remove && d.cancel))
        abort('Документ недоступен. Обновите список.')
      const label = docLabel(d)
      if (pref.closed && d.date <= pref.closed) abort(label + ' · закрытый период.')
      if (!d.cancel) {
        if (d.fulfilled || db.docs.some((x) => !x.cancel && originsOf(x).has(key)))
          abort(label + ' · сначала отмените связанные операции.')
        const linked = linkedCost(d)
        if (linked) abort('Сначала отмените связанный документ «' + docLabel(linked) + '».')
        if (!apply(d, -1)) abort(label + ' · отмена приведёт к отрицательному остатку.')
        d.cancel = reason
        if (d.source) {
          const parent = findDoc(d.source)
          if (!parent || parent.fulfilled !== key) abort('Проверьте связь с заказом.')
          delete parent.fulfilled
          parent.changedAt = now
        }
      }
      d.changedAt = now
      if (remove) d.removed = true
      audit(d, remove ? 'Удаление из списка' : 'Отмена')
    }
    try {
      localStorage.setItem('hb-stock-model-v1', JSON.stringify(db))
    } catch {
      abort('Не удалось сохранить изменения. Проверьте свободное место.')
    }
  } catch (error) {
    db = before
    pref = before.settings
    return fail(error.message + ' Изменения не внесены.')
  }
  if (remove) docSelection = null
  refresh()
  toast(remove ? 'Удалено из списка: ' + (ids.length + temps.length) : 'Документ отменён')
}
function removeJournalSelection(reason) {
  if (!dir() || modal !== 'batchRemove' || !docSelection || !['docs', 'orders'].includes(route)) return deny()
  const ids = shownDocs.filter((d) => docSelection.has(d.id)).map((d) => d.id)
  const temps = shownDrafts.filter((d) => docSelection.has(draftKey(d))).map((d) => d.temp)
  if (ids.length + temps.length !== docSelection.size)
    return fail('Список изменился. Выберите документы заново.')
  return cancelStockDocuments(ids, temps, reason, true)
}
