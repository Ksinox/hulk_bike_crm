// Проводить можно только остаток по строке исходного документа.
const sourceKind = (k) => (k === 'back' ? 'sale' : k === 'vendor' ? 'inc' : '')
function returnLimit(base, l) {
  if (!base || !l || base.cancel || base.opening) return 0
  const p = product(l.p)
  if (!p || p.hidden) return 0
  return Math.max(0, Math.min(remaining(base, l), base.k === 'inc' ? stock(p, base.wh) : Infinity))
}
function sourceRow(d, i) {
  return returnOrigin && findDoc(returnOrigin)?.lines.find((l) => l.p === i)
}
function sourceLimit(d, i) {
  return returnFree(d, returnOrigin, i)
}
function startReturn(d) {
  if (!d || !posted(d) || d.opening || !['inc', 'sale'].includes(d.k)) return deny()
  const k = d.k === 'sale' ? 'back' : 'vendor'
  if (!permit(k)) return deny()
  if (!d.lines.some((l) => returnLimit(d, l) > 0))
    return toast(
      d.lines.some((l) => remaining(d, l) > 0)
        ? 'Нет доступного остатка на складе'
        : 'Все позиции уже возвращены',
    )
  if (!sourceWarehouse(d)) return
  newDoc(k)
  Object.assign(doc, {
    origin: d.id,
    party: d.party,
    discount: d.discount,
    note: 'По документу ' + docNumber(d),
  })
  go('returnItems')
}
function returnSources() {
  const k = id === 1 ? 'back' : 'vendor'
  if (!permit(k)) return restricted()
  terminal(
    types[k][0],
    '',
    '<div id="returnMatches"></div>',
    btn('directReturn:' + k, 'Без исходного документа', 'FileText', 'btn white'),
    '',
    '<div class="pad">' + search('Номер или контрагент') + '</div>',
    'back',
  )
  drawReturnRows()
}
function returnItems() {
  if (!doc?.origin || !permit(doc.k)) return restricted()
  const base = findDoc(doc.origin)
  if (!base || base.cancel) return restricted()
  scanMode = ''
  terminal(
    'Товары для возврата',
    icon('docscan', 'ScanBarcode', 'Сканировать в документ'),
    '<div id="returnMatches"></div>',
    doc.lines.length ? btn('back', 'К документу', 'Check', 'btn primary') : '',
    '<span class="docVolumes">' +
      (doc.lines.length ? doc.lines.length + ' поз. · <b>' + money(total(doc)) + '</b>' : 'Выберите товары') +
      '</span>',
    '<div class="pad stack">' +
      headline(esc(docLabel(base)), goLink('returnAll', 'Выбрать всё')) +
      search() +
      '</div>',
    'back',
  )
  drawReturnRows()
}
function drawReturnRows() {
  const matches = (values) => values.join(' ').toLowerCase().includes(query.trim().toLowerCase())
  const productTerms = (p) => [p.name, p.sku, p.code, p.alt]
  if (route === 'returnSources') {
    const k = sourceKind(id === 1 ? 'back' : 'vendor')
    const docs = myDocs().filter(
      (d) =>
        d.k === k &&
        posted(d) &&
        !d.opening &&
        d.lines.some((l) => returnLimit(d, l) > 0) &&
        matches([
          docLabel(d),
          db.parties[d.party]?.name,
          date(d.date),
          ...d.lines.flatMap((l) => productTerms(product(l.p))),
        ]),
    )
    $('#returnMatches').innerHTML =
      '<div class="pad">' +
      block(
        'Исходный документ',
        card(
          docs
            .map((d) =>
              row(
                'returnFrom:' + d.id,
                esc(docLabel(d)),
                esc([date(d.date), db.parties[d.party]?.name, db.places[d.wh]].filter(Boolean).join(' · ')),
                'FileText',
                money(d.total),
              ),
            )
            .join('') || noRows(),
        ),
      ) +
      '</div>'
    return
  }
  const base = findDoc(doc.origin)
  const rows = base.lines
    .map((l) => {
      const p = product(l.p),
        available = returnLimit(base, l)
      if (!available || !matches(productTerms(p))) return ''
      const selected = doc.lines.find((x) => x.p === l.p)
      return row(
        'line:' + l.p,
        esc(p.name),
        'Доступно ' + itemQty(p, available) + ' · ' + money(l.price),
        art(p),
        selected ? chip(itemQty(p, selected.q), 'good') : I('Plus'),
      )
    })
    .join('')
  $('[data-a=returnAll]').hidden = !!query.trim() || !rows
  $('#returnMatches').innerHTML = card(rows || noRows())
}
function allReturnLines() {
  if (route !== 'returnItems' || !doc?.origin || !permit(doc.k)) return deny()
  const base = findDoc(doc.origin)
  doc.lines = base.lines.flatMap((l) => {
    const q = returnLimit(base, l)
    if (!q) return []
    const fields = doc.lines.find((x) => x.p === l.p)
    return [
      {
        p: l.p,
        q,
        price: l.price,
        buy: product(l.p).buy,
        changedAt: new Date().toISOString(),
        ...(fields ? documentLineFields(doc, fields) : documentLineFields(base, l, doc.k)),
      },
    ]
  })
  refresh()
}
function returnLinks(d) {
  if (!admin() || !cashVisible(d.k)) return ''
  const docs = d.origin
    ? [...originsOf(d)].map(findDoc).filter(Boolean)
    : db.docs.filter((x) => !x.cancel && originsOf(x).has(d.id))
  if (!docs.length) return ''
  return block(
    d.origin ? (docs.length === 1 ? 'Исходный документ' : 'Исходные документы') : 'Возвраты',
    card(
      docs
        .map((x) => row('doc:' + x.id, esc(docLabel(x)), date(x.date), 'FileText', money(x.total)))
        .join(''),
    ),
  )
}
