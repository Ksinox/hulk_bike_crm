// Себестоимость выпуска. Учёт в копейках, по каждой позиции и складу отдельно.
// Вручную введённая закупка остаётся ценой товара и не заменяет оценку готовых комплектов.
const stockKey = (p, w) => w + ':' + p.id
const minor = (v) => Math.round((v + Number.EPSILON) * 100)
const stockValue = (p, w) => db.valuation?.[stockKey(p, w)] ?? minor(stock(p, w) * p.buy)
function costOnHand(p) {
  return (aggregate() ? db.places.reduce((t, _, w) => t + stockValue(p, w), 0) : stockValue(p, db.wh)) / 100
}
function costOf(p, w, q) {
  const have = stock(p, w)
  if(have>0 && q>have) return stockValue(p,w)+minor(roundQty(q-have)*p.buy)
  return have > 0 && q <= have ? Math.round((stockValue(p, w) * q) / have) : minor(q * p.buy)
}
const lineBasis = (l) => l.basis ?? minor(l.q * l.buy)
const lotTotal = (d) => d.lines.filter((l) => !l.output).reduce((t, l) => t + lineBasis(l), 0)
function costSummary(d) {
  if (!canCost() || d.k !== 'kit' || !d.lines[0]?.output) return ''
  const count = d.lines[0].q,
    total = lotTotal(d) / 100
  return bill([
    ['Себестоимость комплекта', money(total / count)],
    ['Весь выпуск · ' + num(count) + ' компл.', money(total)],
  ])
}
function linkedCost(d) {
  if (!posted(d)) return null
  const touches = (op, p, w) =>
    (op.wh === w || (op.k === 'move' && op.to === w)) && op.lines.some((l) => l.p === p)
  return db.docs.find(
    (x) =>
      x.id > d.id &&
      posted(x) &&
      (d.costLog?.some((r) => touches(x, r.p, r.w)) || x.costLog?.some((r) => touches(d, r.p, r.w))),
  )
}
function applyBasis(d, sign) {
  if (order(d.k)) return true
  if (sign < 0) {
    if (linkedCost(d)) return false
    for (const entry of d.costLog || []) {
      const key = stockKey(product(entry.p), entry.w)
      if (entry.before == null) delete db.valuation[key]
      else db.valuation[key] = entry.before
    }
    return true
  }
  const changes = []
  const add = (p, w, value) => {
    const key = stockKey(p, w)
    const existing = changes.find(x=>x.p===p.id&&x.w===w)
    if (existing){existing.after+=value;return}
    changes.push({ w, p: p.id, before: db.valuation?.[key] ?? null, after: stockValue(p, w) + value })
  }
  const wh = d.wh
  for (const l of d.lines) {
    if (d.k === 'kit' && l.output) continue
    const p = product(l.p),
      delta = lineDelta(d, l)
    const ref=l.sourceDoc || d.origin
    const source = d.k === 'back' && ref ? findDoc(ref)?.lines.find((x) => x.p === l.p) : null
    let amount = costOf(p, wh, Math.abs(delta))
    if(d.k==='vendor' && d.returnPool){
      const previousQty=d.lines.slice(0,d.lines.indexOf(l)).filter(x=>x.p===l.p).reduce((s,x)=>s+x.q,0)
      amount=costOf(p,wh,roundQty(previousQty+l.q))-costOf(p,wh,roundQty(previousQty))
    }
    if (d.k === 'inc') amount = minor(l.q * l.price * (1 - (d.discount || 0) / 100))
    if (source) {
      const previous = db.docs
        .filter(posted).map(x=>sourcePart(x,ref,l.p)).filter(Boolean)
      const already = previous.reduce((t, x) => t + lineBasis(x), 0)
      const remain = roundQty(source.q - previous.reduce((t, x) => t + x.q, 0))
      if (remain <= 0 || l.q > remain) return false
      amount = Math.round(((lineBasis(source) - already) * l.q) / remain)
    }
    l.basis = amount
    if (l.q > 0) l.buy = amount / (100 * l.q)
    const tracked = db.valuation?.[stockKey(p, wh)] != null || (d.k==='sale'&&stock(p,wh)<l.q)
    if ((tracked || d.k === 'inc' || source) && delta) add(p, wh, Math.sign(delta) * amount)
    if (d.k === 'move' && (tracked || db.valuation?.[stockKey(p, d.to)] != null)) add(p, d.to, amount)
  }
  if (d.k === 'kit') {
    const output = d.lines[0]
    output.basis = lotTotal(d)
    output.buy = output.basis / (100 * output.q)
    add(product(output.p), wh, output.basis)
  }
  for (const x of changes) {
    if(!Number.isSafeInteger(x.after))return false
    const delta=roundQty(d.lines.filter(l=>l.p===x.p).reduce((a,l)=>a+lineDelta(d,l),0))
    if(!closeStockGap(x, x.w===wh?delta:-delta)) return false
  }
  if (changes.length) {
    db.valuation ??= {}
    for (const x of changes) db.valuation[stockKey(product(x.p), x.w)] = x.after
    d.costLog = changes
  }
  return true
}
function kitCostCard(d) {
  if (!canCost() || !canEdit()) return deny()
  sheet(
    'Себестоимость выпуска',
    kitHeading(product(d.lines[0].p), d.wh) +
      card(
        d.lines
          .slice(1)
          .map((l) => {
            const p = product(l.p)
            return row(
              '',
              esc(p.name),
              itemQty(p, l.q) + ' × ' + kitUnitText(l),
              art(p),
              money(lineBasis(l) / 100),
            )
          })
          .join(''),
      ) +
      costSummary(d) +
      primary('shut', 'Готово', 'Check'),
  )
}
