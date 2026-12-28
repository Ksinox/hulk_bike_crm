// Обозначение относится к локальному макету. Расчёты и история не зависят от форматирования.
function validSymbol(value) {
  return typeof value === 'string' && /^[\p{L}\p{Sc}.]{1,6}$/u.test(value) && /[\p{L}\p{Sc}]/u.test(value)
}
function currencyUnit(settings = pref) {
  return validSymbol(settings.symbol) ? settings.symbol : '₽'
}
function currencyLabel(label, file = false) {
  return !file && pref.screenCurrency === false ? label : label + ', ' + currencyUnit()
}
function formatValue(value, target, settings = pref) {
  const decimals = settings.moneyDigits === '2' ? 2 : 0
  const digits = Number(value).toLocaleString('ru-RU', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: 2,
  })
  if (target === 'number' || settings[target === 'print' ? 'printCurrency' : 'screenCurrency'] === false)
    return digits
  const symbol = currencyUnit(settings)
  return settings.moneyOrder === 'left' ? symbol + ' ' + digits : digits + ' ' + symbol
}
function currencyPrefs() {
  if (!dir()) return deny()
  const check = (key, text) =>
    '<label class="line"><span class="grow">' +
    text +
    '</span><input type="checkbox" class="option" name="' +
    key +
    '" ' +
    (pref[key] !== false ? 'checked' : '') +
    '></label>'
  sheet(
    'Валюта',
    form(
      'moneyPrefs',
      inp('symbol', 'Обозначение', currencyUnit(), '₽', 'text', 'maxlength="6" required autocomplete="off"') +
        '<small>Меняется только подпись. Суммы остаются прежними.</small>' +
        sel(
          'moneyOrder',
          'Расположение',
          [
            ['right', 'После суммы'],
            ['left', 'Перед суммой'],
          ],
          pref.moneyOrder || 'right',
        ) +
        sel(
          'moneyDigits',
          'После запятой',
          [
            ['auto', 'Только при наличии копеек'],
            ['2', 'Всегда два знака'],
          ],
          pref.moneyDigits || 'auto',
        ) +
        check('screenCurrency', 'Показывать на экране') +
        check('printCurrency', 'Показывать на печати') +
        '<div id="amountPreview" aria-live="polite"></div>',
    ),
  )
  const fields = $('[data-form=moneyPrefs]')
  const show = () => {
    const s = readCurrency(fields.elements)
    $('dialog .error').textContent = ''
    $('#amountPreview').innerHTML = !validSymbol(s.symbol)
      ? '<small>Укажите знак валюты или сокращение до 6 символов</small>'
      : bill([
          ['На экране', formatValue(1250, 'screen', s)],
          ['На печати', formatValue(1250, 'print', s)],
        ])
  }
  fields.oninput = show
  show()
}
function readCurrency(controls) {
  return {
    symbol: controls.symbol.value.trim(),
    moneyOrder: controls.moneyOrder.value,
    moneyDigits: controls.moneyDigits.value,
    printCurrency: controls.printCurrency.checked,
    screenCurrency: controls.screenCurrency.checked,
  }
}
function saveCurrency(el) {
  if (!dir()) return deny()
  const options = readCurrency(el.elements)
  if (!validSymbol(options.symbol)) return fail('Укажите знак валюты или сокращение до 6 символов.')
  Object.assign(pref, options)
  save()
  shut()
  render()
}
