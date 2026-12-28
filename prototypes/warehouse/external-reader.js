// Внешняя клавиатура и сканер ТСД. Слушаем только поле открытого экрана.
// В диагностике остаются длина и время ввода, сам код не записываем.
let wireReport = null
function wireInput() {
  const box = $('#wireCode')
  if (box && !$('dialog').open && !overlay.open) box.focus({ preventScroll: true })
}
function wireScreen() {
  const direct = pref.wireDirect === true
  const report = wireReport !== null
  const suffix = selectedScan('suffix')[1]
  const target =
    scanMode === 'doc'
      ? 'К документу' + (doc?.lines.length ? ' · ' + doc.lines.length : '')
      : !admin()
        ? 'К набору' + (db.cart.length ? ' · ' + db.cart.length : '')
        : ''
  const mode = (on, title, sub, value) =>
    '<label><input type="radio" name="wireMode" value="' +
    value +
    '" ' +
    (on ? 'checked' : '') +
    '><span>' +
    title +
    '<small>' +
    sub +
    '</small></span></label>'
  const actions =
    (scanMode === 'doc' || !admin()
      ? icon('batch', 'Layers', batch ? 'Выключить пакетное сканирование' : 'Пакетное сканирование')
      : '') + icon('scanSettings', 'Settings', 'Настройки сканера')
  terminal(
    'Внешний сканер',
    actions,
    '<div class="wireScreen"><div class="wirePrompt">' +
      I('ScanBarcode', 64) +
      '<b>Считайте штрихкод</b></div>' +
      '<form data-form="wire" class="wireEntry"><input type="text" name="code" id="wireCode" inputmode="none" autocomplete="off" spellcheck="false" aria-label="Штрихкод или артикул" placeholder="Штрихкод или артикул" required maxlength="128" ' +
      (direct ? 'readonly' : '') +
      '>' +
      icon('wireKeyboard', 'Keyboard', 'Ввести с клавиатуры') +
      '<button type="submit" class="btn primary" ' +
      (direct ? 'hidden' : '') +
      '>ОК</button></form>' +
      '<div class="wireInfo" role="status" aria-live="polite"></div>' +
      '<fieldset class="wireModes"><legend>Режим ввода</legend>' +
      mode(!direct, 'Поле ввода', 'Режим 1', 'field') +
      mode(direct, 'По клавишам', 'Режим 2', 'keys') +
      '</fieldset><label class="line wireDiag"><span class="grow">Диагностика</span><input type="checkbox" class="option" id="wireCheck" ' +
      (report ? 'checked' : '') +
      '></label></div>',
    target ? btn(scanMode === 'doc' ? 'back' : 'basket', target, 'ChevronRight', 'btn primary') : '',
    target ? (batch ? 'Пакетный режим' : '') : '',
    '',
    'back',
  )
  const box = $('#wireCode')
  const details = $('.wireInfo')
  const formEl = box.form
  let started
  const showStats = () => {
    details.textContent = wireReport === null ? '' : wireReport || 'Ожидается код и ' + suffix
  }
  showStats()
  const changed = () => {
    if (!box.value) started = undefined
    if (box.value) started ??= performance.now()
    if (wireReport !== null)
      details.textContent = 'Символов · ' + box.value.length + ' · завершение ' + suffix
  }
  box.addEventListener('input', changed)
  const read = (end) => {
    const code = box.value.trim()
    if (!code || $('dialog').open || route !== 'scan') return
    if (wireReport !== null)
      wireReport =
        'Символов · ' +
        code.length +
        ' · ' +
        Math.round(performance.now() - (started ?? performance.now())) +
        ' мс · ' +
        end
    box.value = ''
    started = undefined
    showStats()
    scanned(code)
  }
  formEl.onsubmit = (e) => {
    e.preventDefault()
    e.stopPropagation()
    read('ОК')
  }
  box.onkeydown = wireKeys(box, read, changed, details)
  for (const input of $$('[name=wireMode]'))
    input.onchange = () => {
      pref.wireDirect = input.value === 'keys'
      save()
      refresh()
    }
  $('#wireCheck').onchange = (e) => {
    wireReport = e.target.checked ? '' : null
    showStats()
    wireInput()
  }
  wireInput()
}
function wireKeyboard() {
  const box = $('#wireCode')
  if (!box) return
  box.readOnly = false
  box.inputMode = 'text'
  box.form.querySelector('button[type=submit]').hidden = false
  box.focus()
}
function wireKeys(box, read, changed, details) {
  const suffix = selectedScan('suffix')[1]
  return (e) => {
    if (e.isComposing || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return
    if (e.key === (pref.suffix || 'Enter') && box.value && !e.shiftKey) {
      e.preventDefault()
      read(suffix)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (box.value) details.textContent = 'Для завершения нажмите ' + suffix
    } else if (box.readOnly && (e.key.length === 1 || e.key === 'Backspace')) {
      e.preventDefault()
      if (e.key === 'Backspace') box.value = box.value.slice(0, -1)
      else if (box.value.length < 128) box.value += e.key
      changed()
    }
  }
}

function wireCard() {
  if (!['edit', 'folder'].includes(route) || !canEdit()) return deny()
  sheet(
    route === 'folder' ? 'Штрихкод группы' : 'Штрихкод товара',
    form(
      'wireCard',
      inp('code', 'Считайте код или введите вручную', '', '', 'text', 'required autocomplete="off"') +
        '<small class="wireStatus" role="status"></small>',
      'Подставить код',
    ),
    'wireCard',
  )
  const box = $('dialog [name=code]')
  box.readOnly = !!pref.wireDirect
  box.inputMode = 'none'
  box.onkeydown = wireKeys(
    box,
    () => applyWireCard(box.value.trim()),
    () => {},
    $('.wireStatus'),
  )
  box.onclick = () => {
    box.readOnly = false
    box.inputMode = 'text'
  }
  box.focus()
}
function applyWireCard(code) {
  if (modal !== 'wireCard' || !['edit', 'folder'].includes(route) || !canEdit()) return deny()
  if (!/^[\x20-\x7e]{1,48}$/.test(code)) return fail('Проверьте код. Допустимо до 48 знаков.')
  shut()
  const box = $('main [name=code]')
  box.value = code
  box.focus()
}
