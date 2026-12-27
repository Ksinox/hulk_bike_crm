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
    const { row, offset, y } = drag
    const box = list.getBoundingClientRect()
    row.style.transform = ''
    const h = row.offsetHeight
    const top = Math.max(box.top, Math.min(box.bottom - h, y - offset))
    const center = top + h / 2
    const others = rows().filter((x) => x !== row)
    const to = others.filter((el) => {
      const r = el.getBoundingClientRect()
      return center > r.top + r.height / 2
    }).length
    move(row, to)
    row.style.transform = 'translateY(' + (top - row.getBoundingClientRect().top) + 'px)'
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
    const row = grip.closest(selector)
    drag = {
      row,
      original: rows().indexOf(row),
      id: e.pointerId,
      offset: e.clientY - row.getBoundingClientRect().top,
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
