// Настройки применяем одним действием. Пробное сканирование не вызывает scanned().
const lessonFields = {
  name: 'Наименование',
  tags: 'Метки',
  code: 'Штрихкод',
  note: 'Описание',
  unit: 'Единица измерения',
  photo: 'Фото',
}
let lesson, coach
function startLesson(firstRun = false) {
  if (!dir()) return deny()
  shut()
  const draft = Object.fromEntries(
    Object.keys(lessonFields).map((k) => [
      k,
      k === 'name' || (pref['show_' + k] ?? (k !== 'unit' || !!pref.trained)),
    ]),
  )
  lesson = {
    firstRun,
    draft,
    digits: pref.qtyDigits ?? (db.log.length ? 3 : 0),
    mode: selectedScan('mode')[0],
    layout: pref.catalog2mode ?? (pref.grid ? 2 : 0),
    size: pref.catalog2mode || 1,
    step: 0,
  }
  go('lesson')
}
function lessonPreview() {
  const cards = lesson.layout > 0
  return (
    '<div class="lessonChoice">' +
    ['Таблица', 'Карточки']
      .map(
        (t, j) =>
          '<button type="button" aria-pressed="' +
          (+cards === j) +
          '" data-a="lessonLayout:' +
          j +
          '">' +
          t +
          '</button>',
      )
      .join('') +
    '</div>' +
    (cards
      ? '<select id="lessonSize" aria-label="Размер карточек">' +
        ['маленькие', 'средние', 'большие']
          .map(
            (v, i) =>
              '<option value="' +
              (i + 1) +
              '" ' +
              (lesson.size === i + 1 ? 'selected' : '') +
              '>Карточки (' +
              v +
              ')</option>',
          )
          .join('') +
        '</select>'
      : '') +
    '<div class="lessonSample ' +
    (cards ? 'asTiles previewSize' + lesson.size : '') +
    '">' +
    seed()
      .items.slice(0, cards ? [0, 6, 4, 2][lesson.size] : 6)
      .map(
        (p) =>
          '<div>' +
          (lesson.draft.photo ? art(p) : '') +
          '<span><b>' +
          esc(p.name) +
          '</b>' +
          (lesson.draft.code ? '<small>' + I('Barcode', 14) + esc(p.code || p.sku) + '</small>' : '') +
          '</span><strong>' +
          num(p.stock[0]) +
          (lesson.draft.unit ? ' ' + esc(p.unit) : '') +
          '</strong></div>',
      )
      .join('') +
    '</div>'
  )
}
function lessonBody() {
  switch (lesson.step) {
    case 0:
      return '<div class="lessonBox" aria-hidden="true"><svg viewBox="0 0 220 234" fill="white"><path fill-rule="evenodd" d="M37 121l73-15 73 15-73 17zm19 1 54 11 54-11-54-10z"/><path d="M37 121 8 151l72 19 30-32 30 32 72-19-29-30-73 17zM34 164l48 13 24-27v81l-72-16zM186 164l-48 13-24-27v81l72-16z"/><path stroke="#2455d6" stroke-width="3" d="M126 194v25m5-26v24m7-25v24m4-25v24m7-26v24m4-25v24m7-26v25m6-26v24m6-25v24"/><g fill="#ffc442"><circle cx="137" cy="33" r="29"/><circle cx="70" cy="76" r="24"/><circle cx="136" cy="108" r="16"/></g><path stroke="#fff" stroke-width="8" d="M137 16v34m-17-17h34M56 70h28M56 82h28m42 26h20"/></svg></div><h1>Добро пожаловать!</h1><p>Настроим склад для работы с товарами.</p><p>Позже всё можно изменить в настройках.</p>'
    case 1:
      return (
        I('ClipboardList', 70) +
        '<h1>Какие поля нужны в карточке товара?</h1><div class="lessonFields">' +
        Object.entries(lessonFields)
          .map(
            ([k, t]) =>
              '<label>' +
              t +
              '<input type="checkbox" role="switch" data-field="' +
              k +
              '" ' +
              (lesson.draft[k] ? 'checked' : '') +
              (k === 'name' ? ' disabled' : '') +
              '></label>',
          )
          .join('') +
        '<label>Знаков после запятой в количестве<select id="lessonDigits">' +
        Array.from({ length: 11 }, (_, i) => i)
          .map((d) => '<option ' + (d === lesson.digits ? 'selected' : '') + '>' + d + '</option>')
          .join('') +
        '</select></label></div>'
      )
    case 2:
      return '<h1>Как показывать товары?</h1><div id="lessonLayout">' + lessonPreview() + '</div>'
    case 3:
      return (
        I('FileSpreadsheet', 84) +
        '<h1>Загрузка товаров из Excel</h1><div class="lessonExcel"><p><b>С остатками</b>Откройте «Новый приход» и загрузите файл с количеством. Остатки изменятся после проведения документа.</p><p><b>Без остатков</b>В разделе «Товары» загрузите только карточки. Количество останется прежним.</p><p><b>Выбор столбцов</b>Откройте «Настройки» → «Загрузка и выгрузка в Excel».</p></div>'
      )
    case 4:
      return (
        I('Barcode', 90) +
        '<h1>Как будете сканировать штрихкоды?</h1><p>Выберите сканер и проверьте его на любой коробке.</p><select id="lessonScanner" aria-label="Сканер">' +
        scanOptions.mode[1]
          .map(
            ([v, t]) =>
              '<option value="' +
              esc(v) +
              '" ' +
              (lesson.mode === v ? 'selected' : '') +
              '>' +
              esc(t) +
              '</option>',
          )
          .join('') +
        '</select>' +
        btn('lessonTry', 'Проверить сканер', 'ScanBarcode', 'lessonTry') +
        '<div id="lessonTest" role="status"></div>'
      )
  }
}
function drawLesson() {
  const step = lesson.step
  $('main').innerHTML =
    '<section class="lesson" aria-label="Настройка склада"><div class="lessonScroll"><div class="lessonStep step' +
    step +
    '">' +
    lessonBody() +
    '</div></div><footer>' +
    (step ? btn('lessonBack', '', 'ArrowLeft', 'lessonPrev', 'Назад') : '<span></span>') +
    '<div class="lessonDots" role="img" aria-label="Шаг ' +
    (step + 1) +
    ' из 5">' +
    Array.from({ length: 5 }, (_, i) => '<i class="' + (i === step ? 'current' : '') + '"></i>').join('') +
    '</div>' +
    btn(
      'lessonNext',
      step === 4 ? '<span>Готово</span>' : '',
      step === 4 ? 'Check' : 'ArrowRight',
      'lessonNext',
      step === 4 ? 'Готово' : 'Далее',
    ) +
    '</footer></section>'
  const el = $('.lessonScroll')
  el.onchange = ({ target: t }) => {
    if (t.dataset.field) lesson.draft[t.dataset.field] = t.checked
    if (t.id === 'lessonDigits') lesson.digits = Number(t.value)
    if (t.id === 'lessonSize') {
      lesson.layout = lesson.size = Number(t.value)
      $('#lessonLayout').innerHTML = lessonPreview()
      $('#lessonSize').focus({ preventScroll: true })
    }
    if (t.id === 'lessonScanner') {
      lesson.mode = t.value
      stop()
      $('#lessonTest').replaceChildren()
    }
  }
  let point
  el.ontouchstart = (e) => {
    point =
      e.touches.length === 1 && !e.target.closest('button,select,input,#lessonTest') ? e.touches[0] : null
  }
  el.ontouchcancel = () => (point = null)
  el.ontouchend = (e) => {
    if (!point || e.touches.length) return
    const finger = e.changedTouches[0],
      dx = finger.clientX - point.clientX
    if (
      Math.abs(dx) > 60 &&
      Math.abs(dx) > Math.abs(finger.clientY - point.clientY) * 2 &&
      (dx > 0 ? step > 0 : step < 4)
    )
      changeLesson(dx > 0 ? -1 : 1)
    point = null
  }
  const heading = $('.lesson h1')
  heading.tabIndex = -1
  heading.setAttribute('aria-label', 'Шаг ' + (step + 1) + ' из 5. ' + heading.textContent)
  heading.focus({ preventScroll: true })
}
function changeLesson(delta) {
  if (!lesson || route !== 'lesson') return
  if (delta === -1 && lesson.step === 0) {
    lesson = null
    return back()
  }
  if (lesson.step + delta < 5) {
    lesson.step += delta
    return render()
  }
  for (const [key, val] of Object.entries(lesson.draft)) if (key !== 'name') pref['show_' + key] = val
  pref.qtyDigits = lesson.digits
  pref.grid = !!lesson.layout
  pref.catalog2mode = lesson.layout
  pref.mode = lesson.mode
  pref.trained = true
  resetWarehouseTips()
  lesson = null
  save()
  root()
}
function tryLessonScanner() {
  stop()
  const test = $('#lessonTest')
  if (lesson.mode === 'Внешний сканер') {
    const [suffix, label] = selectedScan('suffix')
    test.innerHTML =
      '<input autocomplete="off" placeholder="Код + ' +
      label +
      '" aria-label="Тестовый штрихкод" maxlength="160">' +
      btn('lessonRead', 'Проверить', '', 'lessonTry')
    test.querySelector('input').focus()
    test.scrollIntoView({ block: 'nearest' })
    test.querySelector('input').onkeydown = (e) => {
      if (e.key === suffix && !e.shiftKey && e.target.value.trim()) {
        e.preventDefault()
        readLessonCode()
      }
    }
    return
  }
  test.innerHTML = '<div class="scene"><div class="demo">Включаем камеру…</div></div>'
  test.scrollIntoView({ block: 'nearest' })
  camera(false, true)
}
function readLessonCode(value = $('#lessonTest input')?.value) {
  if (route !== 'lesson') return
  if (!value?.trim()) return $('#lessonTest input')?.focus()
  stop()
  $('#lessonTest').textContent = 'Код считан · ' + value.trim()
}
function lessonAction(a, n) {
  if (a === 'lesson') return startLesson()
  if (a === 'lessonIntro' && admin()) return go('intro')
  if (a === 'lessonIntroBack') return introStep(-1)
  if (a === 'lessonIntroNext') return introStep(1)
  if (a === 'lessonIntroExit') return introStep(0)
  if (route !== 'lesson' || !lesson) return
  if (a === 'lessonLayout') {
    lesson.layout = n ? lesson.size : 0
    $('#lessonLayout').innerHTML = lessonPreview()
    $('.lessonChoice [aria-pressed=true]').focus({ preventScroll: true })
  }
  if (a === 'lessonNext' || a === 'lessonBack') changeLesson(a === 'lessonNext' ? 1 : -1)
  if (a === 'lessonTry') tryLessonScanner()
  if (a === 'lessonRead') readLessonCode()
}
function resetWarehouseTips() {
  pref.swipeGuide = true
  pref.partyGuide = true
  pref.stockGuide = 'catalog'
  pref.docGuides = ['operations', 'properties', 'filters', 'neworder', 'convert']
}
function leaveCoach(advance = true) {
  if (!coach) return
  const { key, trigger, layer, observer, place } = coach
  observer.disconnect()
  window.removeEventListener('resize', place)
  layer.remove()
  $('main').inert = false
  coach = null
  if (key === 'swipe') reveal()
  if (advance) {
    if (key === 'swipe') delete pref.swipeGuide
    else if (key === 'partyMenu') delete pref.partyGuide
    else if (pref.docGuides?.includes(key)) pref.docGuides = pref.docGuides.filter((k) => k !== key)
    else
      pref.stockGuide = { catalog: 'edit', edit: 'waiting', folderAdd: 'terminalMenu', terminalMenu: null }[
        pref.stockGuide
      ]
    save()
    trigger.focus({ preventScroll: true })
  }
}
function swipeLesson() {
  if (
    !pref.swipeGuide ||
    route !== 'catalog' ||
    selecting ||
    copyMode ||
    searchIn === route ||
    query ||
    setting('mode', 0)
  )
    return
  const area = $('main .body')?.getBoundingClientRect()
  if (!area) return
  const item = $$('main .gesture[data-item],main .gesture[data-folder]').find((el) => {
    const r = el.getBoundingClientRect()
    return r.width && r.top >= area.top - 1 && r.bottom <= area.bottom + 1
  })
  const trigger = item?.querySelector('.face button')
  if (!trigger) return
  reveal(item)
  const layer = document.createElement('button')
  layer.type = 'button'
  layer.className = 'swipeLesson'
  layer.dataset.guide = 'swipe'
  layer.innerHTML =
    '<span><b>Быстрые действия</b>Смахните строку влево, чтобы увидеть кнопки. Удерживайте строку, чтобы открыть меню.<strong>Понятно</strong></span>'
  layer.onclick = () => leaveCoach()
  document.body.append(layer)
  const box = layer.querySelector('span')
  const place = () => {
    const r = item.getBoundingClientRect()
    const margin = 12
    const above = r.bottom + box.offsetHeight + 2 * margin > innerHeight && r.top > innerHeight - r.bottom
    box.style.left =
      Math.max(
        margin,
        Math.min(innerWidth - margin - box.offsetWidth, r.right - box.offsetWidth - margin),
      ) + 'px'
    const y = above ? r.top - box.offsetHeight - margin : r.bottom + margin
    box.style.top = Math.max(margin, Math.min(innerHeight - margin - box.offsetHeight, y)) + 'px'
    box.classList.toggle('above', above)
    box.style.setProperty(
      '--swipe-arrow',
      Math.min(
        box.offsetWidth - 26,
        Math.max(
          26,
          r.right - item.querySelector('.behind').offsetWidth / 2 - box.getBoundingClientRect().left,
        ),
      ) + 'px',
    )
  }
  const observer = new ResizeObserver(place)
  coach = { key: 'swipe', trigger, layer, observer, place }
  observer.observe(item)
  observer.observe(box)
  window.addEventListener('resize', place)
  $('main').inert = true
  place()
  layer.focus({ preventScroll: true })
}
function showCoach() {
  if (!dir() || coach || $('dialog').open || overlay.open) return
  const stockKey = pref.stockGuide
  const step = {
    docs: 'operations',
    orders: 'neworder',
    editor: 'properties',
    choose: 'filters',
    doc: 'convert',
  }[route]
  const key =
    (route === 'home' && stockKey === 'catalog') ||
    (route === 'catalog' && ['edit', 'folderAdd', 'terminalMenu'].includes(stockKey))
      ? stockKey
      : step && pref.docGuides?.includes(step)
        ? step
        : route === 'people' && pref.partyGuide
          ? 'partyMenu'
          : null
  if (!key) return swipeLesson()
  const trigger = $('main [data-a="' + key + '"]')
  if (!trigger || !trigger.offsetWidth) return
  const [title, text] = {
    operations: ['Изменить остаток', 'Нажмите плюс и выберите операцию, например приход или расход.'],
    neworder: [
      'Создать заказ',
      'Заказ сохраняет список товаров. Остатки изменятся после проведения документа.',
    ],
    properties: [
      'Реквизиты документа',
      'Нажмите на панель, чтобы изменить дату, номер, контрагента или примечание.',
    ],
    filters: ['Параметры поиска', 'Выберите группу товаров или отберите позиции по остатку.'],
    convert: ['Провести заказ', 'Проверьте товары и количество. Остатки изменятся после подтверждения.'],
    catalog: ['Начните здесь', 'Добавьте товары на склад'],
    edit: ['Добавьте товар', 'Нажмите на плюс внизу'],
    partyMenu: [
      'Дополнительные функции',
      canFiles()
        ? 'Здесь можно изменить вид списка, загрузить контакты и выгрузить таблицу Excel.'
        : 'Здесь можно выбрать поля списка и добавить запись из контактов.',
    ],
    terminalMenu: [
      'Дополнительные функции',
      'Здесь можно настроить список, загрузить товары из Excel и распечатать остатки.',
    ],
    folderAdd: ['Создайте группы', 'По категориям или местам хранения'],
  }[key]
  const target = key === 'properties' ? trigger.querySelector('svg:last-child') || trigger : trigger
  target.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  const layer = document.createElement('button')
  layer.type = 'button'
  layer.className = 'lessonCoach'
  layer.dataset.guide = key
  layer.innerHTML = '<span><b>' + title + '</b>' + text + '</span>'
  layer.setAttribute('aria-label', title + '. ' + text + '. Закрыть подсказку')
  layer.onclick = () => leaveCoach()
  document.body.append(layer)
  const place = () => {
    const r = target.getBoundingClientRect(),
      box = layer.querySelector('span')
    const x = r.left + r.width / 2,
      y = r.top + r.height / 2,
      radius = Math.ceil((key === 'convert' ? r.height : Math.hypot(r.width, r.height)) / 2) + 6
    const top =
      y + radius + box.offsetHeight + 32 < innerHeight && y < innerHeight / 2
        ? y + radius + 16
        : y - radius - box.offsetHeight - 22
    box.style.left = Math.max(16, Math.min(innerWidth - box.offsetWidth - 16, x - box.offsetWidth / 2)) + 'px'
    box.style.top = Math.min(innerHeight - box.offsetHeight - 16, Math.max(14, top)) + 'px'
    const bounds = box.getBoundingClientRect()
    const band = Math.max(
      key === 'catalog' ? radius * 2.7 : Math.min(innerWidth * 0.67, 330),
      Math.hypot(
        Math.max(Math.abs(x - bounds.left), Math.abs(x - bounds.right)),
        Math.max(Math.abs(y - bounds.top), Math.abs(y - bounds.bottom)),
      ) + 24,
    )
    if (key === 'convert') {
      let mask = layer.querySelector('.coachMask')
      if (!mask) {
        mask = document.createElement('i')
        mask.className = 'coachMask'
        mask.append(document.createElement('i'))
        layer.prepend(mask)
      }
      mask.style.clipPath = 'circle(' + band + 'px at ' + x + 'px ' + y + 'px)'
      Object.assign(mask.firstChild.style, {
        top: r.top - 5 + 'px',
        left: r.left - 5 + 'px',
        width: r.width + 10 + 'px',
        height: r.height + 10 + 'px',
      })
      return
    }
    layer.style.background =
      'radial-gradient(circle at ' +
      x +
      'px ' +
      y +
      'px, transparent ' +
      radius +
      'px, rgba(7,25,57,.986) ' +
      (radius + 1) +
      'px ' +
      band +
      'px,transparent ' +
      (band + 1) +
      'px)'
  }
  const observer = new ResizeObserver(place)
  coach = { key, trigger, layer, observer, place }
  observer.observe(target)
  observer.observe(layer.querySelector('span'))
  window.addEventListener('resize', place)
  $('main').inert = true
  place()
  layer.focus({ preventScroll: true })
}
document.addEventListener(
  'keydown',
  (e) => {
    if (overlay.open || $('dialog').open) return
    if (coach && e.key === 'Escape') {
      e.preventDefault()
      leaveCoach()
      return
    }
    if (route !== 'lesson' || e.target.closest('input,select')) return
    if (['ArrowRight', 'ArrowLeft', 'Escape'].includes(e.key)) {
      e.preventDefault()
      if (e.key === 'ArrowRight' && lesson.step === 4) return
      changeLesson(e.key === 'ArrowRight' ? 1 : -1)
    }
  },
  true,
)
function bootStock() {
  if (window.top === window && location.hash === '#intro' && !window.WarehousePreview) {
    window.demo('intro0', 2)
    return startDevice()
  }
  if (window.WarehousePreview || (window.top === window && location.hash === '#lesson')) {
    window.demo('home', 2)
    if (!pref.trained || location.hash === '#lesson') startLesson(!!window.WarehousePreview && !pref.trained)
  } else render()
  startDevice()
}
