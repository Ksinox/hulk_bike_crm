let priceKey = 0,
  modeChart = false
const tariffs = () => ['Розница', ...(db.rates || []).map((x) => x.name)]
const sell = (p, i) => (i ? (db.rates?.[i - 1]?.values[p.id] ?? 0) : p.sell)
const assignedRate = (wh, party = -1) => {
  const selected = db.parties[party]?.tariff ?? db.storeTariffs?.[wh] ?? 0
  return tariffs()[selected] ? selected : 0
}
const customerDiscount = (i) => Number(db.parties[i]?.discount || 0)
function rateBindings() {
  if (!canEdit() || !cashVisible('sale')) return deny()
  sheet(
    'Где применять цены',
    form(
      'rateBindings',
      headline('Склады') +
        db.places
          .map((label, i) =>
            db.placeInfo?.[i]?.hidden
              ? ''
              : sel('wh' + i, esc(label), options(tariffs()), db.storeTariffs?.[i] || 0),
          )
          .join('') +
        (partnerOptions('sale').length
          ? headline('Покупатели') +
            partnerOptions('sale')
              .map(([i, label]) =>
                sel(
                  'party' + i,
                  esc(label),
                  [[-1, 'Как на складе'], ...options(tariffs())],
                  db.parties[i].tariff ?? -1,
                ),
              )
              .join('')
          : ''),
    ),
  )
}
// Подсказка для новой позиции. Прайс покупателя и введённая вручную цена имеют приоритет.
function linePrice(p, tariff = 0, d = doc) {
  if (tariff || !['sale', 'quote'].includes(d?.k)) return sell(p, tariff)
  if (pref.saleRule === 'factor') {
    const qty = p.id != null ? stock(p, d.wh) : 0
    const basis = qty > 0 ? stockValue(p, d.wh) / (100 * qty) : (p.buy ?? 0)
    return round(basis * pref.saleFactor)
  }
  if (pref.saleRule === 'recent' && p.id != null) {
    let latest = null
    for (const x of db.docs) {
      if (
        x.k !== 'sale' ||
        x.wh !== d.wh ||
        x.tariff ||
        !posted(x) ||
        x.date > d.date ||
        x.id < pref.saleSince
      )
        continue
      if (latest && (x.date < latest.date || (x.date === latest.date && x.id <= latest.id))) continue
      if (x.lines.some((l) => l.p === p.id)) latest = x
    }
    if (latest) return latest.lines.find((l) => l.p === p.id).price
  }
  return sell(p, 0)
}
function priceRules() {
  if (!dir()) return deny()
  sheet(
    'Расходная цена',
    form(
      'priceRule',
      sel(
        'rule',
        'Для розничных продаж',
        [
          ['manual', 'Цена из карточки товара'],
          ['factor', 'Приходная цена × коэффициент'],
          ['recent', 'Последняя цена продажи'],
        ],
        pref.saleRule || 'manual',
      ) +
        '<div id="saleFactor">' +
        number('factor', 'Коэффициент', pref.saleFactor || 1.3, 0.01, 1000) +
        '</div><div id="saleHint"></div>',
    ),
  )
  const fields = $('[data-form="priceRule"]').elements
  const preview = () => {
    const rule = fields.rule.value
    $('#saleFactor').hidden = fields.factor.disabled = rule !== 'factor'
    $('#saleHint').innerHTML =
      note(
        rule === 'factor'
          ? 'При закупке за ' + money(1000) + ' цена продажи составит ' + money(round(1000 * fields.factor.value)) + '.'
          : rule === 'recent'
            ? 'Запоминаем розничные продажи с момента включения отдельно для каждого склада. До первой продажи берём цену товара.'
            : 'Цена берётся из карточки товара.',
      ) + note('Действует для новых позиций. Отдельный прайс-лист покупателя или склада важнее.')
  }
  fields.rule.onchange = fields.factor.oninput = preview
  preview()
}
function savePriceRule(v) {
  if (!dir()) return deny()
  if (v.rule === 'factor') {
    if (!(+v.factor >= 0.01 && +v.factor <= 1000)) return fail('Коэффициент от 0,01 до 1 000.')
    pref.saleFactor = +v.factor
  }
  if (v.rule === 'recent' && pref.saleRule !== 'recent') pref.saleSince = db.next
  pref.saleRule = v.rule
  save()
  shut()
  render()
}
function setRate(doc, index) {
  const before = doc.tariff || 0
  doc.tariff = index
  for (const l of doc.lines) {
    const p = product(l.p)
    if (!l.manualPrice && (before===-2 || l.price === linePrice(p, before, doc))) l.price = linePrice(p, index, doc)
  }
}
function assignedTo(i) {
  return [
    ...db.places.filter((_, wh) => db.storeTariffs?.[wh] === i),
    ...db.parties.filter((p) => p.tariff === i).map((p) => p.name),
  ]
}
function rateFolder() {
  const present = new Set()
  for (const p of active()) if (aggregate() || folderVisible(p.cat)) {
    present.add(p.cat)
    for (const k of folderLineage(p.cat)) present.add(k)
  }
  const groups = db.groups.filter(c=>present.has(c))
  sheet(
    'Группа товаров',
    card(
      ['Все', ...groups]
        .map((c) =>
          row('rateFolder:' + db.groups.indexOf(c), esc(folderPath(c)), '', 'Folder', c === group ? I('Check', 20) : ''),
        )
        .join(''),
    ),
  )
}
function rateSourceSheet(inCard=false) {
  const sources = tariffs()
  // Выбор источника изменяет только новые цены. Пустой список не наследует скидку.
  sheet(
    'Новый прайс-лист',
    form(
      'addprice',
      inp('name', 'Название', '', 'Для мастерской', 'text', required) +
        '<fieldset class="rateSources"><legend>Начальные цены</legend>' +
        [
          ...sources.map((title, i) => [i, i === 0 ? 'Базовые цены товаров' : title]),
          [-1, 'Пустой прайс-лист'],
        ]
          .map(
            ([i, title]) =>
              '<button class="ratePick" data-source="' +
              i +
              '" type="button" aria-pressed="false">' +
              I(i < 0 ? 'FileText' : i ? 'Copy' : 'Tags', 20) +
              '<span class="grow">' +
              esc(title) +
              (i < 0 ? '<small>Все цены будут ' + money(0) + '</small>' : '') +
              '</span>' +
              I('Check', 20) +
              '</button>',
          )
          .join('') +
        '</fieldset><div hidden>' +
        sel('base', 'Взять цены из', [...options(sources), [-1, 'Пустой прайс-лист']], inCard ? 0 : priceKey) +
        '</div>' +
        number('cut', 'Скидка к источнику, %', 0, 0, 100) +
        '<output class="rateExample"></output>',
      inCard ? 'Выбрать для карточки' : 'Создать прайс-лист',
    ),
  )
  const f = $('[data-form=addprice]'),
    { base, cut } = f.elements
  const refreshSample = () => {
    for (const b of f.querySelectorAll('[data-source]'))
      b.setAttribute('aria-pressed', String(b.dataset.source === base.value))
    const empty = base.value === '-1'
    cut.disabled = empty
    cut.closest('label').hidden = empty
    const sample = active().find((p) => (aggregate() || folderVisible(p.cat)) && sell(p, +base.value) > 0)
    const preview = f.querySelector('output')
    preview.hidden = empty || !sample || !cut.validity.valid || +cut.value < 0
    if (!preview.hidden) {
      const old = sell(sample, +base.value)
      preview.innerHTML =
        '<span>' +
        esc(sample.name) +
        '</span><b>' +
        (+cut.value ? money(old) + ' → ' : '') +
        money(round(old * (1 - cut.value / 100))) +
        '</b>'
    }
  }
  for (const b of f.querySelectorAll('[data-source]'))
    b.onclick = () => {
      base.value = b.dataset.source
      refreshSample()
    }
  base.onchange = cut.oninput = refreshSample
  refreshSample()
}
function rateLabels(index) {
  if (!canEdit()) return ''
  const refs = [
    ...db.places.flatMap((name, wh) =>
      !db.placeInfo?.[wh]?.hidden && (db.storeTariffs?.[wh] ?? 0) === index ? [['Warehouse', name]] : [],
    ),
    ...db.parties.filter((p) => p.tariff === index).map((p) => ['UserRound', p.name]),
  ]
  return refs.length
    ? '<span class="rateTags">' +
        refs.map(([ic, name]) => '<span>' + I(ic, 15) + esc(name) + '</span>').join('') +
        '</span>'
    : ''
}
function rateSummary(name, index) {
  const line = row('pricetab:' + index, esc(name), rateLabels(index), 'Tags')
  if (!index || !canEdit()) return line
  return (
    '<div class="gesture rateSwipe" data-price="' +
    index +
    '"><div class="behind" inert>' +
    icon('listRename:' + index, 'Pencil', 'Переименовать ' + name) +
    icon('listDelete:' + index, 'Trash2', 'Удалить ' + name) +
    '</div><div class="face">' +
    line +
    icon('listOptions:' + index, 'MoreHorizontal', 'Действия · ' + name) +
    '</div></div>'
  )
}
function rateOptions(i) {
  if (!canEdit() || !cashVisible('sale') || !i || !tariffs()[i]) return deny()
  sheet(
    esc(tariffs()[i]),
    card(
      row('listRename:' + i, 'Переименовать', '', 'Pencil') +
        row('rateBindings', 'Где применять', '', 'SlidersHorizontal') +
        row('listDelete:' + i, 'Удалить прайс-лист', '', 'Trash2'),
    ),
  )
}
function openRate(index) {
  if (route !== 'prices' || !cashVisible('sale') || !tariffs()[index]) return deny()
  if (!id) trail.push({ route, id: 0, y: $('.body')?.scrollTop || 0, q: '', g: 'Все' })
  priceKey = index
  go('prices', index + 1, true)
}
function priceList() {
  const titleBar = title('Прайс-листы', '', canEdit() ? addButton('addprice') : '')
  if (!id || !tariffs()[id - 1]) {
    id = 0
    return (
      titleBar +
      card(tariffs().map(rateSummary).join('')) +
      (canEdit()
        ? card(row('rateBindings', 'Где применять', 'Склады и покупатели', 'SlidersHorizontal'))
        : '') +
      (dir()
        ? card(
            row(
              'priceRule',
              'Расходная цена',
              pref.saleRule === 'factor'
                ? 'Приходная × ' + num(pref.saleFactor)
                : pref.saleRule === 'recent'
                  ? 'Последняя цена продажи'
                  : 'Из карточки товара',
              'Tags',
            ) + row('defaultPaid','Статус нового документа',pref.defaultPaid?'Оплачен':'Не оплачен','Wallet')+
            row('currencyPrefs', 'Валюта', formatValue(1250, 'screen'), 'Banknote'),
          )
        : '')
    )
  }
  priceKey = id - 1
  const name = tariffs()[priceKey]
  return (
    title(esc(name),'',icon('print','Printer','Распечатать') + (canEdit()?addButton('addprice'):'')) +
    (canEdit() && tariffs().length > 1
      ? '<div class="priceControls">' +
        btn('rateBindings', 'Где применять', 'SlidersHorizontal', 'link') +
        (priceKey
          ? icon('rateEdit:' + priceKey, 'Pencil', 'Переименовать прайс-лист') +
            icon('deleteRate', 'Trash2', 'Удалить прайс-лист')
          : '') +
        '</div>'
      : '') +
    (canEdit() && tariffs().length > 1 ? rateLabels(priceKey) : '') +
    '<div class="priceQuery">' + lookupBar() + '</div>' + rateArea()
  )
}
function extraAction(a, s, n) {
  if (
    ['rateEdit', 'rateBindings', 'addprice', 'deleteRate', 'dropRate', 'rate'].includes(a) &&
    (!canEdit() || !cashVisible('sale'))
  )
    return deny()
  switch (a) {
    case 'listOptions':
      rateOptions(n)
      return true
    case 'listRename':
    case 'listDelete':
      if (route !== 'prices' || id || !canEdit() || !cashVisible('sale') || !tariffs()[n] || n === 0)
        return deny()
      priceKey = n
      return extraAction(a === 'listRename' ? 'rateEdit' : 'deleteRate', s, n)
    case 'rateGroup':
      return rateFolder() || true
    case 'rateEnter':
    case 'rateFolder':
    case 'rateFlat':
      if (route !== 'prices' || !id || !cashVisible('sale')) return deny()
      if (a !== 'rateFlat') { enterRateFolder(n); return true }
      pref['rateFlat' + role] = !rateFlat()
      save()
      updateRateRows()
      $('[data-a=rateFlat]')?.focus({preventScroll:true})
      return true
    case 'rateEdit':
      if (!n || priceKey !== n || !tariffs()[n]) return deny()
      sheet(
        'Изменить прайс-лист',
        form(
          'rateRename',
          '<input type="hidden" name="key" value="' +
            n +
            '">' +
            inp('name', 'Название', tariffs()[n], '', 'text', required),
        ),
      )
      return true
    case 'rateBindings':
      rateBindings()
      return true
    case 'deleteRate': {
      if (!priceKey || !tariffs()[priceKey]) return deny()
      const refs = assignedTo(priceKey)
      confirmSheet(
        'Удалить «' + esc(tariffs()[priceKey]) + '»?',
        (refs.length
          ? 'Назначен для ' + esc(refs.join(', ')) + '. Для них снова будут действовать цены по умолчанию. '
          : '') + 'Проведённые документы сохранят свои цены.',
        'dropRate:' + priceKey,
        'Удалить',
      )
      return true
    }
    case 'dropRate': {
      if (n !== priceKey || !priceKey || !tariffs()[n]) return deny()
      if (db.drafts?.some((d) => d.tariff === n))
        return fail('Этот прайс-лист выбран в черновике. Сначала измените цены в нём.')
      const name = tariffs()[n]
      db.rates.splice(n - 1, 1)
      for (const [w, i] of Object.entries(db.storeTariffs || {}))
        db.storeTariffs[w] = i === n ? 0 : i > n ? i - 1 : i
      for (const p of db.parties) {
        if (p.tariff === n) delete p.tariff
        else if (p.tariff > n) p.tariff--
      }
      for (const d of db.drafts || []) if (d.tariff > n) d.tariff--
      priceKey = 0
      record('Удалён прайс-лист · ' + name)
      if (id && trail.at(-1)?.route === 'prices') {
        shut()
        back()
      } else {
        id = 0
        refresh()
      }
      return true
    }
    case 'pricetab':
      openRate(n)
      break
    case 'addprice':
      rateSourceSheet()
      break
    case 'rate':
      part = n
      sheet(
        'Изменить цену',
        row('', esc(product(n).name), esc(tariffs()[priceKey]), art(product(n))) +
          form('rate', number('value', currencyLabel('Цена продажи'), sell(product(n), priceKey))),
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
    case 'searchscan':
      manual()
      break
    default:
      return false
  }
  return true
}
function extraForm(k, f) {
  if (['rateBindings', 'addprice', 'rate'].includes(k) && (!canEdit() || !cashVisible('sale'))) return deny()
  if (k === 'rateRename') {
    if (!canEdit() || !cashVisible('sale') || !priceKey || priceKey !== +f.key || !tariffs()[priceKey])
      return deny()
    const value = f.name.trim()
    if (
      !value ||
      tariffs().some((x, i) => i !== priceKey && x.toLocaleLowerCase('ru') === value.toLocaleLowerCase('ru'))
    )
      return fail('Укажите уникальное название.')
    const old = tariffs()[priceKey]
    db.rates[priceKey - 1].name = value
    record('Переименован прайс-лист · ' + old + ' → ' + value)
  } else if (k === 'rateBindings') {
    const wh = { ...db.storeTariffs }
    const parties = []
    for (const [key, value] of Object.entries(f)) {
      if (!tariffs()[+value] && !(key.startsWith('party') && value === '-1'))
        return fail('Проверьте выбранные цены.')
      if (key.startsWith('wh')) wh[key.slice(2)] = +value
      else parties.push([db.parties[+key.slice(5)], +value])
    }
    db.storeTariffs = wh
    for (const [p, i] of parties)
      if (i < 0) delete p.tariff
      else p.tariff = i
    record('Назначены прайс-листы складов и покупателей')
  } else if (k === 'addprice') {
    if (+f.base !== -1 && (!tariffs()[+f.base] || !Number.isFinite(+f.cut) || +f.cut < 0 || +f.cut > 100))
      return fail('Выберите источник и скидку от 0 до 100%.')
    f.name = f.name.trim()
    if (!f.name || tariffs().some((x) => x.toLocaleLowerCase('ru') === f.name.toLocaleLowerCase('ru')))
      return fail('Это название уже занято.')
    const values = Object.fromEntries(
      db.items
        .filter((p) => !p.hidden && !p.equipment)
        .map((p) => [p.id, +f.base === -1 ? 0 : round(sell(p, +f.base) * (1 - f.cut / 100))]),
    )
    if ($('dialog').bindingHost) return resumeBoundForm({name:f.name,values})
    ;(db.rates ??= []).push({ name: f.name, values })
    priceKey = db.rates.length
    record('Создан прайс-лист · ' + f.name)
    return openRate(priceKey)
  } else if (k === 'rate') {
    if (priceKey) db.rates[priceKey - 1].values[part] = round(+f.value)
    else product(part).sell = round(+f.value)
    record('Цена · ' + product(part).name + ' · ' + money(f.value))
  }
  refresh()
}
// Делим итог документа между строками до фильтрации по группам. Разницу
// от округления учитываем в накопленной доле, чтобы не потерять копейку.
function reportAmounts(d) {
  const gross = d.lines.reduce((a,l)=>a+l.q*l.price,0)
  let amount=0,allocated=0
  return d.lines.map((l,i)=>{
    amount+=l.q*l.price
    const next=i===d.lines.length-1 ? minor(d.total) : gross ? Math.round(minor(d.total)*amount/gross) : 0
    const net=(next-allocated)/100
    allocated=next
    return {...l,net}
  })
}
function graph(data, kind) {
  const values = {}
  for (const d of data) {
    const lines=kind==='items' && group!=='Все' ? d.lines : reportAmounts(d)
    for (const l of lines) {
      const key =
        kind === 'daily'
          ? date(d.date)
          : kind === 'monthly'
            ? d.date.slice(0, 7)
            : ['clients', 'vendors'].includes(kind)
              ? db.parties[d.party].name
              : product(l.p).name
      const val = l.net * (['back', 'vendor'].includes(d.k) ? -1 : 1)
      values[key] = (values[key] || 0) + val
    }
  }
  const arr = Object.entries(values).sort((a, b) => b[1] - a[1])
  const max = Math.max(1, ...arr.map((a) => Math.abs(a[1])))
  rowsOut = [['Разрез', currencyLabel('Сумма', true)], ...arr.map(([k, v]) => [k, round(v)])]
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
