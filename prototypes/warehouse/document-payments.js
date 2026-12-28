// В старых документах первая оплата есть только в общей сумме.
// На чтении восстановим разницу, при записи сохраним каждое поступление отдельно.
function paymentsOf(d) {
  const list = d.payments || []
  const opening = round(d.paid - sum(list, (x) => x.v))
  return opening > 0 ? [{ date: d.date, v: opening, method: 'При проведении' }, ...list] : [...list]
}

function validDocPayment(d, x) {
  return (
    x &&
    Number.isFinite(x.v) &&
    x.v > 0 &&
    round(x.v) === x.v &&
    typeof x.method === 'string' &&
    (!('comment' in x) || typeof x.comment === 'string') &&
    typeof x.date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(x.date) &&
    x.date >= d.date &&
    !isNaN(Date.parse(x.date)) &&
    new Date(x.date).toISOString().slice(0, 10) === x.date
  )
}
function showDocPayments(d) {
  return d && posted(d) && payable(d.k) && !d.opening && admin() && cashVisible(d.k)
}
function paymentEditable(x) {
  return dir() && (!pref.closed || x.date > pref.closed)
}
function paymentList(d) {
  if (!showDocPayments(d)) return restricted()
  const payments = paymentsOf(d)
  const rows = payments
    .map((x, i) => ({ x, i }))
    .sort((a, b) => b.x.date.localeCompare(a.x.date) || b.i - a.i)
    .map(({ x, i }) => {
      const editable = paymentEditable(x)
      const label = date(x.date) + ' · ' + money(x.v)
      const line = row(
        editable ? 'payEdit:' + i : '',
        date(x.date),
        esc([x.method, x.comment].filter(Boolean).join(' · ')),
        '',
        '<b>' + money(x.v) + '</b>',
      )
      if (!editable) return line
      return (
        '<div class="gesture rateSwipe" data-pay-index="' +
        i +
        '"><div class="behind" inert>' +
        icon('payRemove:' + i, 'Trash2', 'Удалить платёж ' + label) +
        '</div><div class="face">' +
        line +
        icon('payOptions:' + i, 'MoreHorizontal', 'Действия · ' + label) +
        '</div></div>'
      )
    })
    .join('')
  shell(
    title('Платежи', esc(docLabel(d))) +
      box(
        '<div class="paidBalance">' +
          (debt(d)
            ? 'Осталось оплатить<strong>' + money(debt(d)) + '</strong>'
            : '<strong class="good">' + I('CircleCheck') + ' Оплачено полностью</strong>') +
          '<div><span>Сумма документа<b>' +
          money(d.total) +
          '</b></span><span>Оплачено<b>' +
          money(d.paid) +
          '</b></span></div></div>',
      ) +
      (rows ? card(rows) : '<div class="note">Платежей пока нет</div>'),
    debt(d) ? primary('payment', 'Добавить платёж', 'Plus') : '',
    true,
  )
}
function paymentDialog(d, a, i) {
  if (!showDocPayments(d) || !['doc', 'payments'].includes(route)) return deny()
  if (a === 'payHistory') return go('payments', d.id)
  const x = a === 'payment' ? null : paymentsOf(d)[i]
  if (a !== 'payment' && (route !== 'payments' || !x || !paymentEditable(x))) return deny()
  if (a === 'payOptions')
    return sheet(
      money(x.v) + ' · ' + date(x.date),
      card(
        row('payEdit:' + i, 'Редактировать', '', 'Pencil') +
          row('payRemove:' + i, 'Удалить платёж', '', 'Trash2'),
      ),
    )
  const limit = round(debt(d) + (x?.v || 0))
  if (a === 'payRemove')
    return sheet(
      'Удалить платёж?',
      bill([
        ['Платёж от ' + date(x.date), money(x.v)],
        ['Долг после удаления', money(limit)],
      ]) +
        form(
          'payRemove',
          inp('reason', 'Причина', '', '', 'text', 'required maxlength="200"'),
          'Удалить платёж',
        ),
      'payRemove:' + i,
    )
  if (!limit) return toast('Документ уже оплачен')
  const methods = ['Перевод', 'Наличные', 'Карта']
  if (x && !methods.includes(x.method)) methods.push(x.method)
  sheet(
    x ? 'Изменить платёж' : 'Оплата · ' + esc(docNumber(d)),
    bill([
      ['Сумма документа', money(d.total)],
      [x ? 'Доступно для этого платежа' : 'Осталось', money(limit)],
    ]) +
      form(
        'payment',
        '<div class="payAmount">' +
          number('v', currencyLabel('Сумма'), x?.v ?? limit, 0, limit) +
          icon('moneyCalc', 'Calculator', 'Рассчитать сумму платежа') +
          '</div>' +
          '<output class="paymentDue" aria-live="polite"></output>' +
          inp(
            'date',
            'Дата',
            x?.date ?? day(),
            '',
            'date',
            'min="' + d.date + '" max="' + day() + '" required',
          ) +
          sel('method', 'Способ', methods, x?.method) +
          '<label>Комментарий<textarea name="comment" rows="2" maxlength="300">' +
          esc(x?.comment || '') +
          '</textarea></label>' +
          (x ? inp('reason', 'Причина изменения', '', '', 'text', 'required maxlength="200"') : ''),
        x ? 'Сохранить изменения' : 'Записать оплату',
      ),
    x ? 'payEdit:' + i : 'payment',
  )
  const amount = $('dialog [name=v]')
  amount.onfocus = () => amount.select()
  if (document.activeElement === amount) amount.select()
  recalcDue()
}
function recalcDue() {
  const field = $('dialog [data-form="payment"] input[name=v]')
  if (!field) return
  const v = field.valueAsNumber,
    amount = +field.max
  const invalid = !Number.isFinite(v) || v <= 0 || v > amount || round(v) !== v
  field.form.querySelector('button[type=submit]').disabled = invalid
  const caption = field.form.querySelector('.paymentDue')
  field.setAttribute('aria-invalid', String(invalid))
  caption.classList.toggle('warn', invalid)
  caption.textContent =
    v > amount
      ? 'Можно внести до ' + money(amount)
      : invalid
        ? 'Введите сумму в рублях и копейках'
        : v === amount
          ? 'Документ будет оплачен полностью'
          : 'Останется оплатить ' + money(round(amount - v))
}
document.addEventListener('input', (e) => {
  if (e.target.matches('dialog [data-form="payment"] input[name=v]')) recalcDue()
})

