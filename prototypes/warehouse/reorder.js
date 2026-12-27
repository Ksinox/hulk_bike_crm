// Во время жеста перемещается строка, а не переключатель. Отмена возвращает исходный порядок.
function bindRowSort(list, selector, changed, scroller = list, gripSelector = '.plGrip') {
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
    if (drag || !e.target.matches(gripSelector)) return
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
    if (!drag?.moved) return
    const { row, offset, y, slots } = drag
    const top = y - offset + scroller.scrollTop
    let to = drag.index
    while (to > 0 && top < (slots[to] + slots[to - 1]) / 2) to--
    while (to + 1 < slots.length && top > (slots[to] + slots[to + 1]) / 2) to++
    if (to !== drag.index) {
      // При перетаскивании DOM не меняется до отпускания пальца.
      const { original, order, shifts } = drag
      for (let i = Math.min(to, drag.index); i <= Math.max(to, drag.index); i++) {
        if (i === original) continue
        const shifted = i < original ? i >= to : i <= to
        order[i].style.transform = shifted ? 'translate3d(0,' + shifts[i] + 'px,0)' : ''
      }
      drag.index = to
    }
    const dy = Math.min(slots.at(-1), Math.max(slots[0], top)) - slots[to]
    row.style.transform = 'translate3d(0,' + dy + 'px,0)'
  }
  function run(now) {
    if (!drag || !list.isConnected) return
    const { box, y } = drag
    // Скорость зависит от близости края. После паузы не догоняем пропущенные кадры.
    const edge = Math.min(56, box.height / 4) || 1
    const pressure = Math.min(
      1,
      Math.max(-1, (Math.max(0, y - box.bottom + edge) - Math.max(0, box.top + edge - y)) / edge),
    )
    const old = scroller.scrollTop
    const elapsed = Math.min(32, Math.max(1, now - drag.last))
    const delta = pressure ? Math.sign(pressure) * Math.max(1, Math.round(elapsed * pressure ** 2 * 0.42)) : 0
    const next = Math.max(0, Math.min(drag.maxScroll, old + delta))
    drag.last = now
    if (old !== next) scroller.scrollTop = next
    place()
    frame = old !== scroller.scrollTop ? requestAnimationFrame(run) : 0
  }
  list.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest(gripSelector)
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
    const shifts = boxes.map((r, i) =>
      i === original
        ? 0
        : i < original
          ? held.height + boxes[i + 1].top - r.bottom
          : -held.height + boxes[i - 1].bottom - r.top,
    )
    drag = {
      order,
      shifts,
      grip,
      start: e.clientY,
      last: performance.now(),
      maxScroll: Math.max(0, scroller.scrollHeight - scroller.clientHeight),
      box: scroller.getBoundingClientRect(),
      row,
      original,
      index: original,
      slots,
      id: e.pointerId,
      offset: e.clientY - held.top,
      y: e.clientY,
    }
    grip.setPointerCapture(e.pointerId)
  })
  list.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return
    if (!drag.moved) {
      if (Math.abs(e.clientY - drag.start) < 4) return
      drag.moved = true
      drag.row.classList.add('plHeld')
      scroller.classList.add('isReordering')
    }
    drag.y = e.clientY
    if (!frame) frame = requestAnimationFrame(run)
  })
  function finish(e) {
    if (!drag || e.pointerId !== drag.id) return
    cancelAnimationFrame(frame)
    frame = 0
    const { row, original, order, grip, moved } = drag
    if (!moved) {
      drag = null
      return
    }
    if (e.type === 'pointerup') {
      drag.y = e.clientY
      place()
      if (drag.index !== original) move(row, drag.index)
      const block = (ev) => {
        if (ev.detail) {
          ev.preventDefault()
          ev.stopImmediatePropagation()
        }
      }
      grip.addEventListener('click', block, true)
      setTimeout(() => grip.removeEventListener('click', block, true), 240)
    }
    for (const el of order) el.style.transform = ''
    row.classList.remove('plHeld')
    scroller.classList.remove('isReordering')
    const applied = e.type === 'pointerup' && original !== drag.index
    drag = null
    if (applied) changed(row, rows())
  }
  for (const evt of ['pointerup', 'pointercancel', 'lostpointercapture']) list.addEventListener(evt, finish)
}
