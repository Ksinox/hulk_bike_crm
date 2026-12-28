// Источник вложенных строк — документы подготовки, привязанные при выпуске.
// Их движения уже вошли в учёт. Просмотр исключает повторное суммирование.
function kitInputs(d, p) {
  return (d.prepared || [])
    .map(findDoc)
    .filter(
      (x) => x?.k === 'kit' && x.wh === d.wh && x.id < d.id && x.lines.some((l) => l.output && l.p === p),
    )
}
function kitDescendant(root, target) {
  if (root?.k !== 'kit' || !permit('kit')) return false
  const queue = [root],
    visited = new Set()
  while (queue.length) {
    const parent = queue.pop()
    if (visited.has(parent.id)) continue
    visited.add(parent.id)
    for (const l of parent.lines)
      if (!l.output) {
        for (const child of kitInputs(parent, l.p)) {
          if (child.id === target) return true
          queue.push(child)
        }
      }
  }
  return false
}
function kitUnitText(l) {
  const basis = lineBasis(l)
  const each = basis / (100 * l.q)
  const rounded = minor(round(each) * l.q) !== basis
  return (rounded ? '≈ ' : '') + money(each)
}
function kitReceiptRows(d, path, nested = false) {
  return d.lines
    .map((l, i) => {
      if (nested && l.output) return ''
      const p = product(l.p)
      const hasChildren = !l.output && kitInputs(d, l.p).length
      const key = path + '-' + i
      const status =
        nested && !d.cancel
          ? 'В составе'
          : d.cancel
            ? l.output
              ? 'Выпуск отменён'
              : 'Списание отменено'
            : l.output
              ? 'Собрано'
              : 'Списано'
      const hint = [
        status,
        setting('cat', false) && folderPath(p.cat),
        setting('code') && p.code,
        setting('note') && p.note,
      ]
        .filter(Boolean)
        .map(esc)
        .join(' · ')
      const detail =
        hint +
        lineFieldText(d, l) +
        (modifiedDate(l) ? '<span class="changedAt">Изм. ' + modifiedDate(l) + '</span>' : '')
      const right =
        '<b>' +
        itemQty(p, l.q) +
        '</b>' +
        (l.output
          ? ''
          : '<small class="kitPrice">× ' +
            kitUnitText(l) +
            '</small><strong class="kitTotal">' +
            money(lineBasis(l) / 100) +
            '</strong>')
      if (!hasChildren) return row('', esc(p.name), detail, art(p), right)
      return (
        '<div class="kitPart"><button type="button" class="line" data-a="expandKit:' +
        key +
        '" aria-expanded="false" aria-controls="parts-' +
        key +
        '">' +
        art(p) +
        '<div class="grow"><b>' +
        esc(p.name) +
        '</b><small>' +
        detail +
        '</small><span class="kitToggle">Состав</span></div>' +
        '<div class="end">' +
        right +
        '</div>' +
        I('ChevronDown', 18) +
        '</button><div class="kitParts" id="parts-' +
        key +
        '" hidden></div></div>'
      )
    })
    .join('')
}
function expandKit(key) {
  if (route !== 'doc' || !permit('kit') || !/^\d+(?:-\d+)+$/.test(key)) return deny()
  const parts = key.split('-').map(Number)
  let d = findDoc(id)
  if (d?.k !== 'kit' || d.id !== parts.shift()) return deny()
  const box = $('#parts-' + key)
  const button = box?.previousElementSibling
  if (!button) return
  $('#toast').textContent = ''
  if (box.hidden) {
    const path = []
    let inputs
    while (parts.length) {
      const l = d.lines[parts.shift()]
      if (!l || l.output) return deny()
      inputs = kitInputs(d, l.p)
      path.push(product(l.p).name)
      if (!parts.length) break
      const nextId = parts.shift()
      d = inputs.find((x) => x.id === nextId)
      if (!d) return deny()
    }
    box.innerHTML = inputs
      .map((x) => {
        const output = x.lines.find((l) => l.output)
        const label =
          (x.cancel ? 'Отменена' : 'Сборка') +
          ' ' +
          esc(docNumber(x)) +
          ' · ' +
          itemQty(product(output.p), output.q)
        const caption =
          (path.length > 1 ? '<b>' + esc(path.join(' › ')) + '</b>' : '') +
          btn('kitLinked:' + x.id, label + I('ChevronRight', 15), '', 'kitSourceLink')
        return '<div class="kitSource">' + caption + '</div>' + kitReceiptRows(x, key + '-' + x.id, true)
      })
      .join('')
  }
  box.hidden = !box.hidden
  button.setAttribute('aria-expanded', String(!box.hidden))
  button.querySelector('.kitToggle').textContent = box.hidden ? 'Состав' : 'Свернуть'
  if (box.hidden) box.replaceChildren()
}
