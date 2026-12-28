// Изображения в XLSX прикреплены к ячейкам через drawing и его связи.
// Внешние ссылки книги не запрашиваем. Данные берём только из самого файла.
const xlPictures = Array.from({ length: 9 }, (_, i) => 'picture' + (i + 1))
const xlPictureSize = () => Math.min(1200, Math.max(32, Number(pref.xlImageSize) || 300))

async function xlCanvas(blob, limit) {
  const img = await createImageBitmap(blob)
  try {
    if (img.width * img.height > 24000000) throw Error('Слишком большое изображение.')
    const ratio = Math.min(1, limit / Math.max(img.width, img.height))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.width * ratio))
    c.height = Math.max(1, Math.round(img.height * ratio))
    const ctx = c.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.drawImage(img, 0, 0, c.width, c.height)
    return c
  } finally {
    img.close()
  }
}
async function xlPhotoOptions(table, rows) {
  const cells = table.stockPhotos
  if (!cells?.length) return {}
  const limit = xlPictureSize(),
    images = [],
    columns = table[0].map(() => ({ width: 22 }))
  for (const { row, column, src } of cells) {
    if (!pictureData.test(src)) throw Error('Неверный формат фото')
    const bytes = Uint8Array.from(atob(src.split(',')[1]), (ch) => ch.charCodeAt(0))
    const c = await xlCanvas(new Blob([bytes], { type: src.slice(5, src.indexOf(';')) }), limit)
    const content = await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.9))
    const ratio = Math.min(1, 104 / Math.max(c.width, c.height))
    const width = Math.round(c.width * ratio) || 1,
      height = Math.round(c.height * ratio) || 1
    images.push({
      content,
      contentType: 'image/jpeg',
      dpi: 96,
      anchor: { row: row + 1, column: column + 1 },
      width,
      height,
      offsetX: 4,
      offsetY: 4,
    })
    rows[row][0].height = Math.max(rows[row][0].height || 0, Math.ceil((height + 10) * 0.75))
    columns[column].width = 18
  }
  return { images, columns }
}
async function xlReadPhotos(file) {
  let bytes = 0
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (e) => {
      bytes += e.originalSize
      if (bytes > 32 * 1024 * 1024) throw Error('Слишком большой объём распакованных данных.')
      return /^xl\/(drawings\/|worksheets\/|media\/|workbook\.xml|_rels\/workbook\.xml)/i.test(e.name)
    },
  })
  if (!Object.keys(files).some((k) => k.startsWith('xl/drawings/'))) return []
  const xml = (path, name) => {
    if (!files[path]) return []
    const raw = strFromU8(files[path])
    if (/<!DOCTYPE/i.test(raw)) throw Error('Недопустимый формат XML.')
    const root = new DOMParser().parseFromString(raw, 'application/xml')
    return [...root.getElementsByTagNameNS('*', name)]
  }
  const rel = (node, attr = 'id') => [...node.attributes].find((a) => a.localName === attr && a.prefix)?.value
  const relations = new Map()
  const resolve = (path, id) => {
    const dir = path.slice(0, path.lastIndexOf('/') + 1)
    if (!relations.has(path))
      relations.set(
        path,
        new Map(
          xml(dir + '_rels/' + path.slice(dir.length) + '.rels', 'Relationship').map((e) => [
            e.getAttribute('Id'),
            e,
          ]),
        ),
      )
    const r = relations.get(path).get(id)
    if (!r || r.getAttribute('TargetMode') === 'External') return ''
    const dest = new URL(r.getAttribute('Target'), 'https://xlsx.local/' + dir)
    return dest.origin === 'https://xlsx.local' ? dest.pathname.slice(1) : ''
  }
  const wb = 'xl/workbook.xml',
    result = []
  let total = 0
  for (const item of xml(wb, 'sheet')) {
    const sheet = resolve(wb, rel(item)),
      cells = new Map()
    result.push(cells)
    for (const draw of xml(sheet, 'drawing')) {
      const path = resolve(sheet, rel(draw))
      for (const from of xml(path, 'from')) {
        const pic = from.parentNode.getElementsByTagNameNS('*', 'blip')[0]
        if (!pic || !rel(pic, 'embed')) continue
        const src = resolve(path, rel(pic, 'embed'))
        if (!files[src] || !/^xl\/media\/.+\.(png|jpeg|jpg|webp|gif)$/i.test(src)) continue
        const number = (n) => Number(from.getElementsByTagNameNS('*', n)[0]?.textContent)
        const row = number('row'),
          col = number('col')
        if (
          !Number.isInteger(row) ||
          !Number.isInteger(col) ||
          row < 0 ||
          col < 0 ||
          row >= 1500 ||
          col >= 256
        )
          continue
        const key = row + ':' + col
        if (cells.has(key))
          throw Error('В ячейке ' + excelLetters(col) + (row + 1) + ' несколько изображений.')
        const canvas = await xlCanvas(new Blob([files[src]]), xlPictureSize())
        const url = canvas.toDataURL('image/jpeg', 0.88)
        total += url.length
        if (total > 4200000) throw Error('Слишком много фото. Разделите таблицу на несколько файлов.')
        cells.set(key, url)
      }
    }
  }
  return result
}