function submitDocPayment(d, f, remove) {
  if (!showDocPayments(d) || !['doc', 'payments'].includes(route)) return deny()
  if (db.offline) return fail('Для записи платежа нужно подключение.')
  const [action, index] = modal.split(':'),
    list = paymentsOf(d)
  const x = list[+index]
  if (
    remove !== (action === 'payRemove') ||
    (action !== 'payment' && (!x || !paymentEditable(x) || !f.reason))
  )
    return deny()
  const value = { date: f.date, v: Number(f.v), method: f.method, comment: f.comment || '' }
  if (!remove) {
    if (!validDocPayment(d, value) || value.date > day()) return fail('Проверьте сумму и дату платежа.')
    if (pref.closed && value.date <= pref.closed) return fail('Этот период уже закрыт директором.')
  }
  if (remove) list.splice(+index, 1)
  else if (x) list[+index] = value
  else list.push(value)
  const paid = sum(list, (p) => p.v)
  if (paid > d.total) return fail('Сумма превышает остаток по документу.')
  const describe = (p) =>
    money(p.v) + ' · ' + date(p.date) + ' · ' + p.method + (p.comment ? ' · ' + p.comment : '')
  const log =
    (remove ? 'Удалён платёж' : x ? 'Изменён платёж' : 'Оплата') +
    ' по ' +
    docNumber(d) +
    ' · ' +
    (remove ? describe(x) : x ? describe(x) + ' → ' + describe(value) : describe(value)) +
    (x ? ' · ' + f.reason : '')
  const next = { ...d, paid, payments: list, changedAt: new Date().toISOString() }
  const event = { who: user(), t: log, at: date(day()) + ' · ' + time() }
  const docs = db.docs.map((doc) => (doc === d ? next : doc))
  const events = [event, ...db.log]
  try {
    localStorage.setItem('hb-stock-model-v1', JSON.stringify({ ...db, docs, log: events }))
  } catch {
    return fail('Не удалось сохранить платёж. Освободите место и повторите.')
  }
  db.docs = docs
  db.log = events
  refresh()
  toast(remove ? 'Платёж удалён' : x ? 'Платёж изменён' : 'Платёж записан')
}

