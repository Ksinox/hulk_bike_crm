// Прайс принадлежит складу или покупателю. Поставщикам расходные цены не назначаются.
const canSetRate = () => canEdit() && cashVisible('sale')
const bindingField = (buyer, index) => {
  if (!canSetRate()) return ''
  const choices = [
    ...(buyer ? [[-1, 'Как на складе']] : []),
    ...options(tariffs()),
    ['new', '＋ Новый прайс-лист'],
  ]
  return (
    '<div class="bindRate">' + sel('binding', 'Прайс-лист', choices, index) + I('ChevronDown', 18) + '</div>'
  )
}
function rateBadge(index) {
  if (!cashVisible('sale') || !index || !tariffs()[index]) return ''
  return (
    '<span class="rateBadge" title="' +
    esc(tariffs()[index]) +
    '">' +
    I('Tags', 14) +
    '<span>' +
    esc(tariffs()[index]) +
    '</span></span>'
  )
}
function initBoundForm(formEl) {
  const discount = formEl.elements.discount
  const type = formEl.elements.kind
  if (discount && type) {
    const showDiscount = () => {
      discount.disabled = type.value !== 'Покупатель'
      discount.closest('label').hidden = discount.disabled
    }
    type.addEventListener('change', showDiscount)
    showDiscount()
  }
  const selector = formEl.elements.binding
  if (selector) {
    const kind = formEl.elements.kind
    if (kind) {
      const update = () => {
        selector.disabled = kind.value !== 'Покупатель'
        selector.closest('.bindRate').hidden = selector.disabled
      }
      kind.addEventListener('change', update)
      update()
    }
    let previous = selector.value
    selector.onchange = () => {
      if (selector.value !== 'new') {
        previous = selector.value
        return
      }
      selector.value = previous
      if (!canSetRate() || selector.disabled) return
      const dialog = $('dialog')
      const host = {
        nodes: [...dialog.childNodes],
        scroll: dialog.scrollTop,
        label: dialog.getAttribute('aria-label'),
        modal,
        resume(rate) {
          if (!rate) return
          formEl.pendingRate = rate
          selector.querySelector('[value=pending]')?.remove()
          selector.add(new Option(rate.name, 'pending'), selector.querySelector('[value=new]'))
          previous = selector.value = 'pending'
        },
      }
      rateSourceSheet(true)
      dialog.bindingHost = host
    }
  }
  formEl.initial = JSON.stringify([...new FormData(formEl)])
}
function resumeBoundForm(rate) {
  const dialog = $('dialog')
  const host = dialog.bindingHost
  if (!host) return
  delete dialog.bindingHost
  dialog.replaceChildren(...host.nodes)
  dialog.setAttribute('aria-label', host.label)
  modal = host.modal
  host.resume(rate)
  dialog.scrollTop = host.scroll
  dialog.querySelector('[name=binding]').focus({ preventScroll: true })
}
function discardBoundForm() {
  const dialog = $('dialog')
  const editor = dialog.querySelector('#partyEdit,#storeEdit')
  if (!editor) return false
  const prompt = dialog.querySelector('.discardBinding')
  if (prompt) {
    prompt.remove()
    editor.hidden = false
    dialog.querySelector('[data-a=partyHistory]')?.removeAttribute('disabled')
    dialog.querySelector('[type=submit]').disabled = false
    dialog.scrollTop = editor.lastY
    editor.querySelector('[name=name]').focus({ preventScroll: true })
    return true
  }
  if (editor.initial === JSON.stringify([...new FormData(editor)])) return false
  editor.lastY = dialog.scrollTop
  editor.hidden = true
  dialog.querySelector('[data-a=partyHistory]')?.setAttribute('disabled', '')
  dialog.querySelector('[type=submit]').disabled = true
  editor.insertAdjacentHTML(
    'beforebegin',
    '<div class="stack discardBinding"><h3>Закрыть без сохранения?</h3>' +
      (editor.pendingRate ? note('Новый прайс-лист тоже не сохранится.') : '') +
      primary('shut', 'Продолжить редактирование') +
      goLink('discardBound', 'Закрыть без сохранения') +
      '</div>',
  )
  dialog.querySelector('.discardBinding button').focus()
  return true
}
// Один снимок на новую карточку, необязательный новый прайс и его привязку.
function commitBinding(formEl, apply) {
  const select = formEl.elements.binding
  const enabled = select && !select.disabled
  if (enabled && !canSetRate()) return deny()
  const pending = enabled && select.value === 'pending' ? formEl.pendingRate : null
  let index = enabled ? Number(select.value) : undefined
  if (
    enabled &&
    !pending &&
    !(index === -1 && formEl.id === 'partyEdit') &&
    (!Number.isInteger(index) || !tariffs()[index])
  )
    return fail('Выберите действующий прайс-лист.')
  if (pending && tariffs().some((n) => n.toLowerCase() === pending.name.toLowerCase()))
    return fail('Это название прайс-листа уже занято.')
  return commitDirectory((log) => {
    if (pending) {
      index = (db.rates ??= []).push(pending)
      log('Создан прайс-лист · ' + pending.name)
    }
    const label = apply(index)
    log(
      label +
        (enabled && (index > 0 || select.value !== select.querySelector('[selected]')?.value)
          ? ' · Прайс-лист · ' + (index === -1 ? 'Как на складе' : tariffs()[index])
          : ''),
    )
  }, 'Не удалось сохранить карточку. Прайс-лист и назначение не изменились.')
}
function commitDirectory(apply, message) {
  const before = db,
    oldQuery = query,
    oldGroup = group
  try {
    db = structuredClone(before)
    pref = db.settings
    const log = (t) => db.log.unshift({ who: user(), t, at: date(day()) + ' · ' + time() })
    apply(log)
    localStorage.setItem('hb-stock-model-v1', JSON.stringify(db))
  } catch {
    query = oldQuery
    group = oldGroup
    db = before
    pref = db.settings
    return fail(message)
  }
  refresh()
  return true
}

// При копировании и отгрузке номер прайса уже может указывать на другой список.
// До явного пересчёта берём исторические строки, включая скидку и ручные цены.
function sourcePricing(source) {
  if (!['sale', 'quote'].includes(source.k)) return {}
  const name = source.tariffTitle || (!source.tariff ? 'Розница' : 'Цены документа ' + docNumber(source))
  return { tariff: -2, sourceRate: name, manualTariff: true }
}

function documentRate(d) {
  return d.tariff === -2 ? d.sourceRate : tariffs()[d.tariff || 0]
}

function rateSelector(d) {
  const values = options(tariffs())
  if (d.manualTariff) values.unshift([-1, 'По покупателю и складу'])
  if (d.tariff === -2) values.unshift([-2, (d.source ? 'По заказу · ' : 'По документу · ') + d.sourceRate])
  return sel('tariff', 'Прайс-лист', values, d.tariff || 0)
}
function changeDocumentRate(index) {
  if (!doc || !['quote', 'sale'].includes(doc.k) || !cashVisible(doc.k)) return
  const auto = index === -1
  if (auto) index = assignedRate(doc.wh, doc.party)
  if (!tariffs()[index]) return
  setRate(doc, index)
  doc.manualTariff = !auto
  delete doc.sourceRate
  syncDoc()
  refresh()
  $('main [name=tariff]')?.focus({ preventScroll: true })
}
