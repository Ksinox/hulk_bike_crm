// В карточке + и − создают документы. В строке документа меняют только его количество.
function countButtons(name, label, value, min, max, calc = false) {
  return (
    '<div class="countRow"><label>' +
    label +
    '<input type="number" step="any" inputmode="decimal" required name="' +
    name +
    '" value="' +
    value +
    '" data-min="' +
    min +
    '" min="' +
    min +
    '" max="' +
    max +
    '"></label>' +
    icon('upCount:' + name, 'Plus', 'Увеличить количество') +
    icon('downCount:' + name, 'Minus', 'Уменьшить количество') +
    (calc ? icon('moneyCalc', 'Calculator', 'Калькулятор количества') : '') +
    '</div>'
  )
}
function movementButtons(p) {
  const fresh = route === 'edit' && id < 0
  return (
    '<div class="countRow stockRow"><div class="grow"><small>Количество</small><strong>' +
    (fresh ? '0' : itemQty(p)) +
    '</strong></div>' +
    (permit('inc') ? icon('quick:inc', 'Plus', 'Принять товар') : '') +
    (permit('sale') ? icon('quick:sale', 'Minus', 'Выдать товар') : '') +
    '</div>'
  )
}
function productEditor(p) {
  const entry = (k, t, v, attrs = '') =>
    '<label class="itemField"><input type="text" name="' +
    k +
    '" placeholder=" " value="' +
    esc(v) +
    '" ' +
    attrs +
    '><span>' +
    t +
    '</span></label>'
  const tools =
    icon('chooseTags', 'Tags', 'Метки') +
    icon('savePart', 'Check', 'Сохранить товар') +
    icon('itemMenu', 'EllipsisVertical', 'Другие действия')
  const body =
    '<form data-form="product" class="itemEdit"><input type="hidden" name="tags" value="' +
    esc(p.tags) +
    '"><div id="tagDisplay">' +
    tagsHTML(p.tags) +
    '</div>' +
    entry('name', 'Наименование', p.name, required) +
    entry('sku', 'Артикул', p.sku) +
    '<div class="codeEntry">' +
    entry('code', 'Штрих-код', p.code) +
    icon('gen', 'WandSparkles', 'Сформировать код') +
    icon('readProduct', 'ScanBarcode', 'Сканировать') +
    '</div>' +
    entry('note', 'Описание', p.note) +
    (pref.hideFieldSetup
      ? ''
      : '<div class="setupHint">' +
        btn(
          'fields',
          '<span>Настроить поля товаров<small>Срок годности, фото и другие поля</small></span>',
          'CirclePlus',
          'openFields',
        ) +
        btn('hideFieldSetup', 'Больше не показывать', '', 'hideSetup') +
        '</div>') +
    (p.equipment || id === NEW_KIT ? '' : movementButtons(p)) +
    picturePicker() +
    (permit('kit') && id >= 0 && !p.equipment
      ? row('composition:' + id, 'Состав комплекта', '', '', String(p.kit?.length || 0))
      : '') +
    '<div class="two">' +
    sel(
      'cat',
      'Группа',
      goodsGroups(!!p.equipment,p.cat),
      p.cat,
    ) +
    sel('unit', 'Единица', unitNames(), p.unit) +
    '</div>' +
    (pref.minCard !== false ? countButtons('min', 'Мин. остаток', p.min || 0, 0, 999999) : '') +
    (canCost() ? number('buy', currencyLabel('Закупка'), p.buy) : '') +
    (cashVisible('sale') ? number('sell', currencyLabel('Продажа'), p.sell) : '') +
    inp('alt', 'Дополнительные коды', p.alt, 'Через запятую') +
    inp('place', 'Ячейка', p.place) +
    inp('fit', 'Подходит для', p.fit) +
    inp('field', esc(pref.field), p.field) +
    '<div id="productColumns" class="stack">' +
    columnInputs('goods', p) +
    '</div>' +
    inp('expiry', 'Годен до', p.expiry, '', 'date') +
    '<button type="submit" class="btn primary full">' +
    (id === NEW_KIT ? 'Сохранить и указать состав' : 'Сохранить') +
    '</button></form>'
  terminal(
    id === NEW_KIT
      ? 'Новый комплект'
      : id === -2
        ? 'Копия товара'
        : id < 0
          ? 'Добавление товара'
          : 'Редактирование товара',
    tools,
    body,
    '',
    '',
    '',
    'back',
  )
}
function chooseKit() {
  if (!permit('kit')) return deny()
  if (aggregate()) return chooseWarehouse('kit', chooseKit)
  sheet(
    'Сборка комплекта',
    kitSearch(
      active()
        .slice()
        .sort((a, b) => Number(!!b.kit?.length) - Number(!!a.kit?.length)),
      'composition',
      (p) => (p.kit?.length ? 'Компонентов · ' + p.kit.length : 'Указать состав'),
    ) +
      '<div class="kitFooter">' +
      btn('kitCreate', 'Новый комплект', 'Plus') +
      '</div>',
    'kitChoose',
  )
}
function workAction(a, s, n) {
  if (a === 'upCount' || a === 'downCount') {
    const el = $('dialog[open] [name="' + s + '"]') || $('main [name="' + s + '"]')
    if (!el) return
    const v = Number(el.value) || 0,
      min = Number(el.dataset.min),
      max = Number(el.max)
    let next = roundQty(v + (a === 'upCount' ? 1 : -1))
    if (next < min) next = v > 0 && v < 1 && min > 0 ? v : min > 0 && min < 1 ? Math.min(max, 1) : min
    if (v === next && a === 'downCount') return toast('Дальше уменьшить нельзя')
    el.value = Math.min(max, next)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    return
  }
  if (a === 'hideFieldSetup') {
    pref.hideFieldSetup = true
    save()
    $('.setupHint').remove()
    return
  }
  if (a === 'itemMenu')
    return actionPopup('Товар', [
      ['fields', 'Поля товаров', 'SlidersHorizontal'],
      ...(id >= 0 && !product(id)?.equipment
        ? [
            ['movement:' + id, 'Движения товара', 'History'],
            ['where:' + id, 'Наличие на складах', 'Warehouse'],
            ['label:' + id, 'Этикетка', 'Barcode'],
          ]
        : []),
      ['guide', 'Справка', 'CircleHelp'],
    ])
  if (a === 'savePart') return $('[data-form=product]').requestSubmit()
  if (a === 'quick' && s) return openQuick(s)
  if (a === 'quickProps') {
    let el = $('#quickProps')
    el.hidden = !el.hidden
    $('[data-a=quickProps]').setAttribute('aria-expanded', !el.hidden)
    return
  }
  return false
}
function editData() {
  const formEl = $('main [data-form=product]')
  return formEl
    ? Object.fromEntries(
        [...new FormData(formEl)].filter(([, v]) => typeof v === 'string').map(([k, v]) => [k, v.trim()]),
      )
    : null
}
function quickSalePrice(old, data, t) {
  const p = { ...old, ...data, id: old?.id }
  if (old && !t && data && Number(data.sell) !== old.sell) return +data.sell
  return linePrice(p, t, { k: 'sale', date: day(), wh: db.wh }) || 0
}
function openQuick(k) {
  if (!['sale', 'inc'].includes(k) || !permit(k) || !canEdit() || !['part', 'edit'].includes(route))
    return deny()
  const data = editData(),
    old = product(id)
  if (data && !data.name) {
    $('main [name=name]').focus()
    return toast('Необходимо указать наименование')
  }
  if (aggregate()) return chooseWarehouse(k, () => openQuick(k))
  const inc = k === 'inc',
    max = inc || allowDeficit(k) ? 999999 : old ? stock(old) : 0
  if (max<=0) return fail('На складе нет этого товара.')
  const tariff = inc ? 0 : assignedRate(db.wh)
  const price = inc ? (data || old).buy || 0 : quickSalePrice(old, data, tariff)
  sheet(
    inc ? 'Принять товар' : 'Выдать товар',
    '<form class="form" data-form="quickStock"><input type="hidden" name="kind" value="' +
      k +
      '">' +
      countButtons('q', 'Количество', Math.min(1, max), 1e-10, max, true) +
      '<button type="button" class="quickProps" data-a="quickProps" aria-expanded="true">Свойства документа' +
      I('ChevronDown') +
      '</button><div class="stack" id="quickProps">' +
      '<label>Дата<span class="quickDate">' +
      '<input type="date" name="date" value="' +
      day() +
      '" required max="' +
      day() +
      '">' +
      '<span aria-hidden="true">' +
      day().split('-').reverse().join('.') +
      '</span></span></label>' +
      sel('party', partnerType(k), [['', 'Не указан'], ...partnerOptions(k)], '') +
      inp('note', 'Примечание') +
      columnInputs('docs', { k }) +
      '<div class="quickPrices">' +
      number('price', currencyLabel('Цена за ед.'), price) +
      number('paid', currencyLabel('Оплачено'), 0) +
      '</div>' +
      '</div><div id="quickTotal"></div><div class="quickEnd"><div id="quickDue" aria-live="polite"></div>' +
      goLink('shut', 'Отмена') +
      '<button type="submit" class="btn primary">ОК</button></div></form>',
  )
  if(startFullyPaid(k)) $('[data-form=quickStock] [name=paid]').dataset.auto='yes'
  if (pref.foldHeaders) workAction('quickProps')
  updateQuick()
}
function updateQuick() {
  const f = $('[data-form=quickStock]').elements,
    p = editData() || product(id),
    q = Number(f.q.value),
    total = round(q * Number(f.price.value))
  $('.quickDate span').textContent = f.date.value.split('-').reverse().join('.') || 'Выберите дату'
  const sale = f.kind.value === 'sale',
    party = f.party.value === '' ? -1 : +f.party.value
  const tariff = sale ? assignedRate(db.wh, party) : 0
  const discount = sale ? customerDiscount(party) : 0
  const due = discountedAmount(q * round(+f.price.value),discount)
  if(f.paid.dataset.auto==='yes')f.paid.value=due
  const paid=+f.paid.value
  const missingPrice = tariff && !(Number(f.price.value) > 0)
  const invalidPaid=f.paid.value===''||!Number.isFinite(paid)||paid<0||round(paid)!==paid
  const bad = !enteredQty(p, q) || q > Number(f.q.max) || missingPrice || paid > due || invalidPaid
  $('#quickDue').innerHTML =
    !bad && (total || paid) ? '<small>К оплате</small><strong>' + money(due - paid) + '</strong>' : ''
  $('#quickTotal').innerHTML = bad
    ? note(
        missingPrice
          ? 'В этом прайс-листе нет цены. Укажите её для документа.'
          : invalidPaid ? 'Введите сумму оплаты в рублях и копейках.' : paid > due
            ? 'Оплачено больше суммы документа.'
            : q > Number(f.q.max)
              ? 'На складе только ' + num(f.q.max)
              : 'Проверьте количество.',
        'bad',
      )
    : tariff || discount || paid
      ? bill([
          tariff && ['Прайс-лист', esc(tariffs()[tariff])],
          (paid || discount) && ['Сумма', money(total)],
          discount && ['Скидка', num(discount) + '%'],
          paid && ['Оплачено', money(paid)],
        ])
      : ''
  if(!bad && sale) $('#quickTotal').insertAdjacentHTML('beforeend',negativeHint(p,roundQty((product(id)?stock(product(id)):0)-q)))
  $('[data-form=quickStock] [type=submit]').disabled = bad
}
document.addEventListener('input', (e) => {
  const quick = e.target.closest('[data-form=quickStock]')
  if (!quick) return
  const f = quick.elements
  if(e.target.name==='paid')delete f.paid.dataset.auto
  if (e.target.name === 'price') f.price.dataset.manual = 'yes'
  if (e.target.name === 'party' && f.kind.value === 'sale' && !f.price.dataset.manual) {
    const t = assignedRate(db.wh, e.target.value === '' ? -1 : +e.target.value)
    const old = id >= 0 ? product(id) : null
    f.price.value = quickSalePrice(old, editData(), t)
  }
  updateQuick()
})
function completeQuick(f) {
  const data = editData()
  if (data) return storeProduct(data, f)
  return saveQuickProduct(product(id), f)
}
function saveQuickProduct(p, f) {
  const k = f.kind,
    q = +f.q,
    price = round(+f.price)
  if (
    !p ||
    !canEdit() ||
    !['sale', 'inc'].includes(k) ||
    !permit(k) ||
    aggregate() ||
    p.equipment ||
    p.hidden
  )
    return deny()
  if (db.offline) return fail('Нет связи. Документ не создан.')
  if (!enteredQty(p, q) || !Number.isFinite(price) || price < 0 || !f.date || f.date > day())
    return fail('Проверьте количество, цену и дату.')
  if (f.party !== '' && !partnerOptions(k).some(([i]) => i === +f.party)) return fail('Выберите контрагента.')
  const tariff = k === 'sale' ? assignedRate(db.wh, f.party === '' ? -1 : +f.party) : 0
  const discount = k === 'sale' && f.party !== '' ? customerDiscount(+f.party) : 0
  const d = {
    k,
    tariff,
    tariffTitle: tariff ? tariffs()[tariff] : '',
    wh: db.wh,
    date: f.date,
    party:
      f.party === '' ? db.parties.findIndex((x) => x.placeholder && x.kind === partnerType(k)) : +f.party,
    note: f.note,
    ...Object.fromEntries(
      columnList('docs')
        .filter((x) => f[x.id])
        .map((x) => [x.id, f[x.id]]),
    ),
    discount,
    lines: [{ p: p.id, q, price, buy: p.buy }],
    total: discountedAmount(q * price,discount),
    paid: +f.paid,
    who: role,
    time: time(),
    id: db.next,
  }
  if ((price > 0 || d.total) && !f.party) {
    if ($('#quickProps').hidden) workAction('quickProps')
    return fail('Выберите контрагента в свойствах документа.')
  }
  const previous = db
  db = structuredClone(previous)
  db.items[p.id] = p
  const e = validate(d)
  if (e || !apply(d)) {
    db = previous
    return fail(e || 'Недостаточно товара.')
  }
  if (d.party < 0)
    d.party =
      db.parties.push({
        name: 'Не указан',
        kind: partnerType(k),
        discount: 0,
        hidden: true,
        placeholder: true,
      }) - 1
  db.docs.unshift(stampDocument(d))
  db.next++
  db.log.unshift({who:user(),t:docLabel(d) + ' · ' + p.name,at:date(day()) + ' · ' + time()})
  try {
    localStorage.setItem('hb-stock-model-v1', JSON.stringify(db))
  } catch {
    db = previous
    return fail('Не хватает места. Товар и документ не сохранены. Уменьшите размер фото или освободите место.')
  }
  pref = db.settings
  id = p.id
  codeFor = ''
  refresh()
  toast('Создан документ ' + docNumber(d))
}
function workshopScene(key) {
  if (
    [
      'stockNew',
      'stockPlus',
      'kitOriginalPlus',
      'quickProps',
      'quickDone',
      'quickSale',
      'quickSaleProps',
    ].includes(key)
  ) {
    go('catalog')
    doAction('edit')
    if (key === 'stockNew') return true
    if (key !== 'stockPlus') $('main [name=name]').value = 'KitDemo'
    if (['quickDone', 'quickSale', 'quickSaleProps'].includes(key)) {
      if (window.frameElement?.hasAttribute('data-comparison')) {
        doAction('quick:inc')
        $('dialog form').requestSubmit()
      } else doAction('edit:0')
      if (key === 'quickDone') return true
      doAction('quick:sale')
    } else doAction('quick:inc')
    if ($('#quickProps') && $('#quickProps').hidden === key.endsWith('Props')) doAction('quickProps')
    return true
  }
  if (window.frameElement?.hasAttribute('data-comparison')) {
    if (['kitWalk', 'kitBlocked', 'kitReady'].includes(key)) {
      const sample = {
        ...product(0),
        id: db.items.length,
        name: 'Комплект ТО · Yamaha Jog',
        sku: 'KIT-JOG',
        code: '',
        stock: db.places.map(() => 0),
        img: null,
        unit: 'компл.',
        kit: [
          { p: 0, q: 2 },
          { p: 4, q: 1 },
        ],
      }
      db.items.push(sample)
      go('docs')
      openComposition(sample.id)
      if (key !== 'kitWalk') {
        kitCount = key === 'kitBlocked' ? 5 : 2
        kitAction('kitBuild')
        if (key === 'kitReady') $('dialog form').requestSubmit()
      }
      return true
    }
    if (key === 'sampleRate') {
      db.rates = [
        { name: 'Мастерская', values: Object.fromEntries(db.items.map((p) => [p.id, round(p.sell * 0.9)])) },
      ]
      db.parties[1].tariff = 1
      priceKey = 1
      go('prices')
      rateBindings()
      return true
    }
    if (key === 'sampleSchedule') {
      go('backup')
      copySchedule()
      return true
    }
    if (key === 'journalBottom') {
      go('docs')
      $('.terminal .body').scrollTop = $('.terminal .body').scrollHeight
      return true
    }
  }
  if (key === 'kitStart' || key === 'kitParts') {
    go('docs')
    if (key === 'kitStart') chooseKit()
    else openComposition(1)
    return true
  }
  return false
}
window.warehouseBack = () => {
  if (overlay.open) return true
  if (coach) {
    leaveCoach()
    return true
  }
  if (route === 'intro') {
    introStep(-1)
    return true
  }
  if (route === 'lesson') {
    if (lesson?.firstRun && lesson.step === 0) return false
    changeLesson(-1)
    return true
  }
  if ($('dialog').open) {
    dismissLayer()
    return true
  }
  if (route === 'home') return false
  terminalBack()
  return true
}
