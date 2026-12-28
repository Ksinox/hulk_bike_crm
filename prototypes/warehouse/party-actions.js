// Смахивание открывает те же операции в справочнике и при заполнении документа.
function contactActions(i, face) {
  const p = db.parties[i]
  return (
    '<div class="gesture rateSwipe partySwipe' +
    (p.hidden ? ' hiddenParty' : '') +
    '" data-person="' +
    i +
    '">' +
    '<div class="behind" inert>' +
    icon('partyHistory:' + i, 'History', 'Документы · ' + p.name) +
    icon('editPerson:' + i, 'Pencil', 'Изменить · ' + p.name) +
    icon(
      'hideContact:' + i,
      p.hidden ? 'Eye' : 'EyeOff',
      (p.hidden ? 'Показать' : 'Скрыть') + ' · ' + p.name,
    ) +
    (canEdit() ? icon('removeContact:' + i, 'Trash2', 'Удалить · ' + p.name) : '') +
    '</div><div class="face contactLine">' +
    face +
    '</div></div>'
  )
}
function canTouchParty(i) {
  return (
    inPartyList() && admin() && Number.isInteger(i) && db.parties[i] && directoryRows.includes(db.parties[i])
  )
}
function contactActive(i) {
  return [...(db.drafts || []), doc, ...trail.map((t) => t.partyDraft)].some(
    (d) => d && priced(d.k) && d.party === i,
  )
}
function changePartyVisibility(i) {
  if (!canTouchParty(i)) return deny()
  const p = db.parties[i]
  if (!p.hidden && contactActive(i)) return toast('Сначала уберите контрагента из документа или черновика.')
  commitDirectory((log) => {
    db.parties[i].hidden = !p.hidden
    log((p.hidden ? 'Восстановлен' : 'Скрыт') + ' · ' + p.name)
  }, 'Не удалось сохранить видимость контрагента.')
}
function partyRemovalLock(i) {
  const linked = (d) => priced(d.k) && d.party === i
  if (db.docs.some(linked)) return 'Есть связанные документы. Можно скрыть карточку, сохранив историю.'
  if (db.drafts?.some(linked))
    return 'Есть связанный черновик. Завершите его или уберите из него контрагента.'
  if (contactActive(i)) return 'Контрагент сейчас выбран в документе. Сначала уберите его из документа.'
  return ''
}
function removeContact(i, confirm) {
  if (!canEdit() || !canTouchParty(i)) return deny()
  const p = db.parties[i]
  const reason = partyRemovalLock(i)
  if (reason)
    return sheet(
      'Нельзя удалить «' + esc(p.name) + '»',
      note(reason, 'warn') +
        (db.docs.some((d) => priced(d.k) && d.party === i)
          ? primary('partyHistory:' + i, 'Документы контрагента', 'History')
          : '') +
        (!p.hidden && !contactActive(i) ? goLink('hideContact:' + i, 'Скрыть в списке выбора') : ''),
    )
  if (!confirm) {
    confirmSheet(
      'Удалить «' + esc(p.name) + '»?',
      'Карточка исчезнет из справочника. Восстановить её из списка скрытых не получится.',
      'deleteContact:' + i,
      'Удалить карточку',
    )
    $('dialog').contactTarget = p
    return
  }
  if (!$('dialog').open || $('dialog').contactTarget !== p) return deny()
  // Идентификаторы в макете — позиции массива. Двигаем ссылки только вместе со справочником.
  const shift = (d) => {
    if (!d || !Number.isInteger(d.party)) return
    if (d.party > i) d.party--
    else if (d.party === i && !priced(d.k)) d.party = -1
  }
  const ok = commitDirectory((log) => {
    db.parties.splice(i, 1)
    for (const d of [...db.docs, ...(db.drafts || [])]) shift(d)
    log('Удалена карточка · ' + p.kind + ' · ' + p.name)
  }, 'Не удалось удалить контрагента. Карточка и документы сохранены.')
  if (ok) {
    for (const d of new Set([doc, ...trail.map((t) => t.partyDraft)])) shift(d)
    refresh()
    toast('Карточка удалена')
  }
}
document.addEventListener(
  'keydown',
  (e) => {
    const item = e.target.closest?.('[data-person]')
    if (!item || e.repeat || $('dialog').open || !inPartyList()) return
    if (e.key === 'Delete' && canEdit()) {
      e.preventDefault()
      doAction('removeContact:' + item.dataset.person)
    }
    if (e.key === 'ArrowLeft' && !item.classList.contains('open')) {
      e.preventDefault()
      reveal(item)
      item.querySelector('.behind button')?.focus({ preventScroll: true })
    } else if ((e.key === 'ArrowRight' || e.key === 'Escape') && item.classList.contains('open')) {
      e.preventDefault()
      e.stopImmediatePropagation()
      reveal()
      item.querySelector('.face button')?.focus({ preventScroll: true })
    }
  },
  true,
)
