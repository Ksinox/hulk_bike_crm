// Резервный декодер для Android WebView и браузеров без BarcodeDetector.
import {
  BarcodeFormat,
  MultiFormatReader,
  BinaryBitmap,
  HybridBinarizer,
  RGBLuminanceSource,
  DecodeHintType,
} from '@zxing/library'
const codeFormats = [
  ['retail', '1D товарные', true, ['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E']],
  ['industry', '1D промышленные', true, ['CODE_39', 'CODE_93', 'CODE_128', 'ITF', 'CODABAR']],
  ['qr', 'QR-коды', true, ['QR_CODE']],
  ['matrix', 'Data Matrix', true, ['DATA_MATRIX']],
  ['aztec', 'Aztec', false, ['AZTEC']],
  ['pdf', 'PDF417', false, ['PDF_417']],
]
const selectedFormats = () =>
  codeFormats.flatMap(([k, , enabled, formats]) => ((pref['decode_' + k] ?? enabled) ? formats : []))
function stockDecoder(mode = pref.mode) {
  // В системном WebView BarcodeDetector требует Google Play Services.
  if (!window.WarehousePreview && mode !== 'Камера (ZXing)' && window.BarcodeDetector) {
    try {
      return new BarcodeDetector()
    } catch {}
  }
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const reader = new MultiFormatReader()
  const hints = new Map([[DecodeHintType.TRY_HARDER, true]])
  if (mode === 'Камера (ZXing)')
    hints.set(
      DecodeHintType.POSSIBLE_FORMATS,
      selectedFormats().map((key) => BarcodeFormat[key]),
    )
  reader.setHints(hints)
  let rotate = false
  return {
    detect(video) {
      const factor = Math.min(1, 1152 / Math.max(video.videoWidth, video.videoHeight))
      const w = Math.round(video.videoWidth * factor),
        h = Math.round(video.videoHeight * factor)
      if (!w || !h) return []
      canvas.width = rotate ? h : w
      canvas.height = rotate ? w : h
      if (rotate) {
        ctx.translate(h, 0)
        ctx.rotate(Math.PI / 2)
      }
      ctx.drawImage(video, 0, 0, w, h)
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      if (mode === 'Камера (ZXing)' && pref.invertCode) {
        const pixels = new Uint32Array(data.buffer)
        for (let i = 0; i < pixels.length; i++) pixels[i] ^= 0xffffff
      }
      const luminance = new RGBLuminanceSource(new Int32Array(data.buffer), canvas.width, canvas.height)
      try {
        const result = reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(luminance)))
        const rawValue = result.getText()
        if (
          !rawValue ||
          (mode === 'Камера (ZXing)' && !selectedFormats().includes(BarcodeFormat[result.getBarcodeFormat()]))
        )
          return []
        const points = (result.getResultPoints() || []).filter(Boolean)
        if (!points.length) return [{ rawValue }]
        const x = points.map((p) => (rotate ? p.getY() : p.getX()) / factor)
        const y = points.map((p) => (rotate ? h - p.getX() : p.getY()) / factor)
        return [
          {
            rawValue,
            boundingBox: {
              x: Math.min(...x),
              y: Math.min(...y),
              width: Math.max(...x) - Math.min(...x),
              height: Math.max(...y) - Math.min(...y),
            },
          },
        ]
      } catch {
        rotate = mode === 'Камера (ZXing)' && pref.lockCodeAngle ? false : !rotate
        return []
      }
    },
  }
}
if (window.WarehousePreview) document.documentElement.classList.add('androidStock')
function useReader() {
  if (pref.mode === 'Внешний сканер') return $('#wireCode') ? wireInput() : manual()
  if (window.WarehousePreview) return camera()
}
window.pauseStockCamera = () => {
  if (stream && modal === 'photoCapture') return shut()
  if (stream) stop()
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) window.pauseStockCamera()
})
window.addEventListener('pagehide', () => stop())

