// Точность ввода не должна округлять остатки из уже проведённых документов.
const stockDigits = () => pref.qtyDigits ?? 3
const quantityOptions = (current) =>
  Array.from(
    { length: 11 },
    (_, i) => '<option value="' + i + '" ' + (i === current ? 'selected' : '') + '>' + i + '</option>',
  ).join('')
const wholeUnits = (unit) => unit === 'шт.' || unit === 'компл.'
function qtyText(n, unit) {
  return (+n).toLocaleString('ru-RU', {
    minimumFractionDigits: wholeUnits(unit) ? 0 : (pref.qtyDigits ?? 0),
    maximumFractionDigits: 10,
  })
}
function quantitySheet() {
  if (!canEdit()) return deny()
  sheet(
    'Количество',
    '<div class="stack stockQuantity"><label class="line"><b class="grow">Знаков после запятой</b><select aria-label="Знаков после запятой" id="qtyDigits">' +
      quantityOptions(stockDigits()) +
      '</select></label>' +
      '<div class="between"><span>Пример в литрах</span><strong id="qtySample">' +
      qtySample() +
      '</strong></div>' +
      '<small class="muted">Штуки и комплекты учитываются целиком.</small>' +
      (dir()
        ? toggle(
            'negativeSale',
            'Разрешить отрицательный остаток',
            'Можно продать больше, чем числится на складе. Механик по-прежнему берёт только то, что есть.',
          )
        : '') +
      '</div>' +
      primary('fields', 'Готово', 'Check'),
    'quantity',
  )
}
function qtySample() {
  return (
    (1.2345678901).toLocaleString('ru-RU', {
      minimumFractionDigits: stockDigits(),
      maximumFractionDigits: stockDigits(),
    }) + ' л'
  )
}
function allowDeficit(k) {
  return k === 'sale' && pref.negativeSale === true && admin() && permit(k)
}
function enoughGoods(k, p, q, w = db.wh) {
  return types[k][2] >= 0 || q <= stock(p, w) || allowDeficit(k)
}
function negativeHint(p, after) {
  return after < 0 ? note('Остаток после операции · ' + itemQty(p, after), 'warn') : ''
}
function qtyScaleOK(v, n) {
  return Number.isFinite(v) && v === Number(v.toFixed(n))
}
function stockChangeAllowed(d, p, w, change, sign) {
  const current = stock(p, w),
    result = roundQty(current + change)
  if (!Number.isFinite(result) || roundQty(result - current) !== change) return false
  if (result >= 0 || change >= 0) return true
  if (sign === -1) {
    // Отмена прихода может вернуть ранее зафиксированный минус.
    return d.costLog?.some((x) => x.w === w && x.p === p.id && x.beforeQty === result)
  }
  return w === d.wh && allowDeficit(d.k)
}

// При продаже сверх наличия берём оценку по закупке из карточки. Разницу с
// фактической стоимостью прихода учитываем в день, когда закрывается минус.
function closeStockGap(change, delta) {
  const p = product(change.p),
    w = change.w,
    initial = stock(p, w)
  const ending = roundQty(initial + delta)
  if (initial >= 0 && ending >= 0) return change.after >= 0
  change.beforeQty = initial
  change.afterQty = ending
  if (initial < 0 && delta > 0) {
    const initialCost = stockValue(p, w)
    const received = change.after - initialCost
    const correct =
      ending < 0
        ? Math.round((initialCost * ending) / initial)
        : ending === 0
          ? 0
          : Math.round((received * ending) / delta)
    change.variance = change.after - correct
    change.after = correct
  }
  return Number.isSafeInteger(change.after) && (ending < 0 ? change.after <= 0 : change.after >= 0)
}
function deficitCost(d) {
  return (d.costLog || []).reduce((v, x) => v + (inStore(x.w) ? x.variance || 0 : 0), 0)
}
function validSavedDeficit(data, p, w, q) {
  if (!Number.isFinite(q) || q >= 0 || !qtyScaleOK(q, 10) || p.equipment) return false
  const value = data.valuation?.[stockKey(p, w)]
  if (!Number.isSafeInteger(value) || value > 0) return false
  const latest = data.docs
    .filter((d) => !d.cancel && Array.isArray(d.costLog) && d.costLog.some((e) => e.p === p.id && e.w === w))
    .sort((a, b) => b.id - a.id)[0]
  const entry = latest?.costLog.find((e) => e.p === p.id && e.w === w)
  return entry?.afterQty === q && entry.after === value && Number.isFinite(entry.beforeQty)
}

function quantityScene(key) {
  if (
    ![
      'qtyControl',
      'qtyAllow',
      'qtyZero',
      'qtyNegative',
      'qtyBlocked',
      'qtyPrecision',
      'qtyFraction',
      'qtyStock',
    ].includes(key)
  )
    return false
  const frac = ['qtyPrecision', 'qtyFraction', 'qtyStock'].includes(key)
  pref.qtyDigits = frac ? 10 : 0
  pref.negativeSale = !frac && key !== 'qtyControl'
  if (['qtyControl', 'qtyAllow', 'qtyPrecision'].includes(key)) {
    go('setup')
    doAction('fields')
    quantitySheet()
    return true
  }
  const p = db.items[1]
  Object.assign(p, { name: 'CR7-Test', sku: 'CR7-191', stock: [0, 0], unit: frac ? 'л' : 'шт.', min: 0 })
  newDoc(frac ? 'inc' : 'sale')
  doc.party = frac ? 0 : 1
  const q = frac ? 0.1234567891 : 1
  if (['qtyZero', 'qtyFraction'].includes(key)) {
    doAction('additems')
    addLine(p.id)
    if (frac) {
      $('dialog [name=q]').value = String(q)
      calcLine()
    }
  } else {
    doc.lines = [{ p: p.id, before: 0, q, buy: p.buy, price: frac ? p.buy : p.sell }]
    doc.total = total(doc)
    post()
    root('catalog')
    if (key === 'qtyBlocked') {
      pref.negativeSale = false
      newDoc('sale')
      doAction('additems')
      addLine(p.id)
    }
  }
  return true
}
