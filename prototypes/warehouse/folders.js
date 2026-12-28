// Стабильный ключ в cat отделён от подписи и расположения группы.
// У старых карточек без метаданных исходная категория остаётся доступной.
function folderData(key, data = db) {
  return key && Object.hasOwn(data.folderInfo || {}, key) ? data.folderInfo[key] : null
}
function folderName(key) {
  return folderData(key)?.name || key
}
function folderLineage(key, data = db) {
  const keys = [],
    seen = new Set()
  while (key && folderData(key, data)) {
    if (seen.has(key)) return []
    seen.add(key)
    keys.unshift(key)
    key = folderData(key, data).parent
  }
  return keys
}
function folderPath(key) {
  const path = folderLineage(key)
  if (!path.length) return key
  return path
    .map((k) => {
      const f = folderData(k),
        label = folderName(k)
      const peers = db.groups.filter(
        (g) => folderName(g) === label && (folderData(g)?.parent || '') === (f.parent || ''),
      )
      return label + (peers.length > 1 ? ' · ' + (peers.indexOf(k) + 1) : '')
    })
    .join('\\')
}
function folderVisible(key, wh = db.wh) {
  if (!folderData(key)) return true
  const top = folderData(folderLineage(key)[0])
  return !!top && (top.all || !top.stores || top.stores.includes(wh))
}
function goodsGroups(equipment = false, current) {
  return db.groups
    .filter((k) =>
      equipment
        ? k === 'Экипировка'
        : k !== 'Экипировка' && (k === current || aggregate() || folderVisible(k)),
    )
    .map((k) => [k, folderPath(k)])
}
function folderParent() {
  return folderData(group) ? group : ''
}
function belongsToFolder(cat, key) {
  return key === 'Все' || cat === key || (folderData(key) && folderLineage(cat).includes(key))
}
function inCatalog(p, scope = group) {
  if (!aggregate() && !folderVisible(p.cat)) return false
  if (query || view !== 'all' || setting('hideFolders', false) || selecting || copyMode)
    return belongsToFolder(p.cat, scope)
  return group === 'Все' ? !folderData(p.cat) : group === p.cat
}
function folderBadge(k) {
  const x = folderData(k)
  return x.photo
    ? art(x)
    : '<span class="folderArt" style="color:' + safeColor(x.color) + '">' + I('Folder', 29) + '</span>'
}
function folderTrail() {
  const keys = folderLineage(group)
  return (
    '<nav class="folderTrail" aria-label="Путь к группе"' + (lookupScope() === 'Все' ? ' hidden' : '') + '>' +
    icon('folderOpen:-1', 'Home', 'Все товары') +
    keys
      .map(
        (k, i) =>
          I('ChevronRight', 15) +
          (i + 1 === keys.length
            ? '<b aria-current="page">' + esc(folderName(k)) + '</b>'
            : btn('folderOpen:' + db.groups.indexOf(k), esc(folderName(k)), '', 'folderJump')),
      )
      .join('') +
    '</nav>'
  )
}
function folderList() {
  if (
    view !== 'all' ||
    setting('hideFolders', false) ||
    selecting ||
    copyMode ||
    (group !== 'Все' && !folderData(group))
  )
    return ''
  const parent = folderParent()
  const matches = query.trim() && lookupPredicate()
  const scope = lookupScope()
  const field = lookupState().field
  const keys = db.groups
    .filter((k) => {
      const f = folderData(k)
      if (!f || (!aggregate() && !folderVisible(k))) return false
      if (!matches) return (f.parent || '') === parent
      return ['name','code','all'].includes(field) && k !== scope && belongsToFolder(k,scope)
        && matches({name:folderName(k),code:f.code})

    })
    .sort((a, b) => folderName(a).localeCompare(folderName(b), 'ru', { numeric: true }))
  if (!keys.length) return ''
  const inventory = new Map()
  for (const p of active()) {
    if (!folderData(p.cat) || (!aggregate() && !folderVisible(p.cat))) continue
    for (const k of folderLineage(p.cat)) {
      const stat = inventory.get(k) || { q: 0, units: new Set(), count: 0 }
      stat.q = roundQty(stat.q + stock(p))
      if (stock(p)) stat.units.add(p.unit)
      stat.count++
      inventory.set(k, stat)
    }
  }
  return (
    '<div class="folderList">' +
    keys
      .map((k) => {
        const x = folderData(k),
          i = db.groups.indexOf(k),
          stat = inventory.get(k)
        const sum = stat?.units.size > 1 ? stat.count + ' поз.' : qtyText(stat?.q || 0,stat?.units.values().next().value)
        const button = row(
          'folderOpen:' + i,
          esc(folderName(k)),
          esc(x.code || ''),
          folderBadge(k),
          '<b>' + sum + '</b>',
        )
        if (!canEdit()) return button
        return (
          '<div class="gesture" data-folder="' +
          i +
          '"><div class="behind" inert>' +
          icon('folderMove:' + i, 'Folder', 'Переместить группу') +
          icon('folderEdit:' + i, 'Pencil', 'Изменить группу') +
          icon('folderRemove:' + i, 'Trash2', 'Удалить группу') +
          '</div><div class="face">' +
          button +
          icon('folderActions:' + i, 'MoreHorizontal', 'Действия · ' + esc(folderName(k))) +
          '</div></div>'
        )
      })
      .join('') +
    '</div>'
  )
}
function openFolder(i) {
  const k = db.groups[i]
  if (route !== 'catalog' || (i !== -1 && (!folderData(k) || (!aggregate() && !folderVisible(k)))))
    return deny()
  const destination = i === -1 ? 'Все' : k
  const from = group
  const goesUp = i === -1 || folderLineage(from).includes(k)
  group = destination
  query = ''
  view = 'all'
  render()
  if (goesUp) {
    const focus = $('[data-a="folderOpen:' + db.groups.indexOf(from) + '"]')
    if (focus) {
      focus.scrollIntoView({ block: 'nearest' })
      focus.focus({ preventScroll: true })
    }
  }
}
function folderEditor() {
  if (!canEdit()) return deny()
  const item = folderData(db.groups[id])
  if (id >= 0 && !item) return back()
  const parent = item?.parent || (id < 0 && folderData(trail.at(-1)?.g) ? trail.at(-1).g : '')
  startGallery(item || {})
  const all = !item || item.all || !item.stores
  const switchRow = (key, label, on) =>
    '<label class="line"><span class="grow">' +
    esc(label) +
    '</span><input type="checkbox" class="option" name="' +
    key +
    '" ' +
    (on ? 'checked' : '') +
    '></label>'
  const field = (k, label, v, extra = '') =>
    '<label class="itemField"><input type="text" name="' +
    k +
    '" placeholder=" " autocomplete="off" value="' +
    esc(v || '') +
    '" ' +
    extra +
    '><span>' +
    label +
    '</span></label>'
  const color = safeColor(item?.color || '#245ef1')
  const body =
    '<form data-form="folderCreate" class="itemEdit folderForm">' +
    field('name', 'Наименование', item && folderName(db.groups[id]), 'required maxlength="60"') +
    '<div class="codeEntry">' +
    field('code', 'Штрих-код', item?.code, 'maxlength="48"') +
    icon('folderCode', 'WandSparkles', 'Сформировать штрихкод') +
    icon('readProduct', 'ScanBarcode', 'Сканировать') +
    '</div>' +
    '<button type="button" class="line" data-a="folderPalette"><span class="grow">Цвет папки</span><span id="folderTint" style="background:' +
    color +
    '"></span></button><input type="hidden" name="color" value="' +
    color +
    '">' +
    (parent
      ? ''
      : '<fieldset class="folderStores"><legend>Показывать на складах</legend>' +
        switchRow('all', 'Все склады', all) +
        '<div id="folderPlaces" ' +
        (all ? 'hidden' : '') +
        '>' +
        db.places
          .map((label, j) =>
            db.placeInfo?.[j]?.hidden ? '' : switchRow('wh' + j, label, item?.stores?.includes(j)),
          )
          .join('') +
        '</div></fieldset>') +
    picturePicker() +
    '<button type="submit" class="folderSubmit" aria-label="Сохранить группу" hidden></button></form>'
  terminal(
    item ? 'Редактирование группы' : 'Добавление группы',
    icon('folderSave', 'Check', 'Сохранить группу'),
    body,
    '',
    '',
    '',
    'back',
  )
  $('.folderForm [name=all]')?.addEventListener(
    'change',
    (e) => ($('#folderPlaces').hidden = e.target.checked),
  )
}
function commitFolders(groups, folderInfo, message) {
  const next = {
    ...db,
    groups,
    folderInfo,
    log: [{ who: user(), t: message, at: date(day()) + ' · ' + time() }, ...db.log],
  }
  try {
    localStorage.setItem('hb-stock-model-v1', JSON.stringify(next))
  } catch {
    return fail('Не хватает места. Изменения не сохранены.')
  }
  Object.assign(db, next)
  return true
}
function createFolder(f) {
  if (route !== 'folder' || !canEdit()) return deny()
  const oldKey = db.groups[id],
    old = folderData(oldKey)
  if (id >= 0 && !old) return deny()
  const parent = old?.parent || (id < 0 && folderData(trail.at(-1)?.g) ? trail.at(-1).g : '')
  if (
    !f.name ||
    /[<>]/.test(f.name) ||
    f.name.length > 60 ||
    /[\\\u0000-\u001f]/.test(f.name) ||
    ['Все', 'Экипировка', 'Без группы'].includes(f.name) ||
    Object.hasOwn(Object.prototype, f.name)
  )
    return fail('Укажите другое название без обратной косой черты.')
  const matches = (g) => folderName(g).toLocaleLowerCase('ru') === f.name.toLocaleLowerCase('ru')
  if (pref.uniqueGroups !== false && !(old && matches(oldKey)) && db.groups.some(matches))
    return fail('Группа с таким названием уже есть.')
  if (f.code && (!/^[\x20-\x7E]{1,48}$/.test(f.code) || (old?.code !== f.code && knownCode(f.code))))
    return fail('Проверьте штрихкод. Укажите свободный код из цифр или латиницы.')
  const stores = db.places.flatMap((_, i) => (f['wh' + i] ? [i] : []))
  if (!parent && !f.all && !stores.length) return fail('Выберите хотя бы один склад для группы.')
  let key = oldKey || (/['"]/u.test(f.name) ? 'folder-' + db.groups.length : f.name)
  if (!old) for (let suffix = 2; db.groups.includes(key); suffix++) key = f.name + ' · ' + suffix
  const entry = {
    name: f.name,
    parent,
    code: f.code,
    color: safeColor(f.color),
    photo: editPhotos[0] || '',
    all: !parent && !!f.all,
    stores: parent || f.all ? [] : stores,
  }
  const record = old
    ? 'Изменена группа · ' + folderPath(key) + ' → ' + f.name
    : 'Добавлена группа · ' + (parent ? folderPath(parent) + ' › ' : '') + f.name
  if (commitFolders(old ? db.groups : [...db.groups, key], { ...db.folderInfo, [key]: entry }, record)) back()
}

function moveGroupSheet(i, destination = '') {
  const key = db.groups[i]
  const choices = db.groups.filter(
    (g) => folderData(g) && !folderLineage(g).includes(key) && (aggregate() || folderVisible(g)),
  )
  const option = (g, j) =>
    row(
      'folderTarget:' + i + ':' + j,
      esc(g ? folderPath(g) : 'Без группы'),
      '',
      g ? folderBadge(g) : 'Home',
      destination === g ? I('Check', 20) : '',
    )
  sheet(
    'Выбор группы',
    card(option('', -1) + choices.map((g) => option(g, db.groups.indexOf(g))).join('')) +
      primary('folderCommitMove:' + i + ':' + db.groups.indexOf(destination), 'Переместить', 'Check'),
  )
}
function folderActions(a, s) {
  if (!a.startsWith('folder')) return false
  const [i, j] = s.split(':').map(Number),
    key = db.groups[i],
    x = folderData(key)
  if (a === 'folderOpen') return openFolder(i)
  if (!canEdit()) return deny()
  if (route === 'folder') {
    if (a === 'folderSave') return $('.folderForm').requestSubmit()
    if (a === 'folderCode')
      return sheet(
        'Алгоритм генерации штрихкода',
        card(
          row('folderGenerate:12', '12 цифр', '', 'Barcode') +
            row('folderGenerate:16', '16 букв и цифр', '', 'Barcode'),
        ),
      )
    if (a === 'folderGenerate' && [12, 16].includes(i)) {
      $('.folderForm [name=code]').value = nextProductCode(String(i))
      return shut()
    }
    if (a === 'folderPalette') {
      const input = $('.folderForm [name=color]')
      sheet(
        'Выбор цвета',
        '<div class="swatches">' +
          tagColors
            .map((c, t) =>
              btn(
                'folderTint:' + t,
                '<span style="background:' + c + '">' + (input.value === c ? I('Check') : '') + '</span>',
                '',
                'colorChoice',
                'Цвет ' + c,
              ),
            )
            .join('') +
          '</div>' +
          '<div class="between">' +
          btn('folderTint:-1', 'Сбросить', 'RotateCcw', 'link') +
          '<label class="folderOther">Другой цвет<input type="color" id="customTint" value="' +
          safeColor(input.value) +
          '"></label></div>',
      )
      $('#customTint').onchange = (e) => applyFolderTint(e.target.value)
      return
    }
    if (a === 'folderTint') return applyFolderTint(tagColors[i] || '#245ef1')
    return
  }
  if (route !== 'catalog') return deny()
  if (a === 'folderAdd') return go('folder', -1)
  if (!x || (!aggregate() && !folderVisible(key))) return deny()
  if (a === 'folderEdit') return go('folder', i)
  if (a === 'folderActions')
    return actionPopup(folderName(key), [
      ['folderMove:' + i, 'Переместить в группу', 'Folder'],
      ['folderEdit:' + i, 'Изменить группу', 'Pencil'],
      ['folderRemove:' + i, 'Удалить группу', 'Trash2'],
    ])
  if (a === 'folderMove') return moveGroupSheet(i, x.parent || '')
  if (a === 'folderTarget' || a === 'folderCommitMove') {
    const target = j === -1 ? '' : db.groups[j]
    if (
      j !== -1 &&
      (!folderData(target) || folderLineage(target).includes(key) || (!aggregate() && !folderVisible(target)))
    )
      return fail('Нельзя перенести группу в себя или в свою подгруппу.')
    if (a === 'folderTarget') return moveGroupSheet(i, target)
    if ((x.parent || '') === target) return shut()
    const root = folderData(folderLineage(key)[0])
    const moved = {
      ...x,
      parent: target,
      all: !target && !!(root.all || !root.stores),
      stores: target ? [] : [...(root.stores || [])],
    }
    if (
      commitFolders(
        db.groups,
        { ...db.folderInfo, [key]: moved },
        'Перенос группы · ' + folderPath(key) + ' → ' + (target ? folderPath(target) : 'Без группы'),
      )
    )
      return refresh()
    return
  }
  if (a === 'folderRemove' || a === 'folderDelete') {
    const reason = db.groups.some((g) => folderData(g)?.parent === key)
      ? 'Сначала перенесите или удалите вложенные группы.'
      : db.items.some((p) => p.cat === key)
        ? 'Сначала перенесите товары этой группы, включая архивные.'
        : ''
    if (reason) return sheet('Нельзя удалить группу', note(reason) + primary('shut', 'Понятно'))
    if (a === 'folderRemove')
      return confirmSheet('Удалить группу?', esc(folderPath(key)), 'folderDelete:' + i, 'Удалить')
    const info = { ...db.folderInfo }
    delete info[key]
    if (
      commitFolders(
        db.groups.filter((g) => g !== key),
        info,
        'Удалена группа · ' + folderPath(key),
      )
    )
      return refresh()
  }
}
function applyFolderTint(value) {
  const c = safeColor(value)
  $('.folderForm [name=color]').value = c
  $('#folderTint').style.background = c
  shut()
}