const scanOptions = {
  mode: [
    'Используемый тип сканера',
    [
      ['Камера', 'Камера · автоматически'],
      ['Внешний сканер', 'Внешний сканер'],
      ['Камера (ZXing)', 'Камера (ZXing)'],
    ],
  ],
  resolution: [
    'Разрешение окна просмотра',
    ['320x240', '352x288', '640x480', '1280x720', '1280x960'].map((v) => [v, v.replace('x', ' × ')]),
  ],
  suffix: [
    'Завершающий символ штрихкода',
    [
      ['Enter', 'Enter'],
      ['Tab', 'Tab'],
      [' ', 'Пробел'],
    ],
  ],
  quantity: [
    'При нахождении штрихкода',
    [
      [true, 'Добавлять по одной'],
      [false, 'Выбирать количество'],
    ],
  ],
  autoFlash: [
    'Фонарик',
    [
      [true, 'Включён'],
      [false, 'Выключен'],
    ],
  ],
}
function selectedScan(k) {
  const options = scanOptions[k][1]
  const current =
    k === 'quantity' ? (pref['auto' + role] ?? pref.auto) : k === 'autoFlash' ? !!pref.autoFlash : pref[k]
  return options.find(([v]) => v === current) || options[k === 'resolution' ? 2 : 0]
}
let scannerOffset = 0
function readerSettings(y = 0) {
  if (route === 'scan') stop()
  const item = (k) => row('scannerOption:' + k, scanOptions[k][0], esc(selectedScan(k)[1]))
  sheet(
    'Сканирование штрихкодов',
    (route === 'scan' ? '' : block('Тип сканера', item('mode'))) +
      (pref.mode === 'Внешний сканер' ? block('Параметры сканирования', item('suffix')) : '') +
      block(
        'Пакетное сканирование',
        item('quantity') + scanRange('delay', 'Задержка сканирования, сек.', 0, 5, 0),
      ) +
      (pref.mode === 'Камера (ZXing)'
        ? block(
            'Распознавать штрихкоды',
            codeFormats.map(([k, t, on]) => toggle('decode_' + k, t, '', pref['decode_' + k] ?? on)).join(''),
          )
        : '') +
      block('Когда штрихкод найден', toggle('sound', 'Звуковой сигнал') + toggle('vibrate', 'Вибрация')) +
      (pref.mode === 'Внешний сканер'
        ? ''
        : block(
            'Камера',
            item('autoFlash') +
              item('resolution') +
              (pref.mode === 'Камера (ZXing)'
                ? toggle(
                    'scanFocus',
                    'Использовать автофокус',
                    'Если камера поддерживает',
                    pref.scanFocus !== false,
                  ) +
                  toggle('invertCode', 'Инвертировать', 'Для белых штрихкодов на чёрном фоне') +
                  toggle('lockCodeAngle', 'Не поворачивать автоматически')
                : ''),
          ) +
          block(
            'Распознавание штрихкодов',
            scanRange('frameWidth', 'Ширина видоискателя, %', 50, 95, 93) +
              scanRange('frameHeight', 'Высота видоискателя, %', 20, 80, 77) +
              scanRange('codeSize', 'Минимальная ширина штрихкода, %', 20, 80, 50) +
              toggle('checkSize', 'Проверять размер штрихкода', 'Пропускать слишком мелкие коды'),
          )) +
      (route === 'scan'
        ? ''
        : block(
            'Товары на вес',
            toggle(
              'weighted',
              'Весовой штрихкод',
              'Префикс 20, пять цифр артикула, пять цифр веса в граммах.',
            ),
          )),
  )
  if (route === 'scan') {
    modal = 'whileScanning'
  }
  $('dialog').scrollTop = y
}
function readerChoice(k) {
  scannerOffset = $('dialog').scrollTop
  const [title, options] = scanOptions[k]
  sheet(
    title,
    '<div class="scanChoices">' +
      options
        .map(
          (entry, i) =>
            '<button type="button" aria-pressed="' +
            (entry === selectedScan(k)) +
            '" data-a="setScanner:' +
            k +
            ':' +
            i +
            '"><span></span>' +
            entry[1] +
            '</button>',
        )
        .join('') +
      '</div>',
    'readerChoice',
  )
}
function setReader(s) {
  const [k, i] = s.split(':')
  const value = scanOptions[k][1][i][0]
  if (k === 'quantity') {
    pref['asked' + role] = true
    pref['auto' + role] = value
  } else pref[k] = value
  save()
  readerSettings(scannerOffset)
  $('dialog [data-a="scannerOption:' + k + '"]')?.focus({ preventScroll: true })
}

