function generalStock() {
  if (!dir()) return deny()
  sheet(
    'Общие',
    block(
      'Изображения',
      row('imageSize', 'Размер фотографии', String(pref.pictureSize || 540) + ' пикс. по длинной стороне') +
        toggle(
          'picturePreview',
          'Открывать редактор',
          'При добавлении фотографии товара',
          pref.picturePreview !== false,
        ),
    ) +
      securityRows() +
      block(
        'Закрытый период',
        toggle(
          'periodActive',
          'Запретить изменения',
          'Включая выбранный день',
          pref.periodActive ?? !!pref.closed,
        ) +
          '<label class="closeUntil" ' +
          ((pref.periodActive ?? !!pref.closed) ? '' : 'hidden') +
          '>По какую дату<input id="closeUntil" type="date" value="' +
          esc(pref.closed || '') +
          '" max="' +
          day() +
          '"></label>',
      ) +
      block(
        'Печатные формы',
        toggle(
          'printCurrency',
          'Показывать валюту',
          'Знак ₽ после сумм на печати',
          pref.printCurrency !== false,
        ),
      ) +
      block(
        'Подсказки',
        row('restoreTips', 'Показать подсказки снова', 'Поля товаров и выбор количества', 'RotateCcw'),
      ),
  )
}
function closeThrough(date) {
  if (!dir() || !date || date > day() || !/^\d{4}-\d{2}-\d{2}$/.test(date))
    return fail('Укажите дату не позднее сегодняшней.')
  pref.closed = date
  pref.lastClosed = date
  pref.periodActive = true
  record('Запрет изменений по ' + date)
}
function changeLock(box) {
  if (!dir()) return deny()
  if (!box.checked) {
    pref.lastClosed = pref.closed
    pref.closed = ''
    pref.periodActive = false
    record('Снят запрет изменений по дате')
    return generalStock()
  }
  box.checked = false
  sheet(
    'Закрыть период',
    form(
      'lockDate',
      inp(
        'date',
        'Запретить изменения по дату',
        pref.lastClosed || day(-1),
        '',
        'date',
        'max="' + day() + '" required',
      ),
      'Закрыть период',
    ),
    'generalChild',
  )
}
function photoSize() {
  if (!dir()) return deny()
  sheet(
    'Размер фотографии',
    form(
      'photoSize',
      inp(
        'size',
        'Длинная сторона, пикс.',
        pref.pictureSize || 540,
        '',
        'text',
        'required inputmode="numeric"',
      ) + '<small>От 128 до 2048 пикселей. Уже сохранённые фотографии не изменятся.</small>',
    ),
    'generalChild',
  )
}
let draftImage = null
function pictureMarkup(data) {
  return data
    ? '<button class="thumbEdit" type="button" aria-label="Изменить фото" data-a="adjustPicture">' +
        art({ photo: data }) +
        '</button>'
    : ''
}
function renderPicture() {
  const { img, angle, square } = draftImage
  const w = img.naturalWidth,
    h = img.naturalHeight
  const sw = square ? Math.min(w, h) : w,
    sh = square ? Math.min(w, h) : h
  const scale = Math.min(1, (pref.pictureSize || 540) / Math.max(sw, sh))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round((angle % 2 ? sh : sw) * scale))
  c.height = Math.max(1, Math.round((angle % 2 ? sw : sh) * scale))
  const ctx = c.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.translate(c.width / 2, c.height / 2)
  ctx.rotate((angle * Math.PI) / 2)
  ctx.drawImage(
    img,
    (w - sw) / 2,
    (h - sh) / 2,
    sw,
    sh,
    (-sw * scale) / 2,
    (-sh * scale) / 2,
    sw * scale,
    sh * scale,
  )
  draftImage.canvas = c
  if (modal === 'photoAdjust') {
    $('dialog .previewStock').replaceChildren(c)
    $('dialog .sizeStock').textContent = c.width + ' × ' + c.height + ' пикс.'
    $('dialog [data-a=squarePicture]').setAttribute('aria-pressed', String(square))
  }
}
function acceptPicture(remove = false) {
  if (!draftImage || !draftImage.target.isConnected || !canEdit()) return shut()
  if (remove) tempPhoto = ''
  else {
    const c = draftImage.canvas
    let data = c.toDataURL('image/jpeg', 0.9)
    if (data.length > 900000) data = c.toDataURL('image/jpeg', 0.66)
    if (data.length > 900000)
      return fail('Снимок слишком большой. Уменьшите размер фотографии в общих настройках.')
    tempPhoto = data
  }
  draftImage.target.innerHTML = pictureMarkup(tempPhoto)
  draftImage = null
  if (modal === 'photoAdjust') shut()
}
async function preparePhoto(file) {
  const target = $('#photo')
  if (!target || !canEdit() || route !== 'edit') return
  if (file && (!/^image\/(png|jpeg|webp|gif|bmp)$/i.test(file.type) || file.size > 16000000))
    return fail('Выберите изображение JPG, PNG или WebP до 16 МБ.')
  const url = file ? URL.createObjectURL(file) : tempPhoto
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    if (!target.isConnected || $('dialog').open) return
    draftImage = { target, img, angle: 0, square: false }
    if (file && pref.picturePreview === false) {
      renderPicture()
      return acceptPicture()
    }
    sheet(
      'Фото товара',
      '<div class="previewStock"></div><small class="sizeStock"></small><div class="actions imageTools">' +
        btn('rotatePicture', 'Повернуть', 'RotateCcw') +
        btn('squarePicture', 'Квадрат') +
        '</div>' +
        primary('applyPicture', 'Применить', 'Check') +
        (tempPhoto ? goLink('removePicture', 'Убрать фото') : ''),
      'photoAdjust',
    )
    renderPicture()
  } catch {
    if (target.isConnected) fail('Не удалось открыть снимок. Выберите другое изображение.')
  } finally {
    if (file) URL.revokeObjectURL(url)
  }
}