// Значение копируется в новый документ. У старых документов и черновиков
// собственная сумма. Изменение настройки не создаёт платежей в истории.
function startFullyPaid(k) {
  return pref.defaultPaid === true && (k === 'inc' || k === 'sale') && permit(k) && cashVisible(k)
}
function paymentDefaultSheet() {
  if (!dir()) return deny()
  sheet(
    'Статус нового документа',
    form(
      'defaultPaid',
      '<fieldset class="defaultPayment"><legend>Приходы и продажи</legend>' +
        [
          ['no', 'Не оплачен', 'Сумму оплаты вводит сотрудник.'],
          ['yes', 'Оплачен', 'Вся сумма подставляется с учётом скидки.'],
        ]
          .map(
            ([value, label, hint]) =>
              '<label><input type="radio" name="initial" value="' +
              value +
              '" ' +
              ((pref.defaultPaid === true) === (value === 'yes') ? 'checked' : '') +
              '><span>' +
              label +
              '<small>' +
              hint +
              '</small></span></label>',
          )
          .join('') +
        '</fieldset>' +
        '<div class="dueExample" aria-live="polite"></div>' +
        '<small class="muted">Перед проведением можно изменить сумму. Старые документы и черновики сохранят свои оплаты.</small>',
      'Сохранить',
    ),
    'defaultPaid',
  )
  const f = $('dialog [data-form=defaultPaid]')
  f.onchange = () => {
    const full = f.elements.initial.value === 'yes'
    $('.dueExample').innerHTML = bill([
      ['Пример продажи', money(1500)],
      ['В оплату', money(full ? 1500 : 0)],
      ['Долг покупателя', money(full ? 0 : 1500), full ? '' : 'warn'],
    ])
  }
  f.onchange()
}
function savePaymentDefault(value) {
  if (!dir() || modal !== 'defaultPaid' || !['yes', 'no'].includes(value)) return deny()
  const full = value === 'yes'
  if (full !== (pref.defaultPaid === true)) {
    const next = { ...pref, defaultPaid: full }
    const event = {
      who: user(),
      t: 'Статус новых приходов и продаж · ' + (full ? 'Оплачен' : 'Не оплачен'),
      at: date(day()) + ' · ' + time(),
    }
    const log = [event, ...db.log]
    try {
      localStorage.setItem('hb-stock-model-v1', JSON.stringify({ ...db, settings: next, log }))
    } catch {
      return fail('Не удалось сохранить настройку. Освободите место и повторите.')
    }
    db.settings = pref = next
    db.log = log
  }
  refresh()
}
function paidInput(d) {
  return (
    '<div class="paymentInput">' +
    number('paid', currencyLabel('Уже оплачено'), d.paid) +
    '<div class="paymentChoices" role="group" aria-label="Заполнить сумму оплаты">' +
    btn('paynone', 'Без оплаты') +
    btn('payall', 'Вся сумма') +
    '</div></div>'
  )
}
function setPaidMode(full) {
  if (route !== 'editor' || !doc || !payable(doc.k) || !cashVisible(doc.k)) return deny()
  const input = $('main [name=paid]')
  if (!input) return
  doc.fullPayment = full
  input.value = full ? total(doc) : 0
  syncDoc()
}
function syncPaidInput(d) {
  const field = $('main [name=paid]')
  if (!field) return
  if (d.fullPayment === true && payable(d.k) && cashVisible(d.k)) {
    d.paid = d.total
    field.value = d.paid
  }
  const bad =
    field.value === '' ||
    !Number.isFinite(d.paid) ||
    round(d.paid) !== d.paid ||
    d.paid > d.total ||
    d.paid < 0
  field.setAttribute('aria-invalid', String(bad))
  $('main [data-a=payall]').setAttribute('aria-pressed', String(!bad && d.fullPayment === true))
  $('main [data-a=paynone]').setAttribute('aria-pressed', String(!bad && !d.paid && !d.fullPayment))
  return bad
}
