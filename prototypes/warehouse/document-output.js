// Детализация выбранных документов и выгрузка журнала — разные операции.
function batchFiles() {
  if (!admin() || !docSelection || !['docs', 'orders', 'pfList'].includes(route)) return []
  return selectionRows().map((d) =>
    shownDrafts.includes(d)
      ? {
          ...d,
          previewDraft: true,
          serialNo: upcomingNumber(d.k),
          total: total(d),
          paid: d.paid || 0,
        }
      : d,
  )
}

function startBatchPrint() {
  const docs = batchFiles()
  if (!docs.length) return toast('Выберите документы')
  if (docs.every((d) => d.k === docs[0].k && Object.hasOwn(pfStockTypes, d.k))) {
    return pfSelect({ ...docs[0], selection: docs })
  }
  return sheet('Печать', card(row('batchList', 'Список документов', 'Выбрано: ' + docs.length, 'Printer')))
}

function startBatchExcel() {
  if (!canFiles()) return deny()
  const docs = batchFiles()
  if (!docs.length) return toast('Выберите документы')
  return sheet(
    'Выгрузить Excel',
    card(
      row('batchSave', 'Сохранить', 'Отдельный файл на каждый документ', 'Download') +
        row('batchSend', 'Отправить', 'Отдельный файл на каждый документ', 'Share2') +
        row('batchTable', 'Список документов', 'Одна общая таблица', 'FileSpreadsheet'),
    ),
  )
}

function batchFilename(d, ext, seen, prefix) {
  const stamp = d.date.split('-').reverse().join('')
  const number = docNumber(d).slice(1)
  const kind = d.previewDraft ? 'Черновик_' : d.cancel ? 'Отменён_' : ''
  const base = (
    kind +
    (prefix
      ? prefix + '_' + stamp + '_' + number
      : (d.k === 'sale' ? 'Расход' : types[d.k][0]) + '_' + number + '_' + stamp)
  )
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '-')
    .replace(/^[. ]+/, '')
    .slice(0, 100)
  let name = base + '.' + ext
  for (let i = 2; seen.has(name.toLowerCase()); i++) name = base + '_' + i + '.' + ext
  seen.add(name.toLowerCase())
  return name
}
async function batchBook(d) {
  const show = priced(d.k) && cashVisible(d.k) && setting('amount', false)
  const head = ['Наименование товара', 'Штрих-код товара', 'Количество']
  if (show) head.push('Цена до скидки', 'Скидка, %')
  if (d.k === 'count') head.push('По учёту', 'Разница')
  const rows = [
    [...head, ...exportColumns('docs'), ...exportColumns('goods')],
    ...d.lines.map((l) => {
      const p = product(l.p)
      return [
        p.name,
        String(p.code || ''),
        d.k === 'kit' ? lineDelta(d, l) : l.q,
        ...(show ? [l.price, d.discount || 0] : []),
        ...(d.k === 'count' ? [l.before, roundQty(l.q - l.before)] : []),
        ...exportColumns('docs', documentLineFields(d, l)),
        ...exportColumns('goods', p),
      ]
    }),
  ]
  const file = await writeExcel(
    mapExportFields(rows, 'docs', 'goods').map((row) =>
      row.map((value) => ({ value, type: typeof value === 'number' ? Number : String })),
    ),
    {},
  )
  return new Uint8Array(await file.arrayBuffer())
}
function batchBase64(bytes) {
  let str = ''
  for (let i = 0; i < bytes.length; i += 16384) str += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return btoa(str)
}
async function giveBatch(files, share, mime) {
  const list = files.map(({ name, data }) => new File([data], name, { type: mime }))
  if (share && navigator.canShare?.({ files: list })) return navigator.share({ files: list })
  const file =
    list.length === 1
      ? list[0]
      : new File(
          [zipSync(Object.fromEntries(files.map(({ name, data }) => [name, data])), { level: 1 })],
          'Документы-' + day() + '.zip',
          { type: 'application/zip' },
        )
  const link = document.createElement('a')
  link.download = file.name
  link.href = URL.createObjectURL(file)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 8000)
}
async function batchExcel(share) {
  if (!canFiles()) return deny()
  const docs = batchFiles()
  if (!docs.length) return toast('Выберите документы')
  const names = new Set(),
    files = []
  const selection = docSelection
  const caller = role
  const active = $('dialog [data-a=batchSave]')
  if (!active || active.disabled) return
  $$('dialog .line').forEach((el) => (el.disabled = true))
  try {
    for (const d of docs) {
      const data = await batchBook(d)
      if (!active.isConnected || caller !== role || selection !== docSelection || !canFiles()) return
      files.push({ name: batchFilename(d, 'xlsx', names), data })
    }
    if (window.WarehousePreview?.batchFiles) {
      window.WarehousePreview.batchFiles(
        JSON.stringify(files.map(({ name, data }) => ({ name, data: batchBase64(data) }))),
        0,
        share,
      )
    } else await giveBatch(files, share, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    shut()
  } catch (error) {
    if (error.name !== 'AbortError') fail('Не удалось выгрузить документы. Проверьте данные.')
  } finally {
    if (active.isConnected) $$('dialog .line').forEach((el) => (el.disabled = false))
  }
}
function buildPrintSelection(f, source) {
  if (!source.selection) return { html: pfBuild(f, source) }
  if (!admin() || !docSelection || source.selection.length !== docSelection.size)
    throw Error('Выберите документы заново.')
  const names = new Set()
  const files = source.selection.map((d) => {
    try {
      return { name: batchFilename(d, 'pdf', names, f.name), data: pfBuild(f, d) }
    } catch (error) {
      throw Error(docLabel(d) + ' · ' + error.message)
    }
  })
  // Одинаковая форма, отдельная нумерация страниц каждого документа.
  // Для рулона сохраняем максимальную высоту листа при общей печати.
  const longest = files.reduce((selected, x) => {
    const height = (entry) => Number(entry.data.match(/@page\{size:[\d.]+mm ([\d.]+)mm/)?.[1] || 0)
    return height(x) > height(selected) ? x : selected
  })
  const start = longest.data.indexOf('</style>') + 8
  const html =
    longest.data.slice(0, start) +
    files.map((file) => file.data.slice(file.data.indexOf('</style>') + 8)).join('')
  return { html, files }
}
async function sendPrintBatch(files, f, share) {
  shut()
  if (window.WarehousePreview?.batchFiles) {
    return window.WarehousePreview.batchFiles(
      JSON.stringify(files),
      Math.ceil((pfDimensions(f)[0] * 96) / 25.4),
      share,
    )
  }
  try {
    await giveBatch(
      files.map(({ name, data }) => ({
        name: name.slice(0, -4) + '.html',
        data: strToU8('<!doctype html><meta charset="utf-8">' + data),
      })),
      share,
      'text/html',
    )
  } catch (e) {
    if (e.name !== 'AbortError') toast('Не удалось сохранить формы')
  }
}
