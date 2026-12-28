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
function showContactChannels() {
  const editor = $('dialog[open] #partyEdit:not([hidden])')
  if (!admin() || !editor) return
  const toggle = editor.querySelector('[data-a=contactChannels]')
  const menu = editor.querySelector('.contactChannels')
  if (menu.matches(':popover-open')) return menu.hidePopover()
  menu.ontoggle = () => toggle.setAttribute('aria-expanded', String(menu.matches(':popover-open')))
  menu.showPopover()
  const b = toggle.getBoundingClientRect()
  menu.style.left =
    Math.max(12, Math.min(innerWidth - menu.offsetWidth - 12, b.right - menu.offsetWidth)) + 'px'
  menu.style.top =
    Math.max(
      8,
      Math.min(
        innerHeight - menu.offsetHeight - 8,
        b.bottom + menu.offsetHeight + 12 <= innerHeight ? b.bottom + 4 : b.top - menu.offsetHeight - 4,
      ),
    ) + 'px'
  menu.querySelector('button').focus({ preventScroll: true })
}
function phoneChannels() {
  return (
    '<button class="icbtn" type="button" aria-controls="contactChannels" aria-label="Другие способы связи" aria-expanded="false" data-a="contactChannels">' +
    I('EllipsisVertical') +
    '</button>' +
    '<div popover="auto" class="contactChannels" id="contactChannels">' +
    btn('contactLink:wa', 'WhatsApp', 'MessageCircle', 'contactOption') +
    btn('contactLink:business', 'WhatsApp Business', 'Briefcase', 'contactOption') +
    btn('contactLink:copy', 'Копировать номер', 'Copy', 'contactOption') +
    '</div>'
  )
}
async function contactLink(mode, partyIndex) {
  const editor = $('dialog[open] #partyEdit:not([hidden])')
  const party = route === 'people' && partyIndex != null ? db.parties[partyIndex] : null
  if (
    !admin() ||
    (!party && !editor) ||
    !['geo', 'mailto', 'tel', 'sms', 'copy', 'wa', 'business'].includes(mode)
  )
    return
  const key = mode === 'geo' ? 'address' : mode === 'mailto' ? 'email' : 'tel'
  const field = editor?.elements[key]
  const menu = editor?.querySelector('.contactChannels:popover-open')
  menu?.hidePopover()
  const button = editor?.querySelector('[data-a=contactChannels]')
  if (menu) button?.focus({ preventScroll: true })
  const warn = (msg) => {
    if (field) field.focus()
    fail(msg)
  }
  let value = String(party ? party[key] || '' : field.value).trim()
  if (!value)
    return warn(
      key === 'address'
        ? 'Укажите адрес.'
        : key === 'email'
          ? 'Укажите электронную почту.'
          : 'Укажите номер телефона.',
    )
  if (key === 'email' && !/^[^@\s?&]+@[^@\s?&]+$/.test(value)) return warn('Проверьте электронную почту.')
  if (mode === 'copy') {
    try {
      await navigator.clipboard.writeText(value)
      toast('Номер скопирован')
    } catch {
      field?.select()
    }
    return
  }
  const messenger = mode === 'wa' || mode === 'business'
  if (key === 'tel') {
    value = value.replace(/[\s()-]/g, '')
    if (!/^\+?\d{3,15}$/.test(value)) return warn('Проверьте номер телефона.')
    if (messenger) {
      if (/^8\d{10}$/.test(value)) value = '7' + value.slice(1)
      value = value.replace(/^\+/, '')
      if (!/^[1-9]\d{6,14}$/.test(value)) return warn('Укажите телефон с кодом страны.')
    }
  }
  if (editor) editor.closest('dialog').querySelector('.error').textContent = ''
  if (window.WarehousePreview?.contactAction) return window.WarehousePreview.contactAction(mode, value)
  if (messenger) {
    if (mode === 'business')
      return warn('Для выбора WhatsApp Business откройте карточку в приложении Android.')
    window.open('https://wa.me/' + value, '_blank', 'noopener,noreferrer')
    return
  }
  location.href =
    mode === 'geo'
      ? 'geo:0,0?q=' + encodeURIComponent(value)
      : mode + ':' + (mode === 'mailto' ? encodeURIComponent(value).replace('%40', '@') : value)
}
