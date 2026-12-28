// Учебные данные не отправляем во внешние хранилища. Сравнение работает с отдельной базой.
const comparingStock = window.frameElement?.hasAttribute('data-comparison')
let snapshotJob = false,
  snapshotDb,
  backupPage = 0
const snapshotTitle = (id) =>
  new Date(id).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'medium' })
function withSnapshots(write, operation) {
  snapshotDb ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(comparingStock ? 'hb-comparison-copies' : 'hb-warehouse-copies', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('copies', { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return snapshotDb.then(
    (connection) =>
      new Promise((resolve, reject) => {
        const tx = connection.transaction('copies', write ? 'readwrite' : 'readonly')
        const request = operation(tx.objectStore('copies'))
        tx.oncomplete = () => resolve(request.result)
        tx.onabort = () => reject(tx.error)
      }),
  )
}
function backupScreen() {
  const view = ++backupPage
  withSnapshots(false, (store) => store.getAllKeys())
    .then((keys) => {
      if (route !== 'backup' || !dir() || view !== backupPage || !$('#copyRows')) return
      $('#copyRows').innerHTML = keys.length
        ? card(
            keys
              .reverse()
              .map((id) => row('snapshotInfo:' + id, snapshotTitle(id), '', 'RotateCcw'))
              .join(''),
          )
        : '<p class="sub">Сохранённых копий пока нет</p>'
    })
    .catch(() => {
      if ($('#copyRows')) $('#copyRows').textContent = 'Хранилище недоступно. Проверьте свободное место.'
    })
  const freq = pref.copyEvery
  return (
    title('Резервные копии') +
    card(
      row(
        'copySchedule',
        'Автокопирование',
        freq ? freqText(freq) + ' · ' + esc(pref.copyTime) : 'Выключено',
        'Calendar',
      ) + row('snapshot', 'Сохранить сейчас', 'Все склады, документы и фотографии', 'Copy'),
    ) +
    archiveRows() +
    headline('На этом устройстве') +
    '<div id="copyRows" aria-live="polite"></div>' +
    block(
      'Очистка учебной базы',
      row(
        'askReset:documents',
        'Удалить только документы',
        'Обнулить остатки, сохранить справочники',
        'FileText',
      ) + row('askReset:base', 'Удалить все данные', 'Начать с пустого склада', 'Trash2'),
    ) +
    btn('reset', 'Вернуть примеры', 'RefreshCw', 'link')
  )
}
const freqText = (n) => (n === 1 ? 'Ежедневно' : 'Раз в ' + n + ' ' + (n === 3 ? 'дня' : 'дней'))
function copySchedule() {
  sheet(
    'Автокопирование',
    form(
      'copyTiming',
      sel(
        'days',
        'Частота',
        [[0, 'Выключено'], ...[1, 3, 7].map((n) => [n, freqText(n)])],
        pref.copyEvery || 0,
      ) +
        inp('time', 'Время', pref.copyTime || '22:00', '', 'time', 'required') +
        '<p class="sub">Копии остаются на устройстве. Если приложение закрыто, копия создастся при следующем запуске. Хранятся 7 последних автоматических копий.</p>',
    ),
  )
}
function scheduleNext() {
  const [h, m] = pref.copyTime.split(':').map(Number)
  const next = new Date()
  next.setHours(h, m, 0, 0)
  if (next <= new Date()) next.setDate(next.getDate() + pref.copyEvery)
  pref.nextCopy = +next
}
function changeCopyTime(f) {
  if (!dir() || ![0, 1, 3, 7].includes(+f.days) || !/^\d\d:\d\d$/.test(f.time)) return deny()
  pref.copyEvery = +f.days
  pref.copyTime = f.time
  scheduleNext()
  record(
    pref.copyEvery
      ? 'Автокопирование · ' + freqText(pref.copyEvery) + ' в ' + pref.copyTime
      : 'Автокопирование выключено',
  )
  refresh()
}
async function createStockCopy(kind) {
  const copy = { id: Date.now(), kind, data: structuredClone(db) }
  await withSnapshots(true, (store) => {
    const add = store.add(copy)
    if (kind === 'auto') {
      let count = 0
      const req = store.openCursor(null, 'prev')
      req.onsuccess = () => {
        const cursor = req.result
        if (!cursor) return
        if (cursor.value.kind === 'auto' && ++count > 7) cursor.delete()
        cursor.continue()
      }
    }
    return add
  })
  return copy
}
async function copyAction(action, id) {
  const auto = action === 'auto'
  if (snapshotJob || (!dir() && !auto)) return
  snapshotJob = true
  try {
    if (action === 'snapshot' || auto) {
      const current = db
      await createStockCopy(auto ? 'auto' : 'manual')
      if (current !== db) return
      if (auto) scheduleNext()
      record(auto ? 'Автоматическая копия склада' : 'Сохранена копия склада')
      if (route === 'backup' && !$('dialog').open) refresh()
      if (!auto) toast('Копия сохранена')
      return
    }
    const copy = await withSnapshots(false, (store) => store.get(id))
    if (!dir() || route !== 'backup') return
    if (!copy) return fail('Копия недоступна. Откройте список заново.')
    if (action === 'snapshotInfo')
      return sheet(
        'Копия от ' + snapshotTitle(id),
        bill([
          [
            'Создание',
            { auto: 'По расписанию', manual: 'Вручную', undo: 'Перед восстановлением' }[copy.kind],
          ],
        ]) +
          archiveSummary(copy.data) +
          primary('restore:' + id, 'Восстановить', 'RotateCcw') +
          btn('exportCopy:' + id, 'Сохранить в файл', 'Download') +
          goLink('eraseCopy:' + id, 'Удалить копию'),
      )
    if (action === 'exportCopy')
      return pfShare('Склад-' + id + '.json', JSON.stringify(copy), 'application/json', false)
    if (action === 'eraseCopy')
      return confirmSheet(
        'Удалить копию?',
        snapshotTitle(id) + ' · данные склада сохранятся.',
        'eraseOk:' + id,
        'Удалить',
      )
    if (action === 'eraseOk') {
      await withSnapshots(true, (store) => store.delete(id))
      record('Удалена копия от ' + snapshotTitle(id))
      return refresh()
    }
    if (action === 'restore')
      return confirmSheet(
        'Восстановить склад?',
        'Вернём данные на ' + snapshotTitle(id) + '. Перед этим сохраним текущее состояние отдельной копией.',
        'restoreok:' + id,
        'Восстановить',
      )
    if (action !== 'restoreok') return
    const before = db
    await createStockCopy('undo')
    if (!dir() || route !== 'backup' || before !== db || !$('dialog[open] [data-a="restoreok:' + id + '"]'))
      return
    const data = copy.data
    for (const k of [
      'copyEvery',
      'copyTime',
      'nextCopy',
      'mayStock',
      'negativeSale',
      'defaultPaid',
      'canFiles',
      'price',
      'canCount',
      'cost',
    ])
      data.settings[k] = pref[k]
    data.log.unshift({
      who: user(),
      t: 'Восстановлена копия от ' + snapshotTitle(id),
      at: date(day()) + ' · ' + time(),
    })
    localStorage.setItem('hb-stock-model-v1', JSON.stringify(data))
    db = data
    pref = data.settings
    priceKey = 0
    root()
    toast('Склад восстановлен')
  } catch {
    if (!auto) fail('Не удалось завершить операцию. Проверьте свободное место на устройстве.')
  } finally {
    snapshotJob = false
  }
}
function checkSchedule() {
  if (!comparingStock && pref.copyEvery && Date.now() >= pref.nextCopy && !document.hidden) copyAction('auto')
}
if (!comparingStock) {
  document.addEventListener('visibilitychange', checkSchedule)
  setInterval(checkSchedule, 60000)
  setTimeout(checkSchedule, 250)
}
