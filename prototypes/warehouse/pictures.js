document.addEventListener('click', e => {
  if (e.target.closest?.('#snap,#image,.picCapture')) {
    const name = document.querySelector('.itemEdit input[name=name]')
    if (name && !name.value.trim()) {
      e.preventDefault()
      e.stopPropagation()
      name.focus()
      toast('Сначала укажите наименование')
      return
    }
  }
  if (e.target.matches?.('input[type=file][accept="image/*"]'))
    window.WarehousePreview?.photoPicker?.(!!pref.systemPhotos)
}, true)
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
        ) +
        (window.WarehousePreview?.photoPicker
          ? toggle('systemPhotos', 'Выбирать из галереи', 'Вместо выбора через «Файлы». Если фото не открывается, переключите способ.')
          : ''),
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
          'Пример на печати · ' + formatValue(1250, 'print', {...pref,printCurrency:true}),
          pref.printCurrency !== false,
        ),
      ) +
      block(
        'Дополнительно',
        row('restoreTips', 'Показать подсказки снова', 'Товары, документы, заказы и контрагенты', 'RotateCcw')+
        row('askReset:numbers','Сбросить нумерацию документов','Для каждого вида отдельно','RotateCcw'),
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
let editPhotos = [],
  currentPhoto = 0
const photosOf = (p) => [p.photo, ...(p.gallery || [])].filter(Boolean)
function startGallery(p) {
  editPhotos = photosOf(p)
  currentPhoto = 0
  tempPhoto = editPhotos[0] || ''
}
function pictureCover(p) {
  if (!p.photo) return art(p)
  const count = photosOf(p).length
  return btn(
    'picGView:' + p.id,
    art(p) + (count > 1 ? '<span>1 / ' + count + '</span>' : ''),
    '',
    'pictureCover',
    'Посмотреть фотографии, ' + count,
  )
}
function picturePicker() {
  return (
    '<div class="photoPick"><div id="photo">' +
    pictureMarkup() +
    '</div><div class="picTools">' +
    (window.WarehousePreview
      ? btn('picGCamera', I('Plus') + I('Camera'), '', 'picCapture', 'Снять фото')
      : '<label>' +
        I('Plus') +
        I('Camera') +
        '<input aria-label="Снять фото" type="file" id="snap" accept="image/*" capture="environment"></label>') +
    '<label>' +
    I('Plus') +
    I('Images') +
    '<input aria-label="Выбрать фото" type="file" id="image" accept="image/*"></label></div></div>'
  )
}
function pictureMarkup() {
  const src = editPhotos[currentPhoto]
  if (!src) return ''
  return (
    '<div class="picFrame"><img alt="Фото ' +
    (currentPhoto + 1) +
    ' из ' +
    editPhotos.length +
    '" src="' +
    esc(src) +
    '">' +
    icon('adjustPicture', 'Pencil', 'Изменить фото') +
    icon('picGRemove', 'Trash2', 'Удалить фото') +
    (editPhotos.length > 1
      ? icon('picGPrev', 'ChevronLeft', 'Предыдущее фото') +
        icon('picGNext', 'ChevronRight', 'Следующее фото')
      : '') +
    icon('picGZoom', 'ZoomIn', 'Увеличить') +
    (currentPhoto ? icon('picGMain', 'Star', 'Сделать основным') : '') +
    (canFiles() ? icon('picGShare', 'Share2', 'Поделиться фотографией') : '') +
    '</div><div class="picStrip">' +
    editPhotos
      .map(
        (url, i) =>
          '<button type="button" aria-label="Фото ' +
          (i + 1) +
          (i === 0 ? ', основное' : '') +
          '" aria-pressed="' +
          (i === currentPhoto) +
          '" data-a="picGSelect:' +
          i +
          '"><img alt="" src="' +
          esc(url) +
          '"></button>',
      )
      .join('') +
    '</div>'
  )
}
function updateGallery(index, focus) {
  currentPhoto = Math.max(0, Math.min(index, editPhotos.length - 1))
  tempPhoto = editPhotos[0] || ''
  const target = $('#photo')
  target.innerHTML = pictureMarkup()
  if (editPhotos.length > 1)
    bindPhotoSwipe($('.picFrame'), (dir) => galleryAction(dir === 1 ? 'picGNext' : 'picGPrev'))
  const strip = $('.picStrip'),
    active = $('.picStrip [aria-pressed=true]')
  if (strip && active) strip.scrollLeft = active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2
  if (focus) ($('[data-a="' + focus + '"]') || active || $('#image'))?.focus({ preventScroll: true })
}
function viewPhotos(list, index) {
  if (!list[index]) return
  const markup = (j) =>
    '<div class="picLarge" tabindex="0"><img alt="Фото ' +
    (j + 1) +
    '" src="' +
    esc(list[j]) +
    '"></div>' +
    '<div class="picNav">' +
    (list.length > 1 ? icon('picGLeft', 'ChevronLeft', 'Назад') : '') +
    icon('picGEnlarge', 'ZoomIn', 'Увеличить') +
    (list.length > 1 ? icon('picGRight', 'ChevronRight', 'Вперёд') : '') +
    '</div>'
  const caption = () => 'Изображение' + (list.length > 1 ? ' · ' + (index + 1) + ' из ' + list.length : '')
  sheet(caption(), markup(index), 'picViewer')
  const box = $('dialog .pad')
  box.onclick = (e) => {
    const a = e.target.closest('button')?.dataset.a
    if (a === 'picGEnlarge' || e.target.closest('.picLarge')) {
      const big = $('.picLarge').classList.toggle('magnify')
      const button = $('[data-a=picGEnlarge]')
      button.innerHTML = I(big ? 'ZoomOut' : 'ZoomIn')
      button.title = big ? 'Уменьшить' : 'Увеличить'
      button.setAttribute('aria-label', button.title)
    } else if (a === 'picGLeft' || a === 'picGRight') {
      index = (index + (a === 'picGRight' ? 1 : -1) + list.length) % list.length
      $('dialog h2').textContent = caption()
      box.innerHTML = markup(index)
      box.querySelector('[data-a="' + a + '"]').focus({ preventScroll: true })
    }
  }
  bindPhotoSwipe($('.picLarge').parentNode, (dir) =>
    box.querySelector('[data-a=' + (dir > 0 ? 'picGRight' : 'picGLeft') + ']')?.click(),
  )
}
function bindPhotoSwipe(el, callback) {
  let x, y
  el.addEventListener(
    'touchstart',
    (e) => {
      x = e.touches.length === 1 && !e.target.closest('button,.magnify') ? e.touches[0].clientX : null
      y = e.touches[0].clientY
    },
    { passive: true },
  )
  el.addEventListener(
    'touchend',
    (e) => {
      const dx = x - e.changedTouches[0].clientX
      if (x !== null && Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(y - e.changedTouches[0].clientY) * 1.6)
        callback(Math.sign(dx))
      x = null
    },
    { passive: true },
  )
}
function toggleMirror(open) {
  const panel = $('#picMirror')
  panel.hidden = !open
  const trigger = $('dialog [data-a=picGFlip]')
  trigger.setAttribute('aria-expanded', String(open))
  ;(open ? panel.querySelector('button') : trigger)?.focus({ preventScroll: true })
}
document.addEventListener('pointerdown', e => {
  if ($('#picMirror:not([hidden])') && !e.target.closest('#picMirror,[data-a=picGFlip]')) toggleMirror(false)
}, true)
function galleryAction(a, n) {
  if (a === 'picGView' && route === 'part' && n === id && product(n))
    return viewPhotos(photosOf(product(n)), 0)
  if (!['edit','folder'].includes(route) || !canEdit() || !$('#photo')) return
  if (a === 'picGCamera') return takePicture()
  if (a === 'picGSnap') return capturePicture()
  if (a === 'picGFlip' && draftImage) return toggleMirror($('#picMirror').hidden)
  if (['picGHorizontal','picGVertical'].includes(a) && draftImage) {
    const vertical = a === 'picGVertical'
    const key = vertical ? 'flipY' : 'flip'
    draftImage[key] = !draftImage[key]
    const f = draftImage.frame
    if (f && vertical) f.y = Math.max(0, 1 - f.y - f.h)
    if (f && !vertical) f.x = Math.max(0, 1 - f.x - f.w)
    toggleMirror(false)
    return renderPicture()
  }
  if (a === 'picGReset' && draftImage) {
    Object.assign(draftImage, { flip: false, flipY: false, angle: 0, square: false, frame: null })
    return renderPicture()
  }
  if (!editPhotos.length) return
  if (a === 'picGSelect') return updateGallery(n, 'picGSelect:' + n)
  if (a === 'picGPrev' || a === 'picGNext')
    return updateGallery(
      (currentPhoto + (a === 'picGNext' ? 1 : -1) + editPhotos.length) % editPhotos.length,
      a,
    )
  if (a === 'picGRemove')
    return confirmSheet(
      'Удалить фотографию?',
      'Изменение сохранится вместе с карточкой товара.',
      'picGDeleted',
      'Удалить',
    )
  if (a === 'picGDeleted') {
    editPhotos.splice(currentPhoto, 1)
    shut()
    return updateGallery(currentPhoto, 'adjustPicture')
  }
  if (a === 'picGMain') {
    editPhotos.unshift(...editPhotos.splice(currentPhoto, 1))
    updateGallery(currentPhoto, 'picGSelect:' + currentPhoto)
    return toast('Основное фото будет показано в каталоге')
  }
  if (a === 'picGZoom') return viewPhotos(editPhotos, currentPhoto)
  if (a === 'picGShare' && canFiles()) {
    const src = editPhotos[currentPhoto],
      name = 'Фото-' + (currentPhoto + 1) + '.jpg'
    if (!src.startsWith('data:image/jpeg;base64,')) return fail('Пересохраните снимок в редакторе')
    const data = src.split(',')[1]
    if (window.WarehousePreview) return window.WarehousePreview.exportFile(name, data, 'image/jpeg', true)
    return pfShare(
      name,
      Uint8Array.from(atob(data), (c) => c.charCodeAt(0)),
      'image/jpeg',
    )
  }
}
async function takePicture() {
  if (editPhotos.length >= 9) return fail('У товара может быть до 9 фотографий.')
  sheet(
    'Снять фото',
    '<video class="picLive" playsinline muted autoplay></video>' + primary('picGSnap', 'Снять', 'Camera'),
    'photoCapture',
  )
  const camera = $('.picLive')
  const shutter = $('[data-a=picGSnap]')
  shutter.disabled = true
  try {
    const src = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 } },
      audio: false,
    })
    if (!camera.isConnected || !$('dialog').open || document.hidden) {
      src.getTracks().forEach((t) => t.stop())
      return
    }
    stream = camera.srcObject = src
    camera.onloadeddata = () => {
      shutter.disabled = false
    }
    await camera.play()
    cameraPreview(camera)
  } catch {
    if (camera.isConnected) {
      stop()
      fail('Камера недоступна. Проверьте разрешение или выберите снимок из галереи.')
    }
  }
}
function capturePicture() {
  const v = $('video.picLive')
  if (!v || !stream || !v.videoWidth) return
  const c = document.createElement('canvas'),
    target = $('#photo')
  c.width = v.videoWidth
  c.height = v.videoHeight
  c.getContext('2d').drawImage(v, 0, 0)
  shut()
  c.toBlob(
    (file) => {
      if (file && target.isConnected) preparePhoto(file)
    },
    'image/jpeg',
    0.94,
  )
}
function renderPicture() {
  const { img, angle, square, flip } = draftImage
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
  ctx.scale(flip ? -1 : 1, draftImage.flipY ? -1 : 1)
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
  if (modal !== 'photoAdjust') return
  const host = $('dialog .previewStock')
  host.innerHTML =
    '<div class="picCanvas"><div class="picCrop" role="group" aria-label="Область обрезки" tabindex="0">' +
    [['se','Нижний правый'],['sw','Нижний левый'],['nw','Верхний левый'],['ne','Верхний правый']]
      .map(([edge, label]) => '<button type="button" data-edge="' + edge + '" aria-label="' + label + ' угол"></button>').join('') +
    '</div></div>'
  $('.picCanvas').style.setProperty('--photoRatio', c.width / c.height)
  $('.picCanvas').prepend(c)
  $('dialog [data-a=squarePicture]').setAttribute('aria-pressed', String(square))
  $('dialog [data-a=picGFlip]').setAttribute('aria-expanded', 'false')
  const box = $('.picCrop')
  const crop = draftImage.frame || { x: 0, y: 0, w: 1, h: 1 }
  draftImage.frame = crop
  const paint = () => {
    Object.assign(box.style, {
      left: crop.x * 100 + '%',
      top: crop.y * 100 + '%',
      width: crop.w * 100 + '%',
      height: crop.h * 100 + '%',
    })
    $('.sizeStock').textContent =
      Math.max(1, Math.round(c.width * crop.w)) +
      ' × ' +
      Math.max(1, Math.round(c.height * crop.h)) +
      ' пикс.'
  }
  const move = (start, resize, x, y) => {
    if (resize) {
      const right = start.x + start.w, bottom = start.y + start.h
      if (resize.includes('w')) {
        crop.x = Math.max(0, Math.min(right - 0.16, start.x + x))
        crop.w = right - crop.x
      } else crop.w = Math.max(0.16, Math.min(1 - start.x, start.w + x))
      if (resize.includes('n')) {
        crop.y = Math.max(0, Math.min(bottom - 0.16, start.y + y))
        crop.h = bottom - crop.y
      } else crop.h = Math.max(0.16, Math.min(1 - start.y, start.h + y))
    } else {
      crop.x = Math.max(0, Math.min(1 - start.w, start.x + x))
      crop.y = Math.max(0, Math.min(1 - start.h, start.y + y))
    }
    paint()
  }
  box.onpointerdown = (e) => {
    const start = { ...crop },
      rect = c.getBoundingClientRect()
    if (!e.isPrimary || e.button !== 0) return
    const resize = e.target.dataset.edge
    box.setPointerCapture(e.pointerId)
    box.onpointermove = (t) => {
      if (t.pointerId === e.pointerId && box.hasPointerCapture(t.pointerId))
        move(start, resize, (t.clientX - e.clientX) / rect.width, (t.clientY - e.clientY) / rect.height)
    }
  }
  box.onkeydown = (e) => {
    if (!e.key.startsWith('Arrow')) return
    e.preventDefault()
    move(
      { ...crop },
      e.target.dataset.edge,
      ({ ArrowLeft: -1, ArrowRight: 1 }[e.key] || 0) * 0.025,
      ({ ArrowUp: -1, ArrowDown: 1 }[e.key] || 0) * 0.025,
    )
  }
  paint()
}
function acceptPicture(remove = false) {
  if (!draftImage || !draftImage.target.isConnected || !canEdit()) return shut()
  const { index, frame, canvas } = draftImage
  if (remove) editPhotos.splice(index, 1)
  else {
    let c = canvas
    if (frame && (frame.w < 1 || frame.h < 1)) {
      c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(canvas.width * frame.w))
      c.height = Math.max(1, Math.round(canvas.height * frame.h))
      c.getContext('2d').drawImage(
        canvas,
        Math.round(canvas.width * frame.x),
        Math.round(canvas.height * frame.y),
        c.width,
        c.height,
        0,
        0,
        c.width,
        c.height,
      )
    }
    let data = c.toDataURL('image/jpeg', 0.9)
    if (data.length > 900000) data = c.toDataURL('image/jpeg', 0.66)
    if (data.length > 900000)
      return fail('Снимок слишком большой. Уменьшите размер фотографии в общих настройках.')
    editPhotos[index] = data
  }
  draftImage = null
  if (modal === 'photoAdjust') shut()
  updateGallery(index, 'adjustPicture')
  if (!remove) $('#photo .picFrame')?.scrollIntoView({ block: 'nearest' })
}
async function preparePhoto(file) {
  const target = $('#photo')
  if (!target || !canEdit() || !['edit','folder'].includes(route)) return
  if (file && editPhotos.length >= 9) return fail('Можно добавить до 9 фотографий. Удалите один из снимков.')
  if (file && (!/^image\/(png|jpeg|webp|gif|bmp)$/i.test(file.type) || file.size > 16000000))
    return fail('Выберите изображение JPG, PNG или WebP до 16 МБ.')
  let url
  try {
    url = file
      ? URL.createObjectURL(new Blob([await file.arrayBuffer()], { type: file.type }))
      : editPhotos[currentPhoto]
    const img = new Image()
    img.src = url
    await img.decode()
    if (!target.isConnected || $('dialog').open || !canEdit() || (file && editPhotos.length >= 9)) return
    draftImage = { target, img, index: file ? editPhotos.length : currentPhoto, angle: 0, square: false }
    if (file && pref.picturePreview === false) {
      renderPicture()
      return acceptPicture()
    }
    sheet(
      route==='folder'?'Фото группы':'Фото товара',
      '<div class="previewStock"></div><small class="sizeStock"></small><div class="actions imageTools">' +
        '<div id="picMirror" hidden>' +
        btn('picGHorizontal','Отразить по горизонтали','FlipHorizontal') +
        btn('picGVertical','Отразить по вертикали','FlipVertical') +
        '</div>' +
        icon('rotatePicture', 'RotateCw', 'Повернуть вправо') +
        icon('picGFlip', 'FlipHorizontal', 'Отразить') +
        icon('squarePicture', 'Square', 'Вырезать квадрат') +
        icon('picGReset', 'Maximize2', 'Вернуть исходный вид') +
        '</div>' +
        primary('applyPicture', 'Применить', 'Check') +
        (!file ? goLink('removePicture', 'Убрать фото') : ''),
      'photoAdjust',
    )
    renderPicture()
  } catch {
    if (target.isConnected) fail('Не удалось открыть снимок. Выберите другое изображение.')
  } finally {
    if (file && url) URL.revokeObjectURL(url)
  }
}
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return
  const dir = e.key === 'ArrowLeft'
  if (modal === 'picViewer' && $('dialog').open) {
    e.preventDefault()
    $('[data-a=' + (dir ? 'picGLeft' : 'picGRight') + ']')?.click()
  } else if (!$('dialog').open && e.target.closest('#photo') && editPhotos.length > 1) {
    e.preventDefault()
    galleryAction(dir ? 'picGPrev' : 'picGNext')
  }
})
