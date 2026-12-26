let priceKey = 0,
  modeChart = false
const tariffs = () => ['Розница', ...(db.rates || []).map((x) => x.name)]
const sell = (p, i) => db.rates?.[i - 1]?.values[p.id] ?? p.sell
function priceList() {
  if (!tariffs()[priceKey]) priceKey = 0
  const name = tariffs()[priceKey]
  return (
    title('Прайс-листы', '', canEdit() ? addButton('addprice') : '') +
    filter(options(tariffs()), 'pricetab', priceKey) +
    `<div id="paper" class="stack">${headline(esc(name), icon('print', 'Printer', 'Распечатать'))}${card(
      active()
        .map((p) =>
          row(
            canEdit() ? 'rate:' + p.id : 'part:' + p.id,
            esc(p.name),
            esc(p.sku),
            art(p),
            `<b>${money(sell(p, priceKey))}</b>`,
          ),
        )
        .join(''),
    )}</div>`
  )
}
function extraAction(a, s, n) {
  switch (a) {
    case 'pricetab':
      priceKey = n
      refresh()
      break
    case 'addprice':
      sheet(
        'Создать прайс-лист',
        form(
          'addprice',
          inp('name', 'Название', '', 'Для мастерской', 'text', required) +
            sel('base', 'Взять цены из', [...options(tariffs()), [-1, 'Пустой прайс-лист']], priceKey) +
            number('cut', 'Скидка к источнику, %', 0, 0, 100),
        ),
      )
      break
    case 'rate':
      part = n
      sheet(
        'Изменить цену',
        row('', esc(product(n).name), esc(tariffs()[priceKey]), art(product(n))) +
          form('rate', number('value', 'Цена продажи, ₽', sell(product(n), priceKey))),
      )
      break
    case 'chart':
      modeChart = !modeChart
      refresh()
      break
    case 'photo':
      sheet(
        'Вложение',
        `<img class="sheetPic" alt="Вложение" src="${esc(findDoc(id)?.photo || doc?.photo)}">`,
      )
      break
    case 'unphoto':
      delete doc.photo
      refresh()
      break
    case 'printsettings':
      sheet(
        'Печатная форма',
        form(
          'printsettings',
          inp('heading', 'Заголовок', pref.heading || 'Накладная') +
            sel('paper', 'Бумага', ['A4', 'A5', '80 мм', '58 мм'], pref.paper) +
            sel('orient', 'Ориентация', ['Книжная', 'Альбомная'], pref.orient) +
            inp('foot', 'Подпись', pref.foot || 'Получил ___________________'),
        ),
      )
      break
    case 'printdoc': {
      const d = findDoc(id),
        show = priced(d.k) && cashVisible(d.k),
        paper = pref.paper || 'A4'
      const rows = d.lines
        .map(
          (l) =>
            `<tr><td>${esc(product(l.p).name)}</td><td>${itemQty(product(l.p), l.q)}</td>${show ? `<td>${money(l.price * l.q)}</td>` : ''}</tr>`,
        )
        .join('')
      printBody = `<div class="stack" style="max-width:${paper.includes('мм') ? paper.split(' ')[0] + 'mm' : '100%'}"><h3>${esc(pref.company)}</h3>${printContacts()}<h2>${esc(pref.heading || 'Накладная')} №${d.id}</h2><p>${date(d.date)} · ${types[d.k][0]}${d.cancel ? ' · Отменён' : ''}</p>${esc(d.job || db.places[d.wh])}<table><tr><th>Товар</th><th>Кол.</th>${show ? '<th>Сумма</th>' : ''}</tr>${rows}</table>${show ? `<b>С учётом скидки ${money(d.total)}</b>` : ''}${esc(pref.foot || 'Получил ___________________')}</div>`
      const paperCss = `<style>@media print{@page{size:${paper.includes('мм') ? 'auto' : paper + ' ' + (pref.orient === 'Альбомная' ? 'landscape' : 'portrait')}}}</style>`
      sheet('Перед печатью', printBody + primary('printlabels', 'Печать или PDF', 'Printer'))
      printBody = paperCss + printBody
      break
    }
    case 'searchscan':
      manual()
      break
    default:
      return false
  }
  return true
}
function extraForm(k, f) {
  if (k === 'addprice') {
    if (tariffs().includes(f.name)) return fail('Это название уже занято.')
    const values = Object.fromEntries(
      active().map((p) => [p.id, +f.base === -1 ? 0 : round(sell(p, +f.base) * (1 - f.cut / 100))]),
    )
    ;(db.rates ??= []).push({ name: f.name, values })
    priceKey = db.rates.length
    record('Создан прайс-лист · ' + f.name)
  } else if (k === 'rate') {
    if (priceKey) db.rates[priceKey - 1].values[part] = round(+f.value)
    else product(part).sell = round(+f.value)
    record('Цена · ' + product(part).name + ' · ' + money(f.value))
  } else if (k === 'printsettings') {
    Object.assign(pref, f)
    save()
  }
  refresh()
}
function graph(data, kind) {
  const values = {}
  for (const d of data) {
    for (const l of d.lines) {
      const key =
        kind === 'daily'
          ? date(d.date)
          : kind === 'monthly'
            ? d.date.slice(0, 7)
            : ['clients', 'vendors'].includes(kind)
              ? db.parties[d.party].name
              : product(l.p).name
      const val = l.q * l.price * (1 - d.discount / 100) * (['back', 'vendor'].includes(d.k) ? -1 : 1)
      values[key] = (values[key] || 0) + val
    }
  }
  const arr = Object.entries(values).sort((a, b) => b[1] - a[1])
  const max = Math.max(1, ...arr.map((a) => Math.abs(a[1])))
  rowsOut = [['Разрез', 'Сумма, ₽'], ...arr.map(([k, v]) => [k, round(v)])]
  return arr.length
    ? box(
        headline(reportNames[kind], money(sum(arr, (x) => x[1]))) +
          arr
            .map(
              ([k, v]) =>
                `<div class="miniChart">${headline(esc(k), `<b>${money(v)}</b>`)}${modeChart ? bar((100 * Math.abs(v)) / max, v < 0 ? 'warn' : '') : ''}</div>`,
            )
            .join('') +
          goLink('chart', modeChart ? 'Скрыть диаграмму' : 'Показать диаграмму'),
      )
    : box(noRows())
}
