// Во время жеста перемещается строка, а не переключатель. Отмена возвращает исходный порядок.
function bindRowSort(list, selector, changed, scroller = list) {
  const rows = () => Array.from(list.querySelectorAll(selector))
  let drag,
    frame = 0
  function move(row, to) {
    const order = rows(),
      from = order.indexOf(row)
    if (!order[to] || to === from) return
    if (to < from) order[to].before(row)
    else order[to].after(row)
  }
  list.addEventListener('keydown', (e) => {
    if (!e.target.matches('.plGrip')) return
    const row = e.target.closest(selector),
      i = rows().indexOf(row)
    const to = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: rows().length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    move(row, to)
    e.target.focus({ preventScroll: true })
    row.scrollIntoView({ block: 'nearest' })
    changed(row, rows())
  })
  function place() {
    if (!drag) return
    const { row, offset, y, slots } = drag
    const top = y - offset + scroller.scrollTop
    let to = drag.index
    while (to > 0 && top < (slots[to] + slots[to - 1]) / 2) to--
    while (to + 1 < slots.length && top > (slots[to] + slots[to + 1]) / 2) to++
    if (to !== drag.index) {
      move(row, to)
      drag.index = to
    }
    const dy = Math.min(slots.at(-1), Math.max(slots[0], top)) - slots[to]
    row.style.transform = 'translate3d(0,' + dy + 'px,0)'
  }
  function run() {
    if (!drag || !list.isConnected) return
    const box = scroller.getBoundingClientRect(),
      y = drag.y
    const step = y < box.top + 30 ? -7 : y > box.bottom - 30 ? 7 : 0
    const old = scroller.scrollTop
    if (step) scroller.scrollTop += step
    place()
    frame = old !== scroller.scrollTop ? requestAnimationFrame(run) : 0
  }
  list.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.plGrip')
    if (!grip || drag || e.button !== 0 || !e.isPrimary) return
    e.preventDefault()
    // Снимаем координаты один раз. В кадре жеста не читаем геометрию строк после перемещения DOM.
    const row = grip.closest(selector),
      order = rows(),
      original = order.indexOf(row)
    const boxes = order.map((el) => el.getBoundingClientRect())
    const held = boxes[original]
    const scroll = scroller.scrollTop
    const slots = boxes.map((r, i) => (i > original ? r.bottom - held.height : r.top) + scroll)
    drag = {
      row,
      original,
      index: original,
      slots,
      id: e.pointerId,
      offset: e.clientY - held.top,
      y: e.clientY,
    }
    list.setPointerCapture(e.pointerId)
    row.classList.add('plHeld')
  })
  list.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return
    drag.y = e.clientY
    if (!frame) frame = requestAnimationFrame(run)
  })
  function finish(e) {
    if (!drag || e.pointerId !== drag.id) return
    cancelAnimationFrame(frame)
    frame = 0
    const { row, original } = drag
    if (e.type === 'pointerup') {
      drag.y = e.clientY
      place()
    } else move(row, original)
    row.style.transform = ''
    row.classList.remove('plHeld')
    drag = null
    changed(row, rows())
  }
  for (const evt of ['pointerup', 'pointercancel', 'lostpointercapture']) list.addEventListener(evt, finish)
}
