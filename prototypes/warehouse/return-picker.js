// В одной операции можно выбрать позиции нескольких документов одного контрагента.
let returnOrigin = 0,
  returnMark = null,
  returnField = 0,
  returnExact = false
const originsOf = (d) => new Set(d.lines.map((l) => l.sourceDoc || d.origin).filter(Boolean))
const originLine = (d, l, src, i) => l.p === i && (l.sourceDoc || d.origin) === src
const sourcePart = (d, src, i) => d.lines.find((l) => originLine(d, l, src, i))
function returnFree(d, src, i) {
  const base = findDoc(src)
  const available = returnLimit(
    base,
    base?.lines.find((l) => l.p === i),
  )
  if (d.k !== 'vendor') return available
  const others = d.lines
    .filter((l) => l.p === i && (l.sourceDoc || d.origin) !== src)
    .reduce((s, l) => s + l.q, 0)
  return Math.max(0, Math.min(available, roundQty(stock(product(i), d.wh) - others)))
}
function poolEntries() {
  const rows = [],
    taken = new Map(),
    reserved = new Map()
  // Одно суммирование по журналу на весь список, включая ещё не проведённые строки.
  for (const entry of [...db.docs, doc]) {
    if (entry.cancel || !sourceKind(entry.k)) continue
    for (const line of entry.lines) {
      const key = (line.sourceDoc || entry.origin) + ':' + line.p
      taken.set(key, (taken.get(key) || 0) + line.q)
      if (entry === doc) reserved.set(line.p, (reserved.get(line.p) || 0) + line.q)
    }
  }
  for (const base of db.docs) {
    if (
      base.wh !== doc.wh ||
      base.k !== sourceKind(doc.k) ||
      !posted(base) ||
      base.opening ||
      base.date > doc.date ||
      (doc.party >= 0 && base.party !== doc.party)
    )
      continue
    for (const l of base.lines) {
      const p = product(l.p)
      if (!p || p.hidden) continue
      const limit = doc.k === 'vendor' ? stock(p, doc.wh) - (reserved.get(l.p) || 0) : Infinity
      const n = roundQty(Math.min(limit, l.q - (taken.get(base.id + ':' + l.p) || 0)))
      if (n > 0) rows.push({ base, l, p: product(l.p), available: roundQty(n), key: base.id + ':' + l.p })
    }
  }
  return rows
}
const returnFields = [
  'Во всех полях',
  'По имени',
  'По артикулу',
  'По штрихкоду',
  'По описанию',
  'По меткам',
  'По номеру',
]
function matchReturn({ base, p }) {
  const term = query.trim().toLowerCase()
  if (!term) return true
  const fields = [
    [p.name],
    [p.sku],
    codeList(p),
    [p.note, p.fit],
    String(p.tags || '').split(','),
    [docNumber(base), docNumber(base).slice(1), base.serialNo || base.id],
  ]
  return (returnField ? fields[returnField - 1] : [...fields.flat(), db.parties[base.party]?.name]).some(
    (x) => {
      const value = String(x ?? '')
        .trim()
        .toLowerCase()
      return returnExact ? value === term : value.includes(term)
    },
  )
}
function returnFilters() {
  sheet(
    'Фильтры',
    '<label class="line"><b class="grow">Точное совпадение</b><input type="checkbox" class="option" id="returnExact" ' +
      (returnExact ? 'checked' : '') +
      '></label>' +
      card(
        returnFields
          .map((x, i) => row('retField:' + i, x, '', '', i === returnField ? I('Check') : ''))
          .join(''),
      ),
  )
  $('#returnExact').onchange = (e) => {
    returnExact = e.target.checked
    drawPool()
  }
}
function drawPool() {
  const pool = poolEntries(),
    rows = pool.filter(matchReturn)
  const selected = returnMark?.size ? pool.filter((x) => returnMark.has(x.key)) : rows
  const count = volumeLabel([{ lines: selected.map((x) => ({ p: x.l.p, q: x.available })) }])
  const groups = new Map()
  for (const x of selected) {
    const rate = x.base.discount || 0
    groups.set(rate, (groups.get(rate) || 0) + x.available * x.l.price)
  }
  const totalAmount = sum([...groups], ([rate,gross])=>discountedAmount(gross,rate))
  $('#retTotals').textContent = count + ' · ' + money(totalAmount)
  $('#retList').innerHTML =
    rows
      .map(({ p, base, l, key, available }) => {
        const selected = returnMark?.has(key)
        const display = esc(p.sku || p.code) + '<br>' + esc(docNumber(base)) + ' · ' + date(base.date)
        return row(
          'retItem:' + key,
          esc(p.name),
          display,
          returnMark ? I(selected ? 'CheckSquare' : 'Square') : art(p),
          '<b>' + itemQty(p, available) + '</b><small>' + money(l.price) + '</small>',
        ).replace(
          'class="line"',
          'class="line' +
            (selected ? ' retMarked' : '') +
            '"' +
            (returnMark ? ' aria-pressed="' + !!selected + '"' : ''),
        )
      })
      .join('') ||
    empty(query ? 'Ничего не найдено' : doc.lines.length ? 'Товары добавлены' : 'Нет доступных позиций')
  if (returnMark) {
    $('.launchPlace strong').textContent = 'Выбрано ' + returnMark.size
    $('[data-a=retApply]').disabled = !returnMark.size
  }
}
function returnPool() {
  if (!doc?.returnPool || !permit(doc.k)) return restricted()
  scanMode = ''
  terminal(
    'Товар для возврата',
    icon(
      'retMulti',
      returnMark ? 'CheckCheck' : 'ListChecks',
      returnMark ? 'Выбрать все видимые' : 'Выбрать несколько',
    ) +
      '<span class="returnBag">' +
      icon('back', 'FileText', 'К документу') +
      (doc.lines.length ? '<b>' + doc.lines.length + '</b>' : '') +
      '</span>',
    '<div id="retList"></div>',
    returnMark ? fab('retApply', 'Check', 'Добавить выбранные') : '',
    '<span id="retTotals"></span>',
    '<div class="termQuery">' +
      search(returnFields[returnField]) +
      icon('docscan', 'ScanBarcode', 'Сканировать') +
      icon('retFilters', 'Filter', 'Фильтры') +
      '</div>',
    'back',
  )
  drawPool()
}
function canMixReturns(entries) {
  if (!entries.length) return false
  const first = doc.origin ? findDoc(doc.origin) : entries[0].base
  if (entries.some(({ base }) => base.party !== first.party || base.discount !== first.discount)) {
    toast('Разные контрагенты или скидки. Оформите отдельные возвраты.')
    return false
  }
  return true
}
function bindReturnBase(base) {
  if (doc.origin) return
  doc.origin = base.id
  doc.party = base.party
  doc.discount = base.discount
}
function poolAction(a, s) {
  if (!doc?.returnPool || !permit(doc.k)) return deny()
  if (a === 'retFilters') return returnFilters()
  if (a === 'retField') {
    returnField = +s
    return refresh()
  }
  const pool = poolEntries()
  if (a === 'retMulti') {
    if (!returnMark) {
      returnMark = new Set()
      return refresh()
    }
    const visible = pool.filter(matchReturn)
    const all = visible.every((x) => returnMark.has(x.key))
    visible.forEach((x) => (all ? returnMark.delete(x.key) : returnMark.add(x.key)))
    return drawPool()
  }
  if (a === 'retApply') {
    const picked = pool.filter((x) => returnMark?.has(x.key))
    if (!canMixReturns(picked)) return
    const lines = structuredClone(doc.lines)
    for (const { base, l, available } of picked) {
      const old = sourcePart(doc, base.id, l.p)
      if (available > returnFree(doc, base.id, l.p) - (old?.q || 0) + 1e-6) {
        doc.lines = lines
        return toast('Суммарное количество превышает остаток на складе')
      }
      if (old) old.q = roundQty(old.q + available)
      else
        doc.lines.push({
          p: l.p,
          sourceDoc: base.id,
          q: available,
          price: l.price,
          buy: product(l.p).buy,
          changedAt: new Date().toISOString(),
          ...documentLineFields(base, l, doc.k),
        })
    }
    bindReturnBase(picked[0].base)
    returnMark = null
    return refresh()
  }
  const entry = pool.find((x) => x.key === s)
  if (!entry) return toast('Товар уже добавлен или недоступен')
  if (returnMark) {
    if (returnMark.has(s)) returnMark.delete(s)
    else returnMark.add(s)
    return drawPool()
  }
  if (!canMixReturns([entry])) return
  addLine(entry.p.id, entry.base.id)
}
function scanReturn(p) {
  const entries = poolEntries().filter((x) => x.p.id === p.id)
  if (!entries.length) return toast('Этой позиции нет среди доступных для возврата')
  if (entries.length === 1) return poolAction('retItem', entries[0].key)
  sheet(
    'Исходный документ',
    card(
      entries
        .map((x) =>
          row('retItem:' + x.key, esc(docLabel(x.base)), date(x.base), 'FileText', itemQty(p, x.available)),
        )
        .join(''),
    ),
  )
}
function removeEditorLine(index) {
  if (index < 0 || !doc.lines[index]) return
  const [removed] = doc.lines.splice(index, 1)
  if (doc.returnPool) {
    doc.origin = doc.lines[0]?.sourceDoc
    if (!doc.origin) doc.discount = 0
  }
  refresh()
  if (removed) toast('Убрано · ' + product(removed.p).name)
}
function swipeEditorRow(i, html) {
  return (
    '<div class="gesture rateSwipe" data-editor-line="' +
    i +
    '"><div class="behind" inert>' +
    icon('removeRow:' + i, 'Trash2', 'Убрать из документа') +
    '</div><div class="face">' +
    html +
    '</div></div>'
  )
}

function returnSummaryLines(d) {
  if (!d.returnPool) return d.lines
  const grouped = new Map()
  for (const l of d.lines) grouped.set(l.p, roundQty((grouped.get(l.p) || 0) + l.q))
  return [...grouped].map(([p, q]) => ({ p, q }))
}
