// Нулевой факт для пропущенных при пересчёте строк задаётся только по явному выбору.
let missingPicked = new Set()
function missingRows() {
  const counted = new Set(doc.lines.map((l) => l.p))
  return active()
    .filter((p) => !counted.has(p.id))
    .sort((a, b) => compareFields(a, b, 'missing'))
}
function inventoryMissing() {
  if (!doc || doc.k !== 'count' || !permit('count') || doc.wh !== db.wh) return restricted()
  const items = missingRows()
  const lines = items
    .map((p) => {
      const selected = missingPicked.has(p.id)
      return row(
        'invPick:' + p.id,
        esc(p.name),
        esc(p.sku || p.code),
        art(p),
        '<b>' + itemQty(p) + '</b>',
      ).replace(
        'class="line"',
        'class="line' + (selected ? ' retMarked' : '') + '" aria-pressed="' + selected + '"',
      )
    })
    .join('')
  terminal(
    'Отсутствующие товары',
    icon('invAll', 'CheckCheck', missingPicked.size === items.length ? 'Снять выбор' : 'Выбрать всё') +
      icon('sortList', 'ArrowDownAZ', 'Сортировка'),
    '<div id="unseenItems">' + (lines || empty('Все товары уже в документе')) + '</div>',
    btn('invAppend', '', 'Plus', 'btn primary full'),
    '',
    '',
    'back',
  )
  syncMissingActions(items.length)
}
function syncMissingActions(count) {
  const submit = $('main [data-a=invAppend]')
  submit.disabled = !missingPicked.size
  submit.innerHTML =
    I('Plus') +
    (missingPicked.size
      ? 'Добавить с нулевым остатком (' + missingPicked.size + ')'
      : 'Добавить в инвентаризацию')
  const all = $('main [data-a=invAll]')
  all.disabled = !count
  all.title = missingPicked.size === count ? 'Снять выбор' : 'Выбрать всё'
  all.setAttribute('aria-label', all.title)
}
function inventoryCheck(a, n) {
  if (doc?.k !== 'count' || !permit('count') || doc.wh !== db.wh) return deny()
  if (a === 'invMissing') {
    if (pref['missingSkip' + role]) {
      missingPicked = new Set()
      return go('missing')
    }
    return sheet(
      'Отсутствующие товары',
      '<p>В списке будут товары, которые ещё не пересчитали. Если товара на полке нет, отметьте его. В документе у него будет 0.</p>' +
        '<label class="line"><b class="grow">Больше не показывать</b><input class="option" type="checkbox" id="invSkip"></label>' +
        primary('invOpen', 'Показать товары', 'ArrowRight'),
    )
  }
  if (a === 'invOpen') {
    if ($('#invSkip')?.checked) {
      pref['missingSkip' + role] = true
      save()
    }
    missingPicked = new Set()
    return go('missing')
  }
  if (route !== 'missing') return deny()
  const items = missingRows()
  if (a === 'invPick') {
    if (!items.some((x) => x.id === n)) return
    if (missingPicked.has(n)) missingPicked.delete(n)
    else missingPicked.add(n)
    const line = $('[data-a="invPick:' + n + '"]')
    line.classList.toggle('retMarked', missingPicked.has(n))
    line.setAttribute('aria-pressed', String(missingPicked.has(n)))
    syncMissingActions(items.length)
    return
  }
  if (a === 'invAll') {
    missingPicked = new Set(missingPicked.size === items.length ? [] : items.map((x) => x.id))
    return refresh()
  }
  if (a !== 'invAppend' || !missingPicked.size) return
  for (const p of items)
    if (missingPicked.has(p.id))
      doc.lines.push({
        p: p.id,
        before: stock(p),
        q: 0,
        price: 0,
        buy: p.buy,
        changedAt: new Date().toISOString(),
      })
  missingPicked.clear()
  back()
}
