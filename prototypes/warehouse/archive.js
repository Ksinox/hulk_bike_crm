// Файлы учебной базы не содержат PIN, не запрашивают доступ к облаку и не затрагивают CRM.
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
const archiveLimit = 12 * 1024 * 1024
let stockImport = null
function archiveRows() {
  return (
    block(
      'База данных',
      row('arcSave', 'Сохранить данные', 'Все склады и фотографии · JSON', 'Download') +
        row('arcLoad', 'Восстановить данные', 'Из файла Халк Байк', 'FolderOpen') +
        row('arcCheck', 'Проверить данные', 'Документы, остатки и состав комплектов', 'ShieldCheck'),
    ) +
    block(
      'Изображения товаров',
      row('arcPhotos', 'Сохранить изображения', 'Оригиналы и дополнительные снимки · ZIP', 'Images') +
        row('arcReadPhotos', 'Восстановить изображения', 'Для совпавших товаров', 'RotateCcw'),
    ) +
    '<input type="file" id="arcInput" hidden accept=".json,application/json"><input type="file" id="arcImageInput" hidden accept=".zip,application/zip">'
  )
}
function archiveAssert(condition, text = 'Неверный формат копии склада.') {
  if (!condition) throw Error(text)
}
function archiveSafe(data, depth = 0) {
  archiveAssert(depth < 24)
  if (typeof data === 'number') archiveAssert(Number.isFinite(data))
  if (typeof data === 'string') {
    archiveAssert(!/[<>\u0000]/.test(data), 'В файле есть неподдерживаемые символы. Проверьте копию.')
    return
  }
  if (data === null || typeof data !== 'object') return
  for (const [k, v] of Object.entries(data)) {
    archiveAssert(!['__proto__', 'constructor', 'prototype'].includes(k) && !/[<>"'\u0000]/.test(k))
    archiveSafe(v, depth + 1)
  }
}
const pictureData = /^data:image\/(?:jpeg|png|gif|webp);base64,[A-Za-z0-9+/]+=*$/
function checkStockData(data, external = false) {
  if (external) archiveSafe(data)
  const array = Array.isArray,
    num = (n) => Number.isFinite(n) && n >= 0,
    txt = (s) => typeof s === 'string'
  const named = (v) => txt(v.name) && v.name.trim()
  archiveAssert(
    data &&
      ['items', 'places', 'groups', 'docs', 'parties', 'expenses', 'log', 'cart'].every((k) =>
        array(data[k]),
      ) &&
      data.settings &&
      typeof data.settings === 'object' &&
      !array(data.settings),
  )
  archiveAssert(data.settings.qtyDigits==null || (Number.isInteger(data.settings.qtyDigits) && data.settings.qtyDigits>=0 && data.settings.qtyDigits<=10))
  archiveAssert(data.settings.defaultPaid==null || typeof data.settings.defaultPaid==='boolean')
  archiveAssert(data.settings.negativeSale==null || typeof data.settings.negativeSale==='boolean')
  if (data.sequenceStart != null)
    archiveAssert(
      Number.isSafeInteger(data.sequenceStart) && data.sequenceStart > 0 && data.sequenceStart <= data.next,
    )
  const { items, places, docs, settings } = data,
    ids = new Set()
  const store = (i) => Number.isInteger(i) && i >= 0 && i < places.length
  const exists = (i) => Number.isInteger(i) && i >= 0 && i < items.length
  archiveAssert(
    store(data.wh) &&
      places.every(txt) &&
      data.groups.every(txt) &&
      array(settings.stars) &&
      array(settings.quick),
  )
  archiveAssert(data.parties.every(named) && data.expenses.every((e) => num(e.amount) && store(e.wh)))
  for (const key of ['rates', 'printForms', 'columns', 'drafts', 'units', 'tags'])
    if (data[key] != null) archiveAssert(array(data[key]))
  archiveAssert(data.log.every((l) => txt(l.t) && txt(l.who) && txt(l.at)))
  for (const key of ['items', 'places', 'groups', 'docs', 'parties', 'expenses', 'log', 'cart']) {
    archiveAssert(data[key].length <= 50000)
  }
  if (data.folderInfo != null) {
    const keys = new Set(data.groups), codes = new Set(items.flatMap(codeList))
    archiveAssert(typeof data.folderInfo === 'object' && !array(data.folderInfo) && keys.size === data.groups.length)
    const checked = new Set()
    for (const [k, x] of Object.entries(data.folderInfo)) {
      archiveAssert(k && keys.has(k) && !Object.hasOwn(Object.prototype,k) && x && (x.name === undefined || named(x)) &&
        (x.parent === undefined || txt(x.parent)) && txt(x.code) && (!x.code || !codes.has(x.code)) &&
        (!x.photo || pictureData.test(x.photo)) &&
        array(x.stores) && x.stores.every(store) && (x.all === undefined || typeof x.all === 'boolean') &&
        (x.parent || x.all || x.stores.length), 'Проверьте данные группы и доступные склады.')
      if (x.code) codes.add(x.code)
      const path = new Set()
      let cursor = k
      while (cursor && !checked.has(cursor)) {
        const node = folderData(cursor, data)
        archiveAssert(node && !path.has(cursor), 'Проверьте вложенность групп.')
        path.add(cursor)
        cursor = node.parent
      }
      for (const key of path) checked.add(key)
    }
  }
  const done = new Set(),
    pending = new Set()
  function parts(i) {
    if (done.has(i)) return
    archiveAssert(!pending.has(i) && pending.size < 80, 'Цикл в составе комплекта.')
    pending.add(i)
    for (const l of items[i].kit || []) {
      archiveAssert(exists(l.p) && l.q > 0 && num(l.q), 'Проверьте состав комплекта.')
      parts(l.p)
    }
    pending.delete(i)
    done.add(i)
  }
  items.forEach((p, i) => {
    archiveAssert(
      i === p.id &&
        named(p) &&
        txt(p.sku) &&
        txt(p.code) &&
        txt(p.unit) &&
        array(p.stock) &&
        p.stock.length === places.length &&
        p.stock.every((q,w)=>num(q)||validSavedDeficit(data,p,w,q)) &&
        num(p.buy) &&
        num(p.sell),
      'Проверьте карточки и остатки товаров.',
    )
    archiveAssert(!p.gallery || array(p.gallery))
    archiveAssert(
      photosOf(p).length <= 9 && photosOf(p).every((x) => pictureData.test(x)),
      'Проверьте фотографии товаров.',
    )
    parts(i)
  })
  for (const d of [...docs, ...(data.drafts || [])]) {
    archiveAssert(
      Object.hasOwn(types, d.k) && store(d.wh) && array(d.lines) && /^\d{4}-\d{2}-\d{2}$/.test(d.date),
      'Проверьте тип, склад и дату документа.',
    )
    if (d.assembly != null) archiveAssert(validAssemblySnapshot(d, items), 'Состав сборки расходится со списанием.')
    if (d.customNo != null) archiveAssert(customNumberValid(d.customNo), 'Проверьте номер документа.')
    if (d.k === 'move') archiveAssert(store(d.to) && d.wh !== d.to)
    for (const l of d.lines)
      archiveAssert(
        exists(l.p) && num(l.q) && num(l.price ?? 0) && num(l.buy ?? 0),
        'Ошибка в строке документа.',
      )
  }
  archiveAssert(Number.isSafeInteger(data.next) && data.next > 0)
  for (const d of docs) {
    archiveAssert(
      Number.isSafeInteger(d.id) && d.id > 0 && d.id < data.next && !ids.has(d.id),
      'Проверьте нумерацию документов.',
    )
    if (d.serialNo != null) archiveAssert(Number.isSafeInteger(d.serialNo) && d.serialNo > 0)
    ids.add(d.id)
    if (d.payments != null) archiveAssert(
      array(d.payments) && payable(d.k) && d.payments.every(x => validDocPayment(d, x)) &&
        sum(d.payments, x => x.v) <= d.paid,
      'Проверьте даты и суммы платежей по документу.'
    )
    archiveAssert(num(d.total) && num(d.paid) && d.paid <= d.total, 'Проверьте суммы документов и оплат.')
  }
  const byId = new Map(docs.map((d) => [d.id, d]))
  for (const d of docs) {
    for (const l of d.lines) if(l.sourceDoc!=null)archiveAssert(d.returnPool && d.origin && byId.get(l.sourceDoc)?.k===sourceKind(d.k) && byId.get(l.sourceDoc).lines.some(x=>x.p===l.p))
    if (d.prepared == null) continue
    archiveAssert(
      d.k === 'kit' &&
        Array.isArray(d.prepared) &&
        new Set(d.prepared).size === d.prepared.length &&
        d.prepared.every((id) => id < d.id && byId.get(id)?.k === 'kit' && byId.get(id).wh === d.wh),
      'Проверьте связи между сборками.',
    )
  }
  archiveAssert(
    docs.every(
      (d) =>
        (!d.origin || ids.has(d.origin)) &&
        (!d.source || ids.has(d.source)) &&
        (!d.fulfilled || ids.has(d.fulfilled)),
    ),
    'Нарушена связь между документами.',
  )
  archiveAssert(data.cart.every((l) => exists(l.p) && num(l.q)))
  return data
}
function archiveSummary(data) {
  return bill([
    ['Складов', data.places.length],
    ['Товары на всех складах', data.items.filter((p) => !p.hidden && !p.equipment).length],
    data.items.some((p) => p.equipment && !p.hidden) && [
      'Карточки экипировки',
      data.items.filter((p) => p.equipment && !p.hidden).length,
    ],
    data.items.some((p) => p.hidden) && ['Архив товаров', data.items.filter((p) => p.hidden).length],
    ['Складские документы', data.docs.filter((d) => !order(d.k)).length],
    data.docs.some((d) => order(d.k)) && ['Заказы', data.docs.filter((d) => order(d.k)).length],
    data.drafts?.length > 0 && ['Черновики', data.drafts.length],
    ['Фотографий товаров', data.items.reduce((s, p) => s + photosOf(p).length, 0)],
  ])
}
const imageMatch = (p) => [p.id, p.sku, p.code, p.name]
const archiveAllowed = () => dir() && route === 'backup' && !overlay.open
async function stockAlbum(data) {
  const files = Object.create(null),
    entries = []
  for (const p of data.items) {
    const names = []
    for (const img of photosOf(p)) {
      archiveAssert(pictureData.test(img), 'Проверьте формат фотографий.')
      const name = 'product-' + p.id + '-' + names.length + '.' + img.slice(11, img.indexOf(';'))
      const bytes = Uint8Array.from(atob(img.split(',')[1]), (c) => c.charCodeAt(0))
      files[name] = bytes
      names.push(name)
    }
    if (names.length) entries.push({ key: imageMatch(p), names })
  }
  archiveAssert(entries.length, 'В каталоге пока нет фотографий товаров.')
  files['index.json'] = strToU8(JSON.stringify({ format: 'hulk-images-1', entries }))
  const bytes = zipSync(files, { level: 0 })
  if (!archiveAllowed()) return
  if (!window.WarehousePreview)
    return pfShare('Фото-склада-' + day() + '.zip', bytes, 'application/zip', false)
  const reader = new FileReader()
  reader.onload = () => {
    if (archiveAllowed())
      window.WarehousePreview.exportFile(
        'Фото-склада-' + day() + '.zip',
        reader.result.split(',')[1],
        'application/zip',
        false,
      )
  }
  reader.onerror = () => fail('Не удалось сохранить фотографии.')
  reader.readAsDataURL(new Blob([bytes]))
}
async function readAlbum(file, data) {
  let size = 0,
    count = 0
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (f) => {
      size += f.originalSize
      archiveAssert(
        ++count <= 10000 &&
          size <= archiveLimit &&
          f.compression === 0 &&
          f.size === f.originalSize &&
          /^(index\.json|product-\d+-\d\.(png|webp|jpeg|gif))$/.test(f.name),
        'Выберите ZIP с фотографиями из Халк Байк.',
      )
      return true
    },
  })
  archiveAssert(files['index.json'], 'Нет списка фотографий Халк Байк.')
  const { format, entries } = JSON.parse(strFromU8(files['index.json']))
  archiveAssert(format === 'hulk-images-1' && Array.isArray(entries))
  let restored = 0,
    skipped = 0,
    photos = 0
  const seen = new Set()
  for (const { key, names } of entries) {
    const p = data.items[key[0]]
    if (!p || JSON.stringify(key) !== JSON.stringify(imageMatch(p))) {
      skipped++
      continue
    }
    archiveAssert(!seen.has(p.id) && Array.isArray(names) && names.length >= 1 && names.length <= 9)
    seen.add(p.id)
    const pics = []
    for (const [i, name] of names.entries()) {
      const bytes = files[name]
      archiveAssert(
        name.startsWith('product-' + p.id + '-' + i + '.') && bytes && bytes.length < 1600000,
        'Фотография повреждена или отсутствует.',
      )
      const mime = 'image/' + name.split('.')[1]
      const blob = new Blob([bytes], { type: mime })
      const bitmap = await createImageBitmap(blob)
      bitmap.close()
      const pic = await new Promise((ok, no) => {
        const reader = new FileReader()
        reader.onload = () => ok(reader.result)
        reader.onerror = no
        reader.readAsDataURL(blob)
      })
      pics.push(pic)
      photos++
    }
    p.photo = pics[0]
    p.gallery = pics.slice(1)
    restored++
  }
  archiveAssert(restored > 0, 'В архиве нет фотографий для товаров этого каталога.')
  return bill([
    ['Товаров совпало', restored],
    ['Фотографий', photos],
    ['Пропущено товаров', skipped],
  ])
}
function stockArchiveAction(a) {
  if (!archiveAllowed()) return deny()
  if (snapshotJob) return toast('Дождитесь окончания копирования')
  if (a === 'arcLoad' || a === 'arcReadPhotos')
    return $(a === 'arcLoad' ? '#arcInput' : '#arcImageInput').click()
  if (a === 'arcPhotos') return stockAlbum(db).catch((e) => fail(e.message))
  if (a === 'arcApply') return applyArchive()
  try {
    checkStockData(db)
    if (a === 'arcCheck')
      return sheet('Проверка пройдена', archiveSummary(db) + primary('shut', 'Готово', 'Check'))
    if (a === 'arcSave') {
      const copy = { kind: 'manual', id: Date.now(), data: db }
      checkStockData(JSON.parse(JSON.stringify(db)), true)
      return pfShare('Склад-' + copy.id + '.json', JSON.stringify(copy), 'application/json', false)
    }
  } catch (err) {
    fail(err.message)
  }
}
async function readArchive(input) {
  const file = input.files[0]
  input.value = ''
  if (!file || !archiveAllowed() || snapshotJob) return
  const before = db,
    isAlbum = input.id === 'arcImageInput',
    current = JSON.stringify(before)
  snapshotJob = true
  try {
    archiveAssert(file.size < archiveLimit, 'Выберите файл меньше 12 МБ.')
    let copy, summary
    if (isAlbum) {
      copy = JSON.parse(current)
      summary = await readAlbum(file, copy)
    } else {
      const value = JSON.parse(await file.text())
      archiveAssert(
        value &&
          Number.isSafeInteger(value.id) &&
          value.id > 0 &&
          ['manual', 'auto', 'undo'].includes(value.kind),
      )
      copy = checkStockData(value.data, true)
      summary = note('Копия от ' + snapshotTitle(value.id)) + archiveSummary(copy)
      for (const k of [
        'mayStock',
        'negativeSale',
        'defaultPaid',
        'canFiles',
        'price',
        'canCount',
        'cost',
        'copyEvery',
        'nextCopy',
        'copyTime',
      ])
        copy.settings[k] = pref[k]
      copy.offline = before.offline
    }
    if (!archiveAllowed() || before !== db || !input.isConnected) return
    sheet(
      isAlbum ? 'Восстановить фотографии?' : 'Восстановить склад?',
      summary +
        note(
          (isAlbum
            ? 'Заменим только фото совпавших товаров. '
            : 'Заменим все данные учебного склада. Права и PIN сохранятся. ') +
            'Сначала сохраним копию для отмены.',
          'warn',
        ) +
        primary('arcApply', 'Восстановить', 'RotateCcw') +
        goLink('shut', 'Отмена'),
      'arcConfirm',
    )
    stockImport = { before, current, copy, isAlbum }
  } catch (e) {
    if (input.isConnected && archiveAllowed())
      fail(
        e instanceof SyntaxError
          ? 'Выберите файл копии Халк Байк.'
          : e.message || 'Не удалось открыть архив.',
      )
  } finally {
    snapshotJob = false
  }
}
async function applyArchive() {
  if (!stockImport || modal !== 'arcConfirm' || !archiveAllowed() || snapshotJob) return
  const pending = stockImport
  const { before, current, copy, isAlbum } = pending
  snapshotJob = true
  try {
    if (before !== db || current !== JSON.stringify(before))
      return fail('Склад изменился. Откройте копию заново.')
    await createStockCopy('undo')
    if (
      stockImport !== pending ||
      !archiveAllowed() ||
      modal !== 'arcConfirm' ||
      before !== db ||
      current !== JSON.stringify(before)
    )
      return
    const next = {
      ...copy,
      log: [
        {
          who: user(),
          t: isAlbum ? 'Восстановлены фото товаров из ZIP' : 'Склад восстановлен из файла',
          at: date(day()) + ' · ' + time(),
        },
        ...copy.log,
      ],
    }
    localStorage.setItem('hb-stock-model-v1', JSON.stringify(next))
    db = next
    pref = db.settings
    priceKey = 0
    root()
    toast(isAlbum ? 'Фотографии восстановлены' : 'Склад восстановлен')
  } catch {
    fail('Данные не изменены. Проверьте свободное место.')
  } finally {
    snapshotJob = false
  }
}

