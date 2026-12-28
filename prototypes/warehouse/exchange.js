// StoDo 385 указывает A1 даже у заполненных листов. Считаем диапазон по ячейкам
// в копии для чтения, сохраняя пустые столбцы и нумерацию строк исходника.
async function workbookCopy(file) {
  const data = new Uint8Array(await file.arrayBuffer())
  let size=0, changed=false
  const files=unzipSync(data,{filter:e=>{
    size+=e.originalSize
    if(size>32*1024*1024)throw Error('Слишком большой объём распакованных данных.')
    return true
  }})
  for(const path of Object.keys(files)){
    if(!/^xl\/worksheets\/[^/]+\.xml$/i.test(path))continue
    const xml=strFromU8(files[path])
    if(/<!DOCTYPE/i.test(xml))throw Error('Недопустимый формат XML.')
    let maxRow=0,maxCol=0
    for(const [,letters,index] of xml.matchAll(/<(?:\w+:)?c\s[^>]*?\br=["']([A-Z]+)(\d+)["']/g)){
      const col=[...letters].reduce((n,c)=>26*n+c.charCodeAt(0)-64,0)
      maxRow=Math.max(maxRow,Number(index))
      maxCol=Math.max(maxCol,col)
    }
    if(maxRow>1500||maxCol>256)throw Error('Лимит файла — 1500 строк и 256 столбцов.')
    const next=xml.replace(/(<(?:\w+:)?dimension\s[^>]*?\bref=)["'][^"']*["']/,(_,start)=>start+'"A1:'+excelLetters(Math.max(0,maxCol-1))+Math.max(1,maxRow)+'"')
    if(next!==xml){files[path]=strToU8(next);changed=true}
  }
  return new File([changed?zipSync(files,{level:0}):data],file.name,{type:file.type})
}
// Предпросмотр файла хранит только черновик. До явного подтверждения база не меняется.
let book = null
const excelLetters = (n) =>
  (n >= 26 ? excelLetters(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26))
const exchangeFields = () => ({
  name: 'Наименование товара',
  sku: 'Артикул',
  code: 'Штрихкод',
  q: 'Количество',
  cat: 'Группа',
  note: 'Описание',
  unit: 'Единица измерения',
  wh: 'Склад',
  ...Object.fromEntries(xlPictures.map((key, i) => [key, i ? 'Изображение ' + (i + 1) : 'Изображение'])),
  bookQty: 'Учётное количество (инвентаризация)',
  min: 'Минимальный остаток',
  tags: 'Метки',
  place: 'Ячейка',
  expiry: 'Срок годности',
  ...(canCost() ? { buy: 'Цена закупки' } : {}),
  ...(cashVisible('sale') ? { sell: 'Цена продажи' } : {}),
  ...Object.fromEntries(
    [...columnList('goods'),...columnList('docs')]
      .filter((x) => x.excel && x.enabled)
      .map((x) => [x.id, x.scope==='docs'?'Документ · '+x.name:x.name]),
  ),
})
const excelDefaults = () => pref.excelMap || ['name', 'code', 'q']
function exchangeAllowed(kind) {
  return (
    canEdit() &&
    canFiles() &&
    (kind === 'goods' || (['inc', 'count'].includes(kind) && permit(kind) && !aggregate()))
  )
}
function exchangeHome() {
  const allowed = exchangeAllowed('goods')
  return (
    title('Загрузка и выгрузка в Excel') +
    (allowed
      ? card(
          row('xlOpen:goods', 'Загрузить список товаров', 'Без изменения остатков', 'Boxes') +
            (exchangeAllowed('inc')
              ? row('xlOpen:inc', 'Загрузить остатки', 'В приход · ' + esc(warehouse()), 'ArrowDownLeft')
              : '') +
            row('export:template', 'Скачать шаблон', '', 'FileSpreadsheet'),
        ) +
        '<div id="import">' +
        filePicker(true) +
        '</div>'
      : '') +
    block(
      'Выгрузка',
      row('export:items', 'Товары и остатки', esc(warehouse()), 'Download') +
        row('export:docs', 'Документы склада', '', 'Download'),
    ) +
    card(row('xlConfig', 'Формат и столбцы', pref.excelCSV ? 'CSV' : 'Excel · XLSX', 'SlidersHorizontal'))
  )
}
const filePicker = (hidden = false) =>
  '<input type="file" id="xlsx" aria-label="Выбрать таблицу" accept=".xlsx,.csv" ' +
  (hidden ? 'hidden' : '') +
  '>'
function chooseExchange() {
  if (!exchangeAllowed('goods')) return deny()
  sheet(
    'Выберите вариант загрузки',
    card(
      row('xlOpen:goods', 'Список товаров', 'Загрузить карточки без количества', 'Boxes') +
        (exchangeAllowed('inc')
          ? row(
              'xlOpen:inc',
              'Остатки товаров',
              'Создать приход на склад «' + esc(warehouse()) + '»',
              'ArrowDownLeft',
            )
          : ''),
    ),
  )
}
function xlOpen(kind) {
  if (!exchangeAllowed(kind)) return deny()
  const editing = route === 'editor'
  if (editing && (!doc || doc.k !== kind)) return deny()
  book = { kind, editing, wh: db.wh, owner: db, actor: role, source: editing ? doc : null }
  go('xlFile')
  if (quickExcel() && !pref['skipColumnQuestion'+role]) offerImportSetup()
}
function xlFile() {
  if (!book || !exchangeAllowed(book.kind)) return restricted()
  const what = { goods: 'Список товаров', inc: 'Приход', count: 'Инвентаризация' }[book.kind]
  shell(
    title(what + ' из файла', esc(warehouse())) +
      box(
        filePicker(true) +
          (quickExcel()?row('xlConfig','Столбцы файла','','SlidersHorizontal'):'')+
          primary('xlBrowse', 'Выбрать Excel или CSV', 'FolderOpen') +
          btn('export:template', 'Скачать шаблон', 'FileSpreadsheet'),
      ) +
      '<div id="import"></div>',
  )
}
const separators = [
  [';', 'Точка с запятой'],
  [',', 'Запятая'],
  ['\t', 'Табуляция'],
  ['|', 'Вертикальная черта'],
]
function xlConfig() {
  const fields = exchangeFields(),
    map = excelDefaults()
  shell(
    title('Формат и столбцы') +
      card(
        row('xlFormat', 'Формат файла', '', 'FileSpreadsheet', pref.excelCSV ? 'CSV' : 'Excel') +
          (pref.excelCSV
            ? row(
                'xlSeparator',
                'Разделитель',
                '',
                'List',
                separators.find(([v]) => v === pref.excelDelimiter)?.[1] || separators[0][1],
              )
            : '') +
          row('xlHeader', 'Пропустить строк при загрузке', '', 'ArrowDown', String(pref.excelSkip ?? 1))+excelPreference(true),
      ) +
      block(
        'Столбцы файла',
        Object.entries(fields)
          .filter(([k]) => !xlPictures.includes(k))
          .map(([k, t]) =>
            row('xlField:' + k, esc(t), map.includes(k) ? excelLetters(map.indexOf(k)) : 'Не используется'),
          )
          .join(''),
      ) +
      block(
        'Изображения в XLSX',
        row('xlImageSize', 'Размер фото', '', 'Image', xlPictureSize() + ' пикс.') +
          xlPictures
            .map((k) =>
              row(
                'xlField:' + k,
                fields[k],
                map.includes(k) ? excelLetters(map.indexOf(k)) : 'Не используется',
              ),
            )
            .join(''),
      ),
  )
}
function xlSetField(key) {
  const fields = exchangeFields()
  if (!Object.hasOwn(fields, key)) return
  const map = excelDefaults()
  sheet(
    esc(fields[key]),
    card(
      (key !== 'name' ? row('xlBind:' + key + ':-1', 'Не использовать', '', 'X') : '') +
        Array.from({ length: Math.max(26, map.length) }, (_, j) =>
          row(
            'xlBind:' + key + ':' + j,
            excelLetters(j),
            map[j] && map[j] !== key ? esc(fields[map[j]] || 'Занят') : '',
            map[j] === key ? 'Check' : '',
          ),
        ).join(''),
    ) +
      form(
        'xlLetter',
        '<input type="hidden" name="key" value="' +
          esc(key) +
          '">' +
          inp('letter', 'Другой столбец', '', 'Например, AA', 'text', 'required maxlength="2"'),
        'Назначить',
      ),
  )
}
function xlBind(key, j) {
  const map = [...excelDefaults()]
  if (
    !canFiles() ||
    !Object.hasOwn(exchangeFields(), key) ||
    !Number.isInteger(j) ||
    j < -1 ||
    (j < 0 && key === 'name') ||
    j > 255
  )
    return fail('Допустимы столбцы от A до IV.')
  if (j >= 0 && map[j] && map[j] !== key) return fail('Этот столбец уже занят. Сначала освободите его.')
  if (map.includes(key)) map[map.indexOf(key)] = ''
  if (j >= 0) map[j] = key
  pref.excelMap = Array.from(map, (v) => v || '')
  save()
  refresh()
}
function xlTable(items) {
  const keys = exchangeFields(),
    map = excelDefaults()
  const table = [
    map.map((k) => keys[k] || ''),
    ...items.map((p) =>
      map.map((k) =>
        !Object.hasOwn(keys, k)
          ? ''
          : k === 'q' || k === 'bookQty'
            ? stock(p)
            : k === 'wh'
              ? warehouse()
              : k==='cat' ? folderPath(p.cat) : (p[k] ?? ''),
      ),
    ),
  ]
  table.stockPhotos = items.flatMap((p, i) =>
    photosOf(p).flatMap((src, j) => {
      const column = map.indexOf(xlPictures[j])
      return column === -1 ? [] : [{ src, row: i + 1, column }]
    }),
  )
  return table
}
function xlExport(rows, filename) {
  const quote = (v) =>
    '"' +
    String(v ?? '')
      .replace(/^([\s]*[=+@-])/, "'$1")
      .replaceAll('"', '""') +
    '"'
  return pfShare(
    filename + '.csv',
    '\uFEFF' + rows.map((line) => line.map(quote).join(pref.excelDelimiter || ';')).join('\r\n'),
    'text/csv',
    false,
  )
}
function csvData(text, separator) {
  const rows = [],
    line = []
  let val = '',
    quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted && c === '"' && text[i + 1] === '"') {
      val += '"'
      i++
      continue
    }
    if (c === '"' && (quoted || !val)) {
      quoted = !quoted
      continue
    }
    if (!quoted && (c === separator || c === '\r' || c === '\n')) {
      line.push(val)
      val = ''
      if (line.length > 256) throw Error('Максимум 256 столбцов.')
      if (c !== separator) {
        rows.push(line.splice(0))
        if (c === '\r' && text[i + 1] === '\n') i++
      }
      if (rows.length > 1500) throw Error('Разделите файл на части.')
    } else val += c
  }
  if (quoted) throw Error('Не закрыты кавычки в CSV.')
  if (val || line.length) rows.push([...line, val])
  return rows
}
function bookActive(b) {
  return (
    book === b &&
    b.owner === db &&
    b.actor === role &&
    db.wh === b.wh &&
    (!b.editing || b.source === doc) &&
    ['xlFile', 'files', 'xlPreview'].includes(route) &&
    exchangeAllowed(b.kind)
  )
}
async function loadExchange(el) {
  const file = el.files[0]
  if (!file || !el.isConnected || !canFiles()) return
  if (route === 'files') book = { kind: 'goods', wh: db.wh, owner: db, actor: role }
  if (!book || !bookActive(book)) return deny()
  let b = (book = { ...book, file, csv: undefined, pictures: [], sets: {}, index: 0 })
  el.value = ''
  $('#import').insertAdjacentHTML('beforeend', '<span class="xlReading">Чтение файла…</span>')
  try {
    if (file.size > 5 * 1024 * 1024) throw Error('Размер файла до 5 МБ.')
    if (/\.csv$/i.test(file.name)) {
      b.csv = await file.text()
      b.separator=importedSeparator(b.csv)
      b.names = ['CSV']
    } else if (/\.xlsx$/i.test(file.name)) {
      // Читаем все листы и изображения из одной версии книги, даже если исходник меняется.
      b.file = await workbookCopy(file)
      if (!bookActive(b)) return
      b.pictures = await xlReadPhotos(b.file)
      b.names = await readExcel.readSheetNames(b.file)
    } else throw Error('Выберите XLSX или CSV.')
    if (!b.names.length) throw Error('Нет листов.')
    if (!bookActive(b)) return
    $('.xlReading')?.remove()
    await changeSheet(0, true)
  } catch (err) {
    if (bookActive(b)) {
      $('.xlReading')?.remove()
      if (err.name === 'NotReadableError' || err.name === 'NotFoundError') {
        fail('Файл недоступен. Дождитесь окончания загрузки и выберите файл ещё раз.')
      } else fail(err.message || 'Не удалось прочитать файл.')
    }
  }
}
async function changeSheet(j, first = false, restore) {
  const b = book
  if (!b || !bookActive(b) || !b.names[j]) return
  const token = (b.token = Symbol())
  b.busy = true
  if (!first) refresh()
  try {
    if (!b.sets[j]) {
      const rows =
        b.csv !== undefined
          ? csvData(b.csv, b.separator)
          : await readExcel(b.file, { sheet: j + 1 })
      if (!bookActive(b) || token !== b.token) return
      if (rows.length > 1500 || rows.some((r) => r.length > 256))
        throw Error('Лимит файла — 1500 строк и 256 столбцов.')
      const skip = pref.excelSkip ?? 1
      const headings = Object.entries({ ...exchangeFields() }).map(([k, v]) => [v.toLowerCase(), k])
      const dict = new Map([
        ...headings,
        ['название', 'name'],
        ['наименование', 'name'],
        ['штрих-код', 'code'],
        ['остаток', 'q'],
        ['ед.', 'unit'],
        ['цена', 'sell'],
        ['закупка', 'buy'],
      ])
      const header = (rows[skip - 1] || []).map(
        (v) =>
          dict.get(
            String(v || '')
              .trim()
              .toLowerCase(),
          ) || '',
      )
      const source =
        header.includes('name') &&
        (!pref.excelMap || header.every((k, j) => k === '' || k === pref.excelMap[j]))
          ? header
          : excelDefaults()
      const photos = b.pictures[j] || new Map()
      const width = Math.max(
        0,
        ...rows.map((r) => r.length),
        ...[...photos.keys()].map((k) => Number(k.split(':')[1]) + 1),
      )
      const map = Array.from({ length: width }, (_, i) =>
        Object.hasOwn(exchangeFields(), source[i]) ? source[i] : '',
      )
      b.sets[j] = { rows, skip, map, photos, x: 0 }
      b.compact = first && quickExcel() && b.names.length===1 && b.csv===undefined && header.includes('name') && header.every((k,i)=>!k||map[i]===k)
    }
    b.index = j
    b.busy = false
    if (first) go('xlPreview')
    else refresh()
  } catch (err) {
    if (!bookActive(b) || token !== b.token) return
    b.busy = false
    restore?.()
    if (first) fail('Проверьте файл. ' + err.message)
    else {
      refresh()
      fail('Не удалось открыть лист. ' + err.message)
    }
  }
}
function xlColumn(j) {
  const { map } = book.sets[book.index]
  const option = (k, t) => {
    const at = k ? map.indexOf(k) : -1
    return row(
      'xlChoose:' + j + ':' + k,
      esc(t),
      at >= 0 && at !== j ? 'Занят · ' + excelLetters(at) : '',
      k === map[j] ? 'Check' : '',
    )
  }
  sheet(
    'Столбец ' + excelLetters(j),
    card(
      option('', 'Не используется') +
        Object.entries(exchangeFields())
          .map((pair) => option(...pair))
          .join(''),
    ),
  )
}
function xlVolume({ newItems, lines }) {
  const sums = new Map()
  for (const { p, q } of lines) {
    const { unit } = db.items[p] || newItems[p - db.items.length]
    sums.set(unit, (sums.get(unit) || 0) + q)
  }
  return [lines.length + ' поз.', ...Array.from(sums, ([unit, q]) => num(q) + ' ' + esc(unit))].join(' · ')
}
function xlPreview() {
  if (!book || !bookActive(book)) return restricted()
  const b = book
  const label = title('Предпросмотр файла', esc(b.file.name))
  if (b.busy) return shell(label + note('Чтение файла…'))
  const state = b.sets[b.index],
    { map, rows, skip } = state,
    fields = exchangeFields(),
    plan = xlPlan()
  const compact=b.compact&&!plan.errors.length
  const {start,end}=previewRange(state)
  const body = compact?xlQuickSummary(b,plan):
    (b.csv!==undefined?csvOptions('xlDelimiter',b.separator):'')+
    (b.names.length > 1
      ? filter(
          b.names.map((name, i) => [i, name]),
          'xlSheet',
          b.index,
        )
      : '') +
    '<div class="xlGrid" tabindex="0" aria-label="Предпросмотр таблицы"><table><thead><tr><th>№</th>' +
    map
      .map(
        (k, j) =>
          '<th>' +
          excelLetters(j) +
          btn(
            'xlColumn:' + j,
            esc(fields[k] || 'Выберите поле') + I('ChevronDown', 16),
            '',
            k ? 'xlMapped' : '',
          ) +
          '</th>',
      )
      .join('') +
    '</tr></thead><tbody>' +
    rows
      .slice(start,end)
      .map((r,index)=>{
        const i=start+index
        return (
          '<tr class="' +
          (i < skip ? 'skip' : i === skip ? 'first' : '') +
          '"><th>' +
          (i + 1) +
          '</th>' +
          map
            .map(
              (_, j) =>
                '<td>' +
                (state.photos.has(i + ':' + j)
                  ? '<img width="44" height="44" style="object-fit:contain" alt="Фото товара" src="' +
                    state.photos.get(i + ':' + j) +
                    '">'
                  : esc(String(r[j] ?? '').slice(0, 120))) +
                '</td>',
            )
            .join('') +
          '</tr>')
      })
      .join('') +
    '</tbody></table></div>' + previewPages(state,'xl') +
    '<div class="xlSkip"><div class="grow"><b>Пропустить строк</b><small>Строк для импорта · ' +
    Math.max(0, rows.length - skip) +
    '</small></div>' +
    icon('xlMinus', 'Minus', 'Пропускать меньше') +
    '<strong>' +
    skip +
    '</strong>' +
    icon('xlPlus', 'Plus', 'Пропускать больше') +
    '</div>' +
    excelPreference()+
    (plan.errors.length
      ? '<div role="alert" class="xlIssues">' +
        plan.errors
          .slice(0, 4)
          .map((t) => '<p>' + esc(t) + '</p>')
          .join('') +
        (plan.errors.length > 4 ? 'Ещё ошибок · ' + (plan.errors.length - 4) : '') +
        '</div>'
      : bill([
          ['Новых товаров', plan.newItems.length],
          ['Уже в каталоге', plan.matches],
          b.kind !== 'goods' && ['В документе', xlVolume(plan)],
        ]) +
        (b.kind === 'goods'
          ? note('Остатки не изменятся. Карточки с совпавшими кодами будут пропущены.')
          : plan.opening
            ? note(
                'Будет проведён приход на «' + esc(warehouse()) + '». Сумма ' + money(0) + '. Долга поставщику не будет.',
              )
            : note('Новые карточки появятся в каталоге. Остатки изменятся после проведения документа.')))
  shell(
    label + body,
    primary(
      'import',
      b.kind === 'goods'
        ? 'Добавить в каталог'
        : b.editing
          ? 'Добавить в документ'
          : plan.opening
            ? 'Провести приход'
            : 'Создать приход',
      'Check',
    ),
  )
  $('main [data-a=import]').disabled = !!plan.errors.length || !(plan.newItems.length || plan.lines.length)
  if(compact)return
  $('.xlGrid').scrollLeft = state.x
  $('.xlGrid').scrollTop=state.y||0
  $('main [data-a=xlMinus]').disabled = skip <= 0
  $('main [data-a=xlPlus]').disabled = skip >= rows.length - 1
}
function xlPlan() {
  const { kind, index, sets, editing } = book
  const { rows, skip, map } = sets[index]
  const errors = [],
    lines = [],
    newItems = [],
    seen = new Set(),
    used = new Set()
  let matches = 0
  if (wrongDelimiter(book)) errors.push('Проверьте разделитель CSV.')
  if (!rows.length) errors.push('На листе нет строк.')
  else if (!Number.isInteger(skip) || skip < 0 || skip >= rows.length)
    errors.push('Пропустите от 0 до ' + (rows.length - 1) + ' строк.')
  if (rows.length - skip > 500) errors.push('Можно загрузить до 500 строк за один раз.')
  for (const k of ['name', ...(kind === 'goods' ? [] : ['q'])]) {
    if (!map.includes(k)) errors.push('Назначьте столбец для поля «' + exchangeFields()[k] + '».')
  }
  if (errors.length) return { errors }
  const existing = new Map()
  const norm = (v) =>
    String(v || '')
      .trim()
      .toUpperCase()
  for (const p of db.items)
    for (const key of [p.sku, ...codeList(p)].map(norm).filter(Boolean)) {
      if (existing.has(key) && existing.get(key) !== p) existing.set(key, null)
      else existing.set(key, p)
    }
  const folderCodes = new Set(
    Object.values(db.folderInfo || {})
      .map((f) => norm(f.code))
      .filter(Boolean),
  )
  const numCell = (s = '', defaultNumber = 0) =>
    !s ? defaultNumber : /^\d+(?:[.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : NaN
  const cols = columnList('goods').filter((x) => x.excel && x.enabled)
  for (let i = skip; i < rows.length; i++) {
    const row = rows[i]
    if (!row.some((x) => x != null && String(x).trim())) continue
    const error = (text) => errors.push('Строка ' + (i + 1) + ' · ' + text)
    const data = Object.fromEntries(
      map.flatMap((k, j) => {
        if (!k || row[j] == null) return []
        return [[k, row[j] instanceof Date ? row[j].toISOString().slice(0, 10) : String(row[j]).trim()]]
      }),
    )
    const { name, code = '', sku = '', wh = '', cat = '', unit = '', expiry = '' } = data
    if (!code && !sku && name) {
      const key = 'name:' + norm(name)
      if (seen.has(key)) {
        error('Повтор наименования без кода')
        continue
      }
      seen.add(key)
    }
    if (!name || name.length > 200) {
      error('Проверьте наименование')
      continue
    }
    if (wh && wh !== warehouse()) {
      error('В файле указан другой склад')
      continue
    }
    if (code && !/^[\x20-\x7e]{1,48}$/.test(code)) {
      error('Недопустимый штрихкод')
      continue
    }
    if (typeof row[map.indexOf('code')] === 'number' && !Number.isSafeInteger(row[map.indexOf('code')])) {
      error('Задайте штрихкод текстом')
      continue
    }
    const keys = [...new Set([code, sku].filter(Boolean).map(norm))]
    if (keys.some((k) => folderCodes.has(k))) {
      error('Код принадлежит группе')
      continue
    }
    if (keys.some((k) => seen.has(k))) {
      error('Повтор артикула или штрихкода в файле')
      continue
    }
    keys.forEach((k) => seen.add(k))
    const found = [...new Set(keys.filter((k) => existing.has(k)).map((k) => existing.get(k)))]
    if (!keys.length) found.push(...db.items.filter((x) => norm(x.name) === norm(name)))
    if (found.length > 1 || found.includes(null)) {
      error('Коды указывают на разные товары')
      continue
    }
    let p = found[0]
    if (p) {
      if (p.hidden || p.equipment || !active().includes(p) || (!aggregate() && !folderVisible(p.cat))) {
        error('Товар недоступен на этом складе')
        continue
      }
      if (
        (sku && p.sku && norm(sku) !== norm(p.sku)) ||
        (code && !codeList(p).includes(code)) ||
        (unit && unit !== p.unit)
      ) {
        error('Код, артикул или единица не совпадают с карточкой')
        continue
      }
      if (kind !== 'goods' && norm(p.name) !== norm(name)) {
        error('В каталоге у кода другое название · ' + p.name)
        continue
      }
      matches++
    } else {
      const groupKey = db.groups.find((g) => folderPath(g) === cat)
      if ((!groupKey && (folderData(cat) || cat.includes('\\'))) ||
          (groupKey && !aggregate() && !folderVisible(groupKey))) {
        error('Проверьте путь и склад группы')
        continue
      }
      if (cat === 'Экипировка' || (unit && !unitNames().includes(unit))) {
        error('Проверьте группу и единицу измерения')
        continue
      }
      if (
        expiry &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(expiry) ||
          !Number.isFinite(Date.parse(expiry)) ||
          new Date(expiry).toISOString().slice(0, 10) !== expiry)
      ) {
        error('Дата должна быть в формате ГГГГ-ММ-ДД')
        continue
      }
      p = {
        id: db.items.length + newItems.length,
        name,
        sku,
        code,
        cat: groupKey || cat || 'Без группы',
        unit: unit || 'шт.',
        note: data.note || '',
        tags: data.tags || '',
        place: data.place || '',
        min: numCell(data.min),
        buy: numCell(data.buy),
        sell: numCell(data.sell),
        expiry,
        stock: db.places.map(() => 0),
        img: null,
      }
      if (
        (p.min !== 0 && !enteredQty(p, p.min)) ||
        [p.buy, p.sell].some((v) => !Number.isFinite(v) || v > 99999999 || v !== round(v))
      ) {
        error('Проверьте цену и минимальный остаток')
        continue
      }
      for (const col of cols) {
        const v = data[col.id]
        if (!v) continue
        if (
          (col.kind === 'Список значений' && !col.options.includes(v)) ||
          (col.kind === 'Число' && !Number.isFinite(numCell(v))) ||
          (col.kind === 'Дата' && !/^\d{4}-\d{2}-\d{2}$/.test(v))
        )
          error('Проверьте поле «' + col.name + '»')
        else p[col.id] = col.kind === 'Число' ? String(numCell(v)) : v
      }
      const photos = xlPictures.map((k) => sets[index].photos.get(i + ':' + map.indexOf(k))).filter(Boolean)
      if (photos.length) {
        p.photo = photos[0]
        p.gallery = photos.slice(1)
      }
      newItems.push(p)
    }
    if (used.has(p.id) || (editing && doc.lines.some((l) => l.p === p.id))) {
      error('Товар уже добавлен')
      continue
    }
    used.add(p.id)
    if (kind === 'goods') continue
    const q = numCell(data.q, NaN),
      price = kind === 'inc' ? numCell(data.buy, p.buy) : 0
    if (!Number.isFinite(price) || price > 99999999 || price !== round(price)) {
      error('Проверьте цену закупки')
      continue
    }
    if (q !== 0 && !enteredQty(p, q)) {
      error('Проверьте количество и единицу измерения')
      continue
    }
    if (kind === 'count' && data.bookQty && numCell(data.bookQty, NaN) !== stock(p)) {
      error('Учётное количество изменилось. Проверьте остаток на складе')
      continue
    }
    const line={ p: p.id, before: stock(p), q, price, buy: p.buy }
    for (const col of columnList('docs')) {
      const v=data[col.id]
      if (!v || !col.excel || !col.enabled) continue
      if (!columnAllowed(col,kind)) {
        error('Поле «'+col.name+'» отключено для этого документа')
        continue
      }
      if ((col.kind==='Число'&&!Number.isFinite(numCell(v))) || (col.kind==='Дата'&&(!/^\d{4}-\d{2}-\d{2}$/.test(v)||isNaN(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v))) {
        error('Проверьте поле «'+col.name+'»')
        continue
      }
      line[col.id]=col.kind==='Число'?String(numCell(v)):v
    }
    if (q > 0 || kind === 'count' || !editing) lines.push(line)
  }
  if (kind === 'inc' && !editing && lines.some((l) => l.price > 0)) {
    for (let j = lines.length - 1; j >= 0; j--) if (lines[j].q === 0) lines.splice(j, 1)
  }
  if (kind !== 'goods' && !lines.length && !errors.length) errors.push('Нет количества для документа.')
  if (kind === 'goods' && !newItems.length && !matches && !errors.length)
    errors.push('Нет товаров для загрузки.')
  const opening = kind === 'inc' && !editing && lines.length > 0 && lines.every((l) => l.price === 0)
  if (
    opening &&
    db.docs.some(
      (d) =>
        d.opening &&
        !d.cancel &&
        d.wh === db.wh &&
        d.lines.length === lines.length &&
        d.lines.every((line) => lines.some((l) => l.p === line.p && l.q === line.q)),
    )
  )
    errors.push('Такой приход остатков уже проведён. Проверьте документы склада.')
  if (opening && db.offline) errors.push('Для проведения нужна связь.')
  return { newItems, lines, matches, errors, opening }
}
function applyExchange() {
  const b = book
  if (!b || b.busy || !bookActive(b) || route !== 'xlPreview') return
  const plan = xlPlan()
  if (plan.errors.length || (!plan.lines.length && !plan.newItems.length)) return refresh()
  const { kind, editing } = b
  if (editing && doc.k !== kind) return deny()
  if (kind !== 'goods' && pref.closed && (editing ? doc.date : day()) <= pref.closed)
    return fail('Этот период закрыт директором.')
  const nextGroups = [...new Set([...db.groups, ...plan.newItems.map((p) => p.cat)])]
  if (plan.opening) {
    const before = db
    const d = {
      k: 'inc',
      opening: true,
      date: day(),
      time: time(),
      party: -1,
      wh: db.wh,
      who: role,
      lines: plan.lines,
      id: db.next,
      paid: 0,
      discount: 0,
      total: 0,
      note: 'Загрузка остатков · ' + b.file.name,
    }
    db = {
      ...db,
      items: structuredClone(db.items.concat(plan.newItems)),
      groups: nextGroups,
      valuation: { ...db.valuation },
    }
    try {
      const problem = validate(d)
      if (problem || !apply(d)) throw Error(problem || 'Ошибка при расчёте остатка.')
      db.next++
      db.docs = [stampDocument(d), ...db.docs]
      db.log = [
        {
          who: user(),
          at: date(day()) + ' · ' + d.time,
          t: docLabel(d) + ' · ' + d.note + ' · добавлено товаров ' + plan.newItems.length,
        },
        ...db.log,
      ]
      localStorage.setItem('hb-stock-model-v1', JSON.stringify(db))
    } catch (e) {
      db = before
      return fail(e.name === 'QuotaExceededError' ? 'Не хватает места. Изменения отменены.' : e.message)
    }
    book = null
    root('catalog')
    return sheet(
      'Импорт из Excel',
      bill([
        ['Обработано строк', plan.lines.length],
        ['Добавлено товаров', plan.newItems.length],
        ['Уже в каталоге', plan.matches],
      ]) +
        card(row('doc:' + d.id, docLabel(d), esc(warehouse()), 'FileText', String(volumeLabel([d])))) +
        primary('shut', 'Готово', 'Check'),
    )
  }
  const entry = {
    who: user(),
    t:
      'Импорт из ' +
      b.file.name.replace(/[<>]/g, '') +
      ' · новых товаров ' +
      plan.newItems.length +
      ' · совпадений ' +
      plan.matches +
      (kind !== 'goods' ? ' · в черновик ' + plan.lines.length + ' поз.' : ''),
    at: date(day()) + ' · ' + time(),
  }
  const next = { ...db, items: db.items.concat(plan.newItems), groups: nextGroups, log: [entry, ...db.log] }
  try {
    localStorage.setItem('hb-stock-model-v1', JSON.stringify(next))
  } catch {
    return fail('Не хватает места для импорта. Данные не изменены.')
  }
  Object.assign(db, next)
  book = null
  if (kind === 'goods') {
    root('catalog')
    return toast('Добавлено ' + plan.newItems.length + ' · пропущено ' + plan.matches)
  }
  while (['xlPreview', 'xlFile', 'files'].includes(trail.at(-1)?.route)) trail.pop()
  if (editing) back()
  else {
    root()
    newDoc(kind)
    doc.note = 'Загрузка остатков · ' + b.file.name
  }
  doc.lines.push(...plan.lines)
  refresh()
  toast('Добавлено в документ · ' + plan.lines.length + ' поз.')
}
function xlAction(a, s, n) {
  if (!canFiles()) return deny()
  if (a === 'xlPick') return chooseExchange()
  if (a === 'xlOpen') return xlOpen(s)
  if (a === 'xlBrowse' && route === 'xlFile' && book && bookActive(book)) return $('#xlsx').click()
  if ((a==='xlContinue'||a==='xlSetup')&&route==='xlFile'&&modal==='xlQuestion') {
    if($('#skipColumnQuestion')?.checked){pref['skipColumnQuestion'+role]=true;save()}
    shut()
    if(a==='xlSetup')return go('xlConfig')
    return $('#xlsx').click()
  }
  if (a === 'xlConfig') return go('xlConfig')
  if (a === 'xlImageSize')
    return sheet(
      'Размер фото в Excel',
      form('xlImageSize', number('size', 'Длинная сторона, пикс.', xlPictureSize(), 32, 1200)),
    )
  if (a === 'xlFormat')
    return sheet(
      'Формат файла',
      card(
        row('xlUse:0', 'Excel (.xlsx)', '', 'FileSpreadsheet') + row('xlUse:1', 'CSV (.csv)', '', 'FileText'),
      ),
    )
  if (a === 'xlSeparator')
    return sheet('Разделитель', card(separators.map(([, label], i) => row('xlSep:' + i, label)).join('')))
  if (a === 'xlUse' || a === 'xlSep') {
    if (a === 'xlUse') pref.excelCSV = !!n
    else pref.excelDelimiter = separators[n][0]
    save()
    return refresh()
  }
  if (a === 'xlHeader')
    return sheet(
      'Пропустить строк',
      form('xlSkip', number('skip', 'До первой строки с данными', pref.excelSkip ?? 1, 0, 999)),
    )
  if (a === 'xlField') return xlSetField(s)
  const [key, j] = s.split(':')
  if (a === 'xlBind') return xlBind(key, Number(j))
  if (!book || !bookActive(book) || route !== 'xlPreview' || book.busy) return
  const state = book.sets[book.index]
  if(a==='xlReview'){book.compact=false;return refresh()}
  const grid=$('.xlGrid')
  if(!grid)return
  state.x=grid.scrollLeft
  state.y=grid.scrollTop
  if(a==='xlEarlier'||a==='xlMore'){
    flipPreview(state,a==='xlMore')
    state.y=0
    refresh()
    $('.xlGrid')?.focus({preventScroll:true})
    return
  }
  if(a==='xlDelimiter'&&book.csv!==undefined&&separators[n]){
    const previous=book.separator
    const saved=book.sets[0]
    const b=book
    book.separator=separators[n][0]
    book.sets={}
    return changeSheet(0,false,()=>{b.separator=previous;b.sets[0]=saved})
  }
  if(a==='xlMinus'||a==='xlPlus'){state.y=0;delete state.start}
  if (a === 'xlSheet') return changeSheet(n)
  if (a === 'xlColumn') return xlColumn(n)
  if (a === 'xlChoose') {
    if (j && state.map.includes(j) && state.map[Number(key)] !== j)
      return fail('Этот столбец уже используется. Сначала освободите его.')
    state.map[Number(key)] = j
  }
  if (a === 'xlMinus') state.skip = Math.max(0, state.skip - 1)
  if (a === 'xlPlus') state.skip = Math.min(state.rows.length - 1, state.skip + 1)
  refresh()
}
