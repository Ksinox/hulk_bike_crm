// Обзор возможностей из OnboardingActivity. Показаны только учебные позиции.
// Первый запуск остаётся за отдельным мастером WizardActivity.
const stockSlides = [
  ['Что есть на складе', 'Откройте группу или отсканируйте штрихкод, чтобы проверить остаток.'],
  ['Как меняется остаток', 'Приход добавляет детали, расход списывает. Ревизия помогает найти расхождения.'],
  ['Цены и прибыль', 'Назначайте цены для разных покупателей. В отчёте видны продажи и прибыль.'],
  ['Печать и копии', 'Печатайте этикетки и накладные. Сохраните копию склада для переноса данных.'],
]
function introExample(i) {
  const parts = seed().items
  const goods = ['Свеча NGK', 'Колодки', 'Ремень']
  const demoRow = (picture, title, n, sub = '', color = '') =>
    '<div class="exRow">' +
    picture +
    '<div>' +
    title +
    (sub ? '<small>' + sub + '</small>' : '') +
    '</div><b style="color:' +
    color +
    '">' +
    n +
    '</b></div>'
  const pic = (ic, tone = '') => '<span class="exPic ' + tone + '">' + I(ic, 16) + '</span>'
  const bar = () =>
    '<div class="exChart">' +
    [38, 58, 51, 87, 74, 96].map((n) => '<i style="height:' + n + '%"></i>').join('') +
    '</div>'
  const chartTotal = () => demoRow('', 'Прибыль', '12 480 ₽', '', '#037358')
  const tag = (j) =>
    '<div class="exTag"><div>' +
    goods[j] +
    '<b>' +
    [370, 850][j] +
    ' ₽</b></div>' +
    barcode(parts[j].code) +
    '</div>'
  const head = (t) =>
    '<div class="exHead">' +
    I('Menu', 16) +
    '<b>' +
    t +
    '</b>' +
    I('Search', 16) +
    I('ScanBarcode', 16) +
    '</div>'
  const card = (t) => '<div class="exCard">' + t + '</div>'
  if (i === 0)
    return card(
      head('Товары') +
        ['Двигатель', 'Тормоза', 'Трансмиссия']
          .map((t, j) => demoRow(pic('Folder', ['', 'gold', 'purple'][j]), t, [54, 26, 18][j] + ' шт.'))
          .join('') +
        goods.map((t, j) => demoRow(art(parts[j]), t, parts[j].stock[0] + ' шт.', parts[j].code)).join(''),
    )
  if (i === 1)
    return (
      card(
        head('Документы') +
          demoRow(pic('ArrowDownLeft', 'mint'), 'Приход №14', '+12 шт.', 'Основной склад', '#037358') +
          demoRow(pic('ArrowUpRight', 'red'), 'Расход №15', '−2 шт.', 'Мастерская', '#ba253a') +
          demoRow(pic('ClipboardCheck'), 'Ревизия №16', '−1 шт.', 'Основной склад', '#ba253a') +
          demoRow(pic('ArrowLeftRight', 'purple'), 'Перемещение №17', '4 шт.', 'Склад → Мастерская'),
      ) +
      card('<div class="exScan">' + tag(0) + '</div>' + demoRow(pic('Check', 'mint'), 'Свеча NGK', '+1 шт.'))
    )
  if (i === 2)
    return (
      card(
        demoRow(art(parts[0]), goods[0], '370 ₽', 'Закупка 220 ₽') +
          '<div class="exLabel">Прибыль за полгода</div>' +
          bar() +
          '<div class="exMonths"><span>Июл</span><span>Авг</span><span>Сен</span><span>Окт</span><span>Ноя</span><span>Дек</span></div>' +
          chartTotal(),
      ) +
      card(
        '<div class="exLabel">Продажи за декабрь</div>' +
          demoRow('', goods[0], '3 700 ₽', '10 шт.') +
          demoRow('', goods[1], '5 950 ₽', '7 шт.'),
      )
    )
  return (
    '<div class="exGrid">' +
    card(
      demoRow(art(parts[0]), goods[0], '') +
        demoRow('', 'Закупка', '220 ₽') +
        demoRow('', 'Продажа', '370 ₽') +
        demoRow('', 'Опт', '320 ₽', '', '#037358'),
    ) +
    '<div>' +
    tag(0) +
    tag(1) +
    '</div>' +
    card('<div class="exLabel">За полгода</div>' + bar() + chartTotal()) +
    card(
      '<div class="exBackup">' +
        pic('Check', 'mint') +
        '<b>Копия сохранена</b><small>Сегодня, 14:30</small></div>',
    ) +
    '</div>'
  )
}
function showIntro() {
  const [title, desc] = stockSlides[id],
    last = id === stockSlides.length - 1
  $('main').innerHTML =
    '<section aria-label="Обзор склада" class="stockIntro"><header>' +
    (id ? btn('lessonIntroBack', '', 'ArrowLeft', '', 'Назад') : '<span></span>') +
    (!last ? btn('lessonIntroExit', 'Пропустить', '', '') : '') +
    '</header>' +
    '<div class="introBody"><div class="introIllustration" aria-hidden="true"><div>' +
    introExample(id) +
    '</div></div>' +
    '<div class="introCopy"><h1 tabindex="-1" aria-label="Шаг ' +
    (id + 1) +
    ' из 4. ' +
    title +
    '">' +
    title +
    '</h1><p>' +
    desc +
    '</p></div></div>' +
    '<footer><div aria-hidden="true">' +
    stockSlides.map((_, j) => '<i class="' + (id === j ? 'here' : '') + '"></i>').join('') +
    '</div>' +
    btn('lessonIntroNext', last ? 'Начать' : 'Далее', '', 'introGo') +
    '</footer></section>'
  const node = $('.introBody')
  // После быстрого свайпа Android иногда подавляет следующий click.
  // Обрабатываем только короткое касание кнопки, отменяя синтетический клик.
  for (const button of $$('.stockIntro button')) {
    let press
    button.ontouchstart = (e) => {
      press = e.touches.length === 1 ? e.touches[0] : null
    }
    button.ontouchcancel = () => {
      press = null
    }
    button.addEventListener(
      'touchend',
      (e) => {
        if (!press || !e.cancelable || e.touches.length) return
        const end = e.changedTouches[0],
          start = press
        press = null
        e.preventDefault()
        if (
          Math.hypot(end.clientX - start.clientX, end.clientY - start.clientY) < 12 &&
          button.contains(document.elementFromPoint(end.clientX, end.clientY))
        )
          button.click()
      },
      { passive: false },
    )
  }
  let point
  node.ontouchstart = (e) => {
    point = e.touches.length === 1 ? e.touches[0] : null
  }
  node.ontouchcancel = () => {
    point = null
  }
  node.ontouchend = (e) => {
    if (!point || e.touches.length) return
    const x = e.changedTouches[0].clientX - point.clientX,
      y = e.changedTouches[0].clientY - point.clientY
    point = null
    if (Math.abs(x) > Math.max(52, Math.abs(y) * 2) && (x > 0 ? id : !last)) {
      if (e.cancelable) e.preventDefault()
      introStep(x > 0 ? -1 : 1)
    }
  }
  $('.introCopy h1').focus({ preventScroll: true })
}
function introStep(delta) {
  if (route !== 'intro') return
  if (!delta || id + delta < 0 || id + delta >= stockSlides.length) return back()
  id += delta
  render()
}
document.addEventListener(
  'keydown',
  (e) => {
    if (route !== 'intro' || overlay.open || $('dialog').open || e.defaultPrevented) return
    if (!['ArrowLeft', 'ArrowRight', 'Escape'].includes(e.key)) return
    e.preventDefault()
    if (
      e.repeat ||
      (e.key === 'ArrowRight' && id === stockSlides.length - 1) ||
      (e.key === 'ArrowLeft' && !id)
    )
      return
    introStep(e.key === 'ArrowRight' ? 1 : -1)
  },
  true,
)