// Номер для человека задаётся отдельно. Связи с оплатами и возвратами остаются на неизменном id.
const serialKey = (value) =>
  String(value)
    .trim()
    .toUpperCase()
    .replace(/^0+(?=[0-9]+$)/, '')
function sameSeries(d, kind) {
  return d.k === kind && d.id >= (db.sequenceStart || 1)
}
function upcomingNumber(kind, id = db.next) {
  const serials = db.docs.filter((d) => sameSeries(d, kind))
  let next = db.sequenceStart
    ? 1 + serials.filter((d) => !d.customNo).length
    : id - db.docs.filter((d) => d.customNo).length
  const used = new Set(serials.map((d) => serialKey(docNumber(d).slice(1))))
  while (used.has(String(next))) next++
  return next
}
function customNumberValid(value) {
  return typeof value === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} ._/-]{0,31}$/u.test(value)
}
function serialIssue(d) {
  if (d.customNo === undefined) return ''
  if (!customNumberValid(d.customNo)) return 'Введите номер до 32 знаков. Начните с буквы или цифры.'
  const equal = (x) => serialKey(docNumber(x).slice(1)) === serialKey(d.customNo)
  if (
    db.docs.some((x) => sameSeries(x, d.k) && equal(x)) ||
    db.drafts?.some((x) => x.temp !== d.temp && x.k === d.k && x.customNo && equal(x))
  )
    return 'Этот номер уже занят. Введите другой номер.'
  return ''
}
function numberInput(d) {
  const value = d.customNo ?? String(upcomingNumber(d.k)).padStart(6, '0')
  const issue = serialIssue(d)
  return (
    inp(
      'serial',
      '№ документа',
      value,
      'Номер',
      'text',
      'autocomplete="off" maxlength="32" aria-describedby="serialError" aria-invalid="' + !!issue + '"',
    ) +
    '<span ' +
    (issue ? '' : 'hidden') +
    ' id="serialError" role="alert">' +
    esc(issue) +
    '</span>'
  )
}
function checkNumber() {
  const issue = serialIssue(doc)
  if (!issue) return true
  if ($('dialog').open) shut()
  if (doc.folded) {
    doc.folded = false
    refresh()
  }
  const field = $('main [name=serial]')
  if (field) {
    field.focus()
    field.setAttribute('aria-invalid', 'true')
  }
  return false
}
function resetScreen(kind) {
  if (!dir() || snapshotJob || overlay.open) return deny()
  if (kind === 'numbers' && route === 'setup') {
    return sheet(
      'Сбросить нумерацию?',
      note(
        'Следующий документ каждого вида получит №000001. Старые номера сохранятся и могут повториться.',
        'warn',
      ) +
        primary('runReset:numbers', 'Начать с первого номера', 'RotateCcw') +
        goLink('shut', 'Отмена'),
      'stockReset:numbers',
    )
  }
  if (!['documents', 'base'].includes(kind) || route !== 'backup') return deny()
  const all = kind === 'base'
  sheet(
    all ? 'Очистить учебный склад?' : 'Удалить документы?',
    archiveSummary(db) +
      note(
        all
          ? 'Будут удалены все учебные товары, склады, документы и справочники. Останется один пустой склад.'
          : 'Удалятся документы, заказы, затраты и черновики. Остатки товаров станут нулевыми. Карточки, фото и справочники сохранятся.',
        'warn',
      ) +
      note('Перед очисткой создадим копию для отмены. Рабочая CRM не изменится.') +
      form(
        'stockReset',
        '<label class="stockConfirm"><input type="checkbox" name="confirm" required>Подтверждаю удаление</label>',
        all ? 'Очистить склад' : 'Удалить документы',
      ) +
      goLink('shut', 'Отмена'),
    'stockReset:' + kind,
  )
}
async function runReset(kind) {
  if (!dir() || overlay.open || snapshotJob || modal !== 'stockReset:' + kind) return
  if (kind === 'numbers' && route === 'setup') {
    const next = {
      ...db,
      sequenceStart: db.next,
      log: [{ who: user(), t: 'Сброшена нумерация документов', at: date(day()) + ' · ' + time() }, ...db.log],
    }
    try {
      localStorage.setItem('hb-stock-model-v1', JSON.stringify(next))
    } catch {
      return fail('Нумерация не изменена. Проверьте свободное место.')
    }
    db = next
    generalStock()
    return toast('Новые номера начнутся с 000001')
  }
  if (!archiveAllowed() || !['base', 'documents'].includes(kind) || !$('dialog [name=confirm]:checked'))
    return
  const before = db,
    check = $('dialog [name=confirm]'),
    current = JSON.stringify(db)
  snapshotJob = true
  try {
    await createStockCopy('undo')
    if (
      !archiveAllowed() ||
      !check.isConnected ||
      !check.checked ||
      before !== db ||
      current !== JSON.stringify(before)
    )
      return
    const all = kind === 'base'
    const next = all
      ? {
          items: [],
          groups: ['Без группы'],
          places: ['Основной склад'],
          wh: 0,
          parties: [],
          settings: { ...seed().settings, trained: true },
          offline: db.offline,
          next: db.next,
        }
      : structuredClone(db)
    if (all)
      for (const k of [
        'mayStock',
        'negativeSale',
        'defaultPaid',
        'canFiles',
        'price',
        'canCount',
        'cost',
        'copyEvery',
        'nextCopy',
        'copyTime',
      ])
        next.settings[k] = pref[k]
    else for (const item of next.items) if (!item.equipment) item.stock.fill(0)
    Object.assign(next, {
      cart: [],
      job: '',
      memo: '',
      docs: [],
      drafts: [],
      expenses: [],
      valuation: {},
      sequenceStart: db.next,
      log: [
        {
          who: user(),
          t: all ? 'Очищен учебный склад' : 'Удалены документы и обнулены остатки товаров',
          at: date(day()) + ' · ' + time(),
        },
      ],
    })
    checkStockData(next)
    localStorage.setItem('hb-stock-model-v1', JSON.stringify(next))
    db = next
    pref = db.settings
    priceKey = 0
    allStores = false
    root()
    toast('Для отмены откройте резервные копии')
  } catch {
    fail('Очистка отменена. Не удалось завершить сохранение.')
  } finally {
    snapshotJob = false
  }
}
