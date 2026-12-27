// Локальная блокировка устройства. PIN не входит в складской архив.
const lockKey = 'hb-stock-local-pin-v1'
const overlay = document.createElement('dialog')
let lockRecord,
  hiddenSince = null,
  localAttempts = 0,
  nextTry = 0
const pinBox = (name, label) =>
  inp(
    name,
    label,
    '',
    '',
    'password',
    'required inputmode="numeric" minlength="4" maxlength="8" pattern="[0-9]{4,8}" autocomplete="off"',
  )
function securityRows() {
  return block(
    'Безопасность',
    row('pinEdit', 'Защита PIN-кодом', lockRecord ? 'Включена' : 'Выключена', 'ShieldCheck') +
      (lockRecord
        ? row(
            'pinTime',
            'Запрашивать PIN-код',
            lockRecord.minutes
              ? 'Через ' + lockRecord.minutes + ' мин. после сворачивания'
              : 'Сразу после сворачивания',
          ) + row('pinRemove', 'Отключить защиту')
        : ''),
  )
}
function pinSetup(a) {
  if (!dir()) return deny()
  const remove = a === 'pinRemove',
    timing = a === 'pinTime'
  if (!lockRecord && (remove || timing)) return generalStock()
  const fields =
    (lockRecord ? pinBox('current', 'Текущий PIN-код') : '') +
    (!remove && !timing
      ? pinBox('fresh', 'Новый PIN-код · 4–8 цифр') + pinBox('repeat', 'Повторите PIN-код')
      : '') +
    (timing || !lockRecord
      ? inp(
          'minutes',
          'Интервал блокировки, мин',
          lockRecord?.minutes ?? 30,
          '',
          'number',
          'required max="1440"',
        ) + note('0 — сразу при сворачивании. При запуске код запрашивается всегда.')
      : '')
  sheet(
    remove
      ? 'Отключить защиту'
      : timing
        ? 'Интервал блокировки'
        : lockRecord
          ? 'Изменить PIN-код'
          : 'Защита PIN-кодом',
    form(a, fields, remove ? 'Отключить' : lockRecord ? 'Сохранить' : 'Включить'),
    'generalChild',
  )
}
async function pinDigest(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: new Uint8Array(salt), hash: 'SHA-256', iterations: 600000 },
    key,
    256,
  )
  return btoa(String.fromCharCode(...new Uint8Array(bits)))
}
async function checkDevicePin(input, record) {
  if (Date.now() < nextTry)
    throw Error('Повторите через ' + Math.ceil((nextTry - Date.now()) / 1000) + ' сек.')
  if ((await pinDigest(input, record.salt)) !== record.digest) {
    if (++localAttempts >= 5) {
      nextTry = Date.now() + 30000
      localAttempts = 0
    }
    throw Error('Неверный PIN-код')
  }
  localAttempts = nextTry = 0
}
async function pinSubmit(k, v, el) {
  if (!dir() || overlay.open || el.dataset.busy) return
  const prev = lockRecord
  el.dataset.busy = '1'
  try {
    if (prev) await checkDevicePin(v.current, prev)
    if (v.fresh !== v.repeat) throw Error('PIN-коды не совпадают')
    const minutes = Number(v.minutes ?? prev?.minutes)
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440)
      throw Error('Введите целое число от 0 до 1 440 минут.')
    const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)))
    const next =
      k === 'pinRemove'
        ? null
        : k === 'pinTime'
          ? { ...prev, minutes }
          : { minutes, salt, digest: await pinDigest(v.fresh, salt) }
    if (!el.isConnected || !dir() || overlay.open || prev !== lockRecord) return
    if (window.self === window.top) {
      if (next) localStorage.setItem(lockKey, JSON.stringify(next))
      else localStorage.removeItem(lockKey)
    }
    lockRecord = next
    generalStock()
  } catch (err) {
    if (el.isConnected)
      fail(err.name === 'Error' ? err.message : 'На устройстве недоступна локальная защита.')
  } finally {
    delete el.dataset.busy
  }
}
function lockNow() {
  if (!lockRecord || overlay.open) return
  stop()
  overlay.innerHTML =
    '<form class="form">' +
    I('ShieldCheck', 36) +
    '<h2>Халк Байк · Склад</h2>' +
    pinBox('pin', 'Введите PIN-код') +
    '<div role="alert" class="error"></div><button class="btn primary full">Разблокировать</button></form>'
  overlay.showModal()
  overlay.querySelector('input').focus()
}
function startDevice() {
  overlay.id = 'stockLock'
  overlay.setAttribute('aria-label', 'Разблокировка склада')
  document.body.append(overlay)
  overlay.oncancel = (e) => e.preventDefault()
  overlay.onsubmit = async (e) => {
    e.preventDefault()
    e.stopPropagation()
    const el = e.target,
      input = el.elements.pin,
      button = el.querySelector('button')
    if (button.disabled) return
    button.disabled = true
    try {
      await checkDevicePin(input.value, lockRecord)
      if (document.hidden) return
      overlay.close()
      overlay.replaceChildren()
    } catch (err) {
      el.querySelector('.error').textContent = err.message
      input.value = ''
      input.focus()
    } finally {
      button.disabled = false
    }
  }
  window.stockVisibility = (away) => {
    if (away) {
      if (!lockRecord) return
      hiddenSince ??= Date.now()
      document.body.classList.add('stockPrivate')
      if (!lockRecord.minutes) lockNow()
    } else {
      if (hiddenSince !== null && lockRecord && Date.now() - hiddenSince >= lockRecord.minutes * 60000)
        lockNow()
      hiddenSince = null
      document.body.classList.remove('stockPrivate')
    }
  }
  document.addEventListener('visibilitychange', () => window.stockVisibility(document.hidden))
  window.addEventListener('pagehide', () => window.stockVisibility(true))
  window.addEventListener('pageshow', () => window.stockVisibility(false))
  if (window.self === window.top)
    try {
      lockRecord = JSON.parse(localStorage.getItem(lockKey))
    } catch {}
  if (lockRecord) lockNow()
}