function readerScene(key) {
  if (key === 'wirePolicy') {
    go('setup')
    doAction('codeOptions')
    return true
  }
  if (['wireInput', 'wireKeys', 'wireSamples', 'wireReceipt'].includes(key)) {
    const code = '4601111100128'
    for (const [name, sku] of [
      ['Болт М6', ''],
      ['M6-166', 'M6-166'],
    ]) {
      db.items.push({
        ...db.items[0],
        id: db.items.length,
        name,
        sku,
        code,
        img: null,
        place: '',
        fit: '',
        stock: db.places.map(() => 0),
        min: 0,
      })
    }
    pref.mode = 'Внешний сканер'
    pref.wireDirect = key === 'wireKeys'
    pref.suffix = 'Enter'
    pref.uniqueBarcodes = false
    if (key === 'wireReceipt') {
      newDoc('inc')
      pref.asked2 = true
      pref.auto2 = false
      doAction('docscan')
    } else doAction('scan')
    if (key === 'wireSamples' || key === 'wireReceipt') scanned(code)
    return true
  }
  if (['treeNew', 'treeChild', 'treeOpen', 'treeMove', 'treeProtect'].includes(key)) {
    go('catalog')
    if (key === 'treeNew') {
      doAction('folderAdd')
      return true
    }
    const parent = db.groups.push('Moto165') - 1
    const base = { name: 'Moto165', color: '#1976d2', all: true, stores: [], code: '', parent: '' }
    db.folderInfo = { Moto165: base }
    const child = db.groups.length
    if (key !== 'treeChild') {
      db.groups.push('Parts165')
      db.folderInfo.Parts165 = { ...base, name: 'Parts165', color: '#245ef1', all: false, parent: 'Moto165' }
    }
    openFolder(key === 'treeProtect' ? -1 : parent)
    if (key === 'treeProtect') doAction('folderRemove:' + parent)
    if (key === 'treeChild') doAction('folderAdd')
    if (key === 'treeMove') doAction('folderMove:' + child)
    return true
  }
  const choice = {
    scannerKinds: 'mode',
    readerEnd: 'suffix',
    readerQuantity: 'quantity',
    readerLights: 'autoFlash',
    readerResolution: 'resolution',
  }
  if (key === 'readerLookup') {
    go('scan')
    scanned('2000000000015')
    return true
  }
  if (!Object.hasOwn(choice, key) && key !== 'readerWire' && key !== 'readerCodes') return false
  go('setup')
  if (key === 'readerWire' || key === 'readerEnd') pref.mode = 'Внешний сканер'
  if (key === 'readerCodes') pref.mode = 'Камера (ZXing)'
  readerSettings()
  if (choice[key]) readerChoice(choice[key])
  return true
}

// Android WebView на программном слое не рисует видео. Камера при этом отдаёт кадры.
function cameraPreview(video) {
  if (!window.WarehousePreview?.softwareVideo?.() || !video.isConnected) return
  const screen = document.createElement('canvas')
  const ratio = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight))
  screen.width = Math.max(1, Math.round(video.videoWidth * ratio))
  screen.height = Math.max(1, Math.round(video.videoHeight * ratio))
  screen.className = 'stockViewfinder'
  if (video.classList.contains('picLive')) screen.classList.add('picLive')
  video.style.display = 'none'
  video.after(screen)
  const ctx = screen.getContext('2d', { alpha: false })
  function paint() {
    if (!video.isConnected || !screen.isConnected || stream !== video.srcObject) {
      screen.remove()
      return
    }
    ctx.drawImage(video, 0, 0, screen.width, screen.height)
    setTimeout(paint, 66)
  }
  paint()
}
