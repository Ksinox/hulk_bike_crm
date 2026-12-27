// Годовой отчёт по проведённым документам. Стоимость выпуска — внутреннее движение.
const plNames = {
  opening: 'Остаток на начало',
  purchases: 'Покупки',
  sales: 'Продажи',
  closing: 'Остаток на конец',
  gross: 'Прибыль или убыток',
  expenses: 'Затраты',
  net: 'Чистая прибыль',
}
const plKeys = Object.keys(plNames)
const plAllowed = () => admin() && canCost() && cashVisible('sale')
const plPrefs = () => {
  const saved = pref['pl' + role] || {}
  const fields = Array.isArray(saved.fields)
    ? [...new Set(saved.fields.filter((k) => plKeys.includes(k)))]
    : []
  return {
    fields: fields.length ? fields : plKeys,
    month: saved.month !== false,
    order: [
      ...new Set([
        ...(Array.isArray(saved.order) ? saved.order.filter((k) => plKeys.includes(k)) : fields),
        ...plKeys,
      ]),
    ],
    metric: plKeys.includes(saved.metric) ? saved.metric : 'gross',
    kind: ['line', 'pie', 'bar'].includes(saved.kind) ? saved.kind : 'bar',
  }
}
const plMonths = 'Январь Февраль Март Апрель Май Июнь Июль Август Сентябрь Октябрь Ноябрь Декабрь'.split(' ')
const plYears = () => Array.from({ length: 201 }, (_, i) => 1900 + i)
let plYear = Number(day().slice(0, 4))
function profitYearPicker() {
  if (!plAllowed()) return deny()
  sheet(
    'Выберите год',
    form(
      'plYear',
      countButtons('year', 'Год отчёта', plYear, 1900, 2100, false)
        .replace('Увеличить количество', 'Следующий год')
        .replace('Уменьшить количество', 'Предыдущий год'),
      'Открыть отчёт',
    ),
  )
}
function plMovement(d) {
  if (d.k === 'move' && aggregate()) return 0
  return d.lines.reduce((t, l) => {
    const delta = lineDelta(d, l)
    const basis = l.basis ?? minor(Math.abs(delta) * l.buy)
    return t + (d.k === 'move' && d.to === db.wh ? 1 : Math.sign(delta)) * basis
  }, 0)
}
function profitData() {
  const rows = plMonths.map((month, i) => ({
    month,
    i,
    docs: [],
    spend: [],
    movement: 0,
    purchases: 0,
    sales: 0,
    cost: 0,
    expenses: 0,
  }))
  let value = active().reduce((v, p) => v + minor(costOnHand(p)), 0)
  const at = (d) => (+d.date.slice(0, 4) === plYear ? rows[Number(d.date.slice(5, 7)) - 1] : null)
  for (const d of myDocs().filter(posted)) {
    if (+d.date.slice(0, 4) > plYear) {
      value -= plMovement(d)
      continue
    }
    const r = at(d)
    if (!r) continue
    r.movement += plMovement(d)
    r.docs.push(d)
    if (d.k === 'inc' || d.k === 'vendor') r.purchases += (d.k === 'inc' ? 1 : -1) * minor(d.total)
    if (d.k === 'sale' || d.k === 'back') {
      const sign = d.k === 'sale' ? 1 : -1
      r.sales += sign * minor(d.total)
      r.cost += sign * lotTotal(d)
    }
  }
  for (const x of db.expenses) {
    const r = at(x)
    if (r && inStore(x.wh)) {
      r.expenses += minor(x.amount)
      r.spend.push(x)
    }
  }
  for (const r of [...rows].reverse()) {
    const ahead = plYear * 100 + r.i + 1 > Number(day().slice(0, 7).replace('-', ''))
    r.closing = ahead || value < 0 ? null : value
    value -= r.movement
    r.opening = ahead || value < 0 ? null : value
    r.gross = r.sales - r.cost
    r.net = r.gross - r.expenses
  }
  const totals = Object.fromEntries(plKeys.map((k) => [k, rows.reduce((t, r) => t + (r[k] ?? 0), 0)]))
  totals.opening = rows[0].opening
  totals.closing = rows.filter((r) => r.closing != null).at(-1)?.closing ?? null
  totals.month = 'Итого'
  return { rows, totals }
}
const plCash = (v) => (v == null ? '—' : money(v / 100))
function plDetail(r) {
  const blocks =
    r.docs
      .map((d) =>
        row('doc:' + d.id, esc(docLabel(d)), date(d.date), types[d.k][1], priced(d.k) ? money(d.total) : ''),
      )
      .join('') +
    r.spend.map((x) => row('', esc(x.name), date(x.date), 'ReceiptText', money(x.amount))).join('')
  sheet(
    r.month + ' ' + plYear,
    bill([
      ['Продажи за вычетом возвратов', plCash(r.sales)],
      ['Себестоимость продаж', plCash(r.cost)],
      ['Валовая прибыль', plCash(r.gross)],
      ['Затраты', plCash(r.expenses)],
      ['Чистая прибыль', plCash(r.net), r.net < 0 ? 'bad' : 'good'],
    ]) + (blocks ? card(blocks) : note('За этот месяц нет проведённых операций.')),
  )
}
function plGraph(rows, { kind, metric }) {
  const series = rows.filter((r) => r[metric] != null)
  const vals = series.map((r) => r[metric])
  const high = Math.max(0, ...vals),
    low = Math.min(0, ...vals)
  const sum = vals.reduce((s, v) => s + v, 0)
  const ink = (v) => (v < 0 ? '#be3449' : '#225cf6')
  const colors = [
    '#255bea',
    '#067b67',
    '#d2761c',
    '#8046cc',
    '#b7395a',
    '#207893',
    '#22509b',
    '#994ea0',
    '#927522',
    '#417c31',
    '#9f4026',
    '#41638c',
  ]
  const labels = series
    .map((r) =>
      btn(
        'plMonth:' + r.i,
        (kind === 'pie' && low >= 0 && sum > 0 ? '<i style="background:' + colors[r.i] + '"></i>' : '') +
          '<span>' +
          r.month +
          '</span><b>' +
          plCash(r[metric]) +
          '</b>' +
          I('ChevronRight', 16),
        '',
        'plLegend',
      ),
    )
    .join('')
  let graph = ''
  if (high === low) graph = note('Нет значений для графика за ' + plYear + ' год.')
  else if (kind === 'pie' && low < 0)
    graph = note('Есть отрицательные значения. Для сравнения выберите гистограмму или линию.')
  else if (kind === 'pie') {
    let head = 0
    const sectors = series
      .map((r) => {
        let start = head
        head += (r[metric] * 100) / sum
        return colors[r.i] + ' ' + start + '% ' + head + '%'
      })
      .join(',')
    graph = '<div class="plPie" style="background:conic-gradient(' + sectors + ')" aria-hidden="true"></div>'
  } else {
    const y = (v) => 14 + ((high - v) * 132) / (high - low)
    const pts = series.map((r) => [16 + r.i * 28, y(r[metric]), r])
    graph =
      '<svg aria-hidden="true" viewBox="0 0 340 177"><path d="M2 ' +
      y(0) +
      'h336" stroke="#98accd"/>' +
      (kind === 'line'
        ? '<polyline points="' +
          pts.map(([x, v]) => x + ',' + v).join(' ') +
          '" fill="none" stroke="#225cf6" stroke-width="2"/>'
        : '') +
      pts
        .map(
          ([x, v, r]) =>
            (kind === 'line'
              ? '<circle cx="' + x + '" cy="' + v + '" r="4" fill="' + ink(r[metric]) + '"/>'
              : '<rect x="' +
                (x - 8) +
                '" y="' +
                Math.min(v, y(0)) +
                '" width="16" height="' +
                Math.abs(v - y(0)) +
                '" rx="3" fill="' +
                ink(r[metric]) +
                '"/>') +
            '<text x="' +
            x +
            '" y="170" text-anchor="middle" fill="#435574" font-size="12">' +
            (r.i + 1) +
            '</text>',
        )
        .join('') +
      '</svg>'
  }
  return '<div class="plGraph"><b>' + plNames[metric] + ' по месяцам</b>' + graph + labels + '</div>'
}
function profitPage() {
  if (!plAllowed()) return restricted()
  const { rows, totals } = profitData(),
    settings = plPrefs()
  const cols = settings.fields.filter((k) => plKeys.includes(k))
  rowsOut = [
    ['Месяц · ' + plYear, ...cols.map((k) => plNames[k] + ', ₽')],
    ...[...rows, totals].map((r) => [r.month, ...cols.map((k) => (r[k] == null ? '' : r[k] / 100))]),
  ]
  if (!settings.month) {
    rowsOut = rowsOut.map((r) => r.slice(1))
    rowsOut[0][0] += ' · ' + plYear
  }
  const td = (r) =>
    cols
      .map(
        (k) =>
          '<td class="' + (r[k] < 0 ? 'bad' : '') + '">' + (r[k] == null ? '—' : num(r[k] / 100)) + '</td>',
      )
      .join('')
  const body =
    '<div class="plBar">' +
    btn('plChoose', plYear + ' г.', 'CalendarDays', 'btn') +
    '<span>' +
    esc(warehouse()) +
    ' · ₽</span></div>' +
    (modeChart
      ? plGraph(rows, settings)
      : '<div class="plScroll" tabindex="0" role="region" aria-label="Отчёт по месяцам"><table><thead><tr>' +
        (settings.month ? '<th>Месяц</th>' : '') +
        cols.map((k) => '<th>' + plNames[k] + '</th>').join('') +
        '</tr></thead><tbody>' +
        rows
          .map(
            (r) =>
              '<tr data-month="' +
              r.i +
              '" ' +
              (settings.month ? '' : 'tabindex="0" aria-label="' + r.month + '"') +
              '>' +
              (settings.month ? '<th>' + btn('plMonth:' + r.i, r.month, '', 'plLink') + '</th>' : '') +
              td(r) +
              '</tr>',
          )
          .join('') +
        '</tbody><tfoot><tr>' +
        (settings.month ? '<th>Итого</th>' : '') +
        td(totals) +
        '</tr></tfoot></table></div>')
  terminal(
    'Прибыли и убытки',
    icon('plToggle', modeChart ? 'List' : 'ChartColumn', modeChart ? 'Таблица' : 'График') +
      icon('plOptions', 'SlidersHorizontal', modeChart ? 'Параметры графика' : 'Столбцы') +
      icon('plShare', 'EllipsisVertical', 'Печать и экспорт'),
    body,
    '',
    '',
    '',
    'back',
  )
  const table = $('.plScroll tbody')
  if (table) {
    table.onclick = (e) => {
      const row = e.target.closest('tr')
      if (row && !e.target.closest('button')) plDetail(rows[+row.dataset.month])
    }
    table.onkeydown = (e) => {
      if (e.target.matches('tr') && ['Enter', ' '].includes(e.key)) {
        e.preventDefault()
        plDetail(rows[+e.target.dataset.month])
      }
    }
  }
}
function plAction(a, s, n) {
  if (
    !a.startsWith('pl') ||
    !['plToggle', 'plChoose', 'plShare', 'plMonth', 'plPrint', 'plExport', 'plOptions'].includes(a)
  )
    return false
  if (!plAllowed() || route !== 'reports' || report !== 'profits') return deny()
  if (a === 'plToggle') {
    modeChart = !modeChart
    return render()
  }
  if (a === 'plChoose') {
    reportExport = ''
    return profitYearPicker()
  }
  if (a === 'plShare')
    return sheet(
      'Отчёт за ' + plYear + ' год',
      card(
        row('plPrint', 'Печать и PDF', '', 'Printer') +
          (canFiles() ? row('plExport', 'Выгрузить в Excel', '', 'FileSpreadsheet') : ''),
      ),
    )
  if (a === 'plPrint') {
    shut()
    return printTable('Прибыли и убытки за ' + plYear + ' год', rowsOut)
  }
  if (a === 'plExport') {
    shut()
    return canFiles() ? download('report') : deny()
  }
  if (a === 'plMonth') return plDetail(profitData().rows[n])
  const { kind, metric, fields, order: choices, month } = plPrefs()
  if (modeChart)
    return sheet(
      'Параметры графика',
      form(
        'plGraph',
        sel(
          'kind',
          'Тип графика',
          [
            ['bar', 'Гистограмма'],
            ['line', 'Линейный'],
            ['pie', 'Секторный'],
          ],
          kind,
        ) + sel('metric', 'Показатель', Object.entries(plNames), metric),
        'Применить',
      ),
    )
  const toggle = (key, title, on) =>
    '<label class="pfSwitch">' +
    title +
    '<input role="switch" type="checkbox" name="' +
    key +
    '" ' +
    (on ? 'checked' : '') +
    '></label>'
  sheet(
    'Выберите столбцы',
    form(
      'plFields',
      '<div class="plFields"><div class="plFixed">' +
        toggle('month', 'Месяц', month) +
        '</div>' +
        choices
          .map(
            (k) =>
              '<div data-col="' +
              k +
              '">' +
              toggle(k, plNames[k], fields.includes(k)) +
              '<button class="plGrip" type="button" aria-label="Переместить · ' +
              plNames[k] +
              '" aria-keyshortcuts="ArrowUp ArrowDown Home End">' +
              I('GripVertical', 22) +
              '</button></div>',
          )
          .join('') +
        '</div><div class="plMessage" role="status"></div>',
      'Применить',
    ),
  )
  bindColumnSort($('dialog .plFields'))
}
function plSubmit(k, f) {
  if (!['plYear', 'plGraph', 'plFields'].includes(k)) return false
  if (!plAllowed()) return deny()
  if (k === 'plYear') {
    if (!plYears().includes(+f.year)) return fail('Выберите год.')
    plYear = +f.year
    if (route === 'reports') {
      shut()
      return render()
    }
    return showReport()
  }
  const settings = plPrefs()
  if (k === 'plFields') {
    settings.month = !!f.month
    settings.order = Array.from(document.querySelectorAll('dialog [data-col]'), (e) => e.dataset.col)
    settings.fields = settings.order.filter((k) => f[k])
    if (!settings.fields.length) return fail('Оставьте хотя бы один показатель.')
  } else {
    if (!plKeys.includes(f.metric) || !['line', 'bar', 'pie'].includes(f.kind))
      return fail('Проверьте параметры.')
    Object.assign(settings, { kind: f.kind, metric: f.metric })
  }
  pref['pl' + role] = settings
  save()
  return render()
}
// Во время жеста перемещается строка, а не переключатель. Отмена возвращает исходный порядок.
function bindColumnSort(list) {
  const live = list.parentNode.querySelector('[role=status]')
  const rows = () => Array.from(list.querySelectorAll('[data-col]'))
  let drag,
    frame = 0
  function move(row, to) {
    const order = rows(),
      from = order.indexOf(row)
    if (!order[to] || to === from) return
    if (to < from) order[to].before(row)
    else order[to].after(row)
  }
  function say(row) {
    if (live.classList.contains('warn')) return
    live.textContent =
      plNames[row.dataset.col] + ', позиция ' + (rows().indexOf(row) + 1) + ' из ' + rows().length
  }
  list.addEventListener('keydown', (e) => {
    if (!e.target.matches('.plGrip')) return
    const row = e.target.closest('[data-col]'),
      i = rows().indexOf(row)
    const to = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: rows().length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    move(row, to)
    e.target.focus({ preventScroll: true })
    row.scrollIntoView({ block: 'nearest' })
    say(row)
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
    const box = list.getBoundingClientRect(),
      y = drag.y
    const step = y < box.top + 30 ? -7 : y > box.bottom - 30 ? 7 : 0
    const old = list.scrollTop
    if (step) list.scrollTop += step
    place()
    frame = old !== list.scrollTop ? requestAnimationFrame(run) : 0
  }
  list.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.plGrip')
    if (!grip || drag || e.button !== 0 || !e.isPrimary) return
    e.preventDefault()
    const row = grip.closest('[data-col]')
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
    say(row)
  }
  for (const evt of ['pointerup', 'pointercancel', 'lostpointercapture']) list.addEventListener(evt, finish)
  list.addEventListener('change', () => {
    const any = !!list.querySelector('[data-col] input:checked')
    list.closest('form').querySelector('[type=submit]').disabled = !any
    live.classList.toggle('warn', !any)
    live.textContent = any ? '' : 'Оставьте хотя бы один показатель.'
  })
}