// Системное окно отдаёт только выбранный контакт.
let partyRequest
function takeContact() {
  const target = $('#partyEdit')
  if (!target || !admin()) return deny()
  partyRequest = target
  if (window.WarehousePreview?.pickContact) return window.WarehousePreview.pickContact()
  if (navigator.contacts?.select) {
    navigator.contacts
      .select(['name', 'tel'], { multiple: false })
      .then(([p]) => {
        if (p) window.stockContact(p.name?.[0], p.tel?.[0])
      })
      .catch(() => {})
    return
  }
  const file = document.createElement('input')
  file.type = 'file'
  file.accept = '.vcf,text/vcard'
  file.onchange = async () => {
    const v = file.files[0]
    if (!v || target !== partyRequest) return
    if (v.size > 65536) return fail('Выберите один контакт в формате .vcf.')
    const body = (await v.text()).replace(/\r?\n[ \t]/g, '')
    if (target !== partyRequest) return
    if ((body.match(/^BEGIN:VCARD/gim) || []).length !== 1)
      return fail('Выберите файл .vcf с одним контактом.')
    window.stockContact(
      body.match(/^FN(?:;[^:\r\n]*)?:(.*)$/im)?.[1],
      body.match(/^TEL(?:;[^:\r\n]*)?:(?:tel:)?(.*)$/im)?.[1],
    )
  }
  file.click()
}
window.stockContact = (name = '', tel = '') => {
  const el = partyRequest
  partyRequest = null
  if (!el?.isConnected || !admin()) return
  if (!tel && !name) return fail('В контакте нет имени или телефона.')
  if (!el.elements.name.value.trim()) el.elements.name.value = name.trim()
  if (!el.elements.tel.value.trim()) el.elements.tel.value = tel.trim()
  el.elements.tel.focus()
}
function contactRow(field, actions) {
  return '<div class="contactRow">' + field + actions + '</div>'
}
async function contactLink(mode) {
  const el = $('#partyEdit')
  if (!admin() || !el || !['geo', 'mailto', 'tel', 'sms', 'copy'].includes(mode)) return
  const target = el.elements[mode === 'geo' ? 'address' : mode === 'mailto' ? 'email' : 'tel']
  let value = target.value.trim()
  if (!value || !target.reportValidity()) {
    target.focus()
    return
  }
  if (mode === 'copy') {
    try {
      await navigator.clipboard.writeText(value)
      toast('Номер скопирован')
    } catch {
      target.select()
    }
    return
  }
  if (['tel', 'sms'].includes(mode)) {
    value = value.replace(/[\s()-]/g, '')
    if (!/^\+?\d{3,15}$/.test(value)) {
      target.focus()
      return fail('Проверьте номер телефона.')
    }
  }
  if (window.WarehousePreview?.contactAction) return window.WarehousePreview.contactAction(mode, value)
  const href =
    mode === 'geo'
      ? 'geo:0,0?q=' + encodeURIComponent(value)
      : mode + ':' + (mode === 'mailto' ? encodeURIComponent(value).replace('%40', '@') : value)
  location.href = href
}
