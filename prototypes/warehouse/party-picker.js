// Выбор контрагента в свойствах документа. Общая форма остаётся источником данных для проверки.
function partyField(d) {
  const title = partnerType(d.k)
  const buyer = title === 'Покупатель'
  const placeholder = buyer ? 'Выберите покупателя' : 'Выберите поставщика'
  const options = partnerOptions(d.k)
  const person = options.find(([i]) => i === d.party)
  const caption = person ? person[1] : placeholder
  const discount = buyer && cashVisible(d.k) ? number('discount', 'Скидка, %', d.discount, 0, 100) : ''
  return (
    '<div class="docPerson">' +
    '<div class="pickField"><span>' +
    title +
    '</span>' +
    '<div hidden>' +
    sel('party', title, [[-1, placeholder], ...options], person ? d.party : -1) +
    '</div>' +
    '<div class="pickValue">' +
    btn(
      'pickParty',
      '<span>' + esc(caption) + '</span>' + I('ChevronDown', 15),
      '',
      'pickName' + (person ? '' : ' pickPlaceholder'),
      title + ' · ' + caption,
    ) +
    (person
      ? icon('unpickParty', 'X', buyer ? 'Убрать покупателя из документа' : 'Убрать поставщика из документа')
      : '') +
    '</div></div>' +
    discount +
    '</div>'
  )
}
function canChooseParty() {
  return (
    admin() &&
    doc &&
    priced(doc.k) &&
    permit(doc.k) &&
    !doc.origin &&
    doc.wh === db.wh &&
    (route === 'editor' || (route === 'partyPick' && trail.at(-1)?.route === 'editor'))
  )
}
function applyPartyInput(field) {
  if (!canChooseParty()) return deny()
  const i = Number(field.value)
  if (i !== -1 && !partnerOptions(doc.k).some(([idx]) => idx === i)) {
    field.value = String(doc.party)
    return toast('Контрагент недоступен. Выберите другого.')
  }
  if (doc.party !== i) {
    doc.discount = partnerType(doc.k) === 'Покупатель' ? customerDiscount(i) : 0
    const input = $('main [name=discount]')
    if (input) input.value = doc.discount
    if (['sale', 'quote'].includes(doc.k) && !doc.manualTariff) {
      const rate = assignedRate(doc.wh, i)
      if (rate !== doc.tariff) setRate(doc, rate)
    }
  }
  syncDoc()
  refresh()
  $('main [data-a=pickParty]')?.focus({ preventScroll: true })
}
function chooseParty(i) {
  if (!canChooseParty() || (i !== -1 && !partnerOptions(doc.k).some(([idx]) => idx === i))) return deny()
  shut()
  if (route === 'partyPick') back()
  const field = $('main [name=party]')
  if (!field) return deny()
  field.value = String(i)
  field.dispatchEvent(new Event('input', { bubbles: true }))
}
function pickPartyAction(a, n) {
  if (a === 'importContact' && ['people', 'partyPick'].includes(route) && admin()) {
    create('people')
    return takeContact()
  }
  if (!['pickParty', 'chooseParty', 'unpickParty', 'clearParty'].includes(a)) return false
  if (!canChooseParty()) return deny()
  if (a === 'chooseParty') {
    if (route !== 'partyPick' || !Number.isInteger(n) || n < 0) return deny()
    return chooseParty(n)
  }
  if (route !== 'editor') return deny()
  if (a === 'pickParty') {
    const oldSearch = searchIn
    searchIn = 'partyPick'
    go('partyPick')
    trail.at(-1).previousPartySearch = oldSearch
    return
  }
  if (doc.party < 0) return deny()
  if (a === 'clearParty') return chooseParty(-1)
  const buyer = partnerType(doc.k) === 'Покупатель'
  return confirmSheet(
    buyer ? 'Убрать покупателя из документа?' : 'Убрать поставщика из документа?',
    '«' +
      esc(db.parties[doc.party].name) +
      '» останется в справочнике.' +
      (buyer && doc.discount ? ' Скидка ' + num(doc.discount) + '% сбросится.' : '') +
      (buyer && !doc.manualTariff && doc.tariff !== assignedRate(doc.wh) && ['sale', 'quote'].includes(doc.k)
        ? ' Автоматические цены вернутся к прайсу склада.'
        : ''),
    'clearParty',
    'Убрать из документа',
  )
}
function clearPartyError(form) {
  const hint = form.querySelector('#duplicateParty')
  if (!hint) return
  hint.remove()
  form.elements.name.removeAttribute('aria-invalid')
  form.elements.name.removeAttribute('aria-describedby')
}
function duplicateParty(form) {
  clearPartyError(form)
  const field = form.elements.name
  field
    .closest('.contactRow')
    .insertAdjacentHTML(
      'afterend',
      '<div id="duplicateParty" role="alert">Контрагент с таким названием уже есть. Проверьте и скрытые записи.</div>',
    )
  field.setAttribute('aria-invalid', 'true')
  field.setAttribute('aria-describedby', 'duplicateParty')
  field.focus()
  field.closest('.contactRow').scrollIntoView({ block: 'nearest' })
}
function pickerScene(key) {
  if (
    ![
      'pickSale',
      'pickList',
      'pickQuick',
      'pickTools',
      'pickNew',
      'pickBuyer',
      'pickClear',
      'pickChange',
      'pickInc',
      'pickVendor',
      'pickDuplicate',
    ].includes(key)
  )
    return false
  const vendor = ['pickInc', 'pickVendor', 'pickDuplicate'].includes(key)
  const index = db.parties.length
  db.parties.push(
    { name: 'HB224', kind: 'Покупатель', discount: 0 },
    { name: 'HB232', kind: 'Покупатель', discount: 10 },
    { name: 'Vendor232', kind: 'Поставщик', discount: 0 },
  )
  newDoc(vendor ? 'inc' : 'sale')
  if (key === 'pickSale' || key === 'pickInc') return true
  doAction('pickParty')
  if (key === 'pickQuick') partyActions(index)
  if (key === 'pickTools') partyMenu()
  if (key === 'pickNew' || key === 'pickDuplicate') {
    create('people')
    if (vendor) {
      $('#partyEdit [name=name]').value = 'Vendor232'
      $('#partyEdit').requestSubmit()
    }
  }
  if (['pickBuyer', 'pickClear', 'pickChange'].includes(key)) {
    chooseParty(index + 1)
    if (key !== 'pickBuyer') {
      const p = product(0)
      doc.lines.push({ p: 0, q: 1, price: p.sell, buy: p.buy })
      refresh()
      doAction(key === 'pickClear' ? 'unpickParty' : 'pickParty')
    }
  }
  return true
}
