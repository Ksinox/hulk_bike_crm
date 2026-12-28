const p = require('puppeteer-core'),
  path = require('node:path'),
  url = require('node:url'),
  assert = require('node:assert/strict')
const out = path.resolve(process.argv[2])
;(async () => {
  const b = await p.launch({
    executablePath:
      process.env.CHROME_BIN ||
      'C:/Users/Maxpi/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe',
    headless: true,
    args: ['--disable-background-networking'],
  })
  try {
    const errors = []
    const page = await b.newPage()
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.log(e.message)
    })
    await page.setViewport({ width: 390, height: 844, hasTouch: true })
    await page.goto(url.pathToFileURL(path.join(out, 'Склад.html')).href)
    const f = page.frames()[1]
    await f.waitForSelector('.launchHome')
    const scene = async (k, r = 2) => {
      await page.evaluate((r) => selectRole(r, false), r)
      await f.evaluate((k, r) => window.demo(k, r), k, r)
    }
    const wait = (ms = 180) => new Promise((resolve) => setTimeout(resolve, ms))
    const snap = async (name) => {
      await wait(300)
      await page.screenshot({ path: path.join(out, 'compare', name + '.png') })
    }
    const txt = () => f.evaluate(() => document.body.innerText)
    const act = async (k) => {
      const selector = ((await f.$('dialog[open]')) ? 'dialog ' : '') + '[data-a="' + k + '"]'
      assert.ok(await f.$(selector), k + ' ' + (await txt()).slice(-180))
      await f.$eval(selector, (b) => b.scrollIntoView({ block: 'center' }))
      await f.tap(selector)
    }
    await scene('home')
    await act('quick')
    await snap('layoutHB')
    await act('density:4')
    await act('slot:0')
    await snap('tileHB')
    await act('placeSlot:scan')
    await act('applyBoard')
    const board = () =>
      f.evaluate(() => [...document.querySelectorAll('.major .launch')].map((b) => b.dataset.a))
    assert.equal((await board()).length, 4)
    assert.equal((await board())[0], 'scan')
    await scene('home', 1)
    assert.ok(!(await board()).includes('new:inc'))
    await scene('home', 0)
    assert.deepEqual(await board(), ['catalog', 'history', 'scan', 'basket'])
    await scene('home')
    assert.equal((await board())[0], 'scan')
    await act('quick')
    await act('defaultBoard')
    await act('applyBoard')
    await act('catalog')
    await wait(300)
    const first = await f.$('.gesture .line')
    const rect = await first.boundingBox(),
      x = rect.x + rect.width - 28,
      y = rect.y + rect.height / 2
    await page.touchscreen.touchStart(x, y)
    await page.touchscreen.touchMove(x - 64, y)
    await page.touchscreen.touchMove(x - 144, y)
    await page.touchscreen.touchEnd()
    await wait(340)
    assert.ok(await f.$('.gesture.open'), 'swipe')
    await snap('swipeHB')
    await f.tap('.gesture.open .behind .icbtn')
    await f.waitForFunction(() => document.body.innerText.includes('Движение товара'), { timeout: 5000 })
    assert.match(await txt(), /Движение товара/)
    await act('shut')
    await page.keyboard.press('Escape')
    await wait(220)
    await page.touchscreen.touchStart(x - 64, y)
    await f.waitForSelector('dialog[open] .holdActions', { timeout: 5000 })
    await page.touchscreen.touchEnd()
    await wait()
    await snap('longHB')
    assert.match(await txt(), /Переместить в группу/)
    await page.keyboard.press('Escape')
    await act('findList')
    await act('filters')
    await act('catalogView')
    const category = await f.$eval('dialog select[name=group]', (el) => el.options[1].value)
    await f.select('dialog select[name=group]', category)
    await f.tap('dialog [type=submit]')
    assert.equal(await f.$eval('[data-a=resetfilter]', (b) => b.innerText.trim()), category)
    await act('resetfilter')
    await scene('movement')
    await snap('movementHB')
    await scene('oplist')
    await snap('newdocHB')
    await scene('inc')
    assert.equal(await f.$eval('main [name=party]', (el) => el.value), '-1')
    await f.select('main [name=party]', '0')
    await snap('headerHB')
    await act('docscan')
    await act('batchmode:one')
    await act('example')
    assert.match(await txt(), /К документу · 1/)
    await act('example')
    assert.match(await txt(), /Уже в документе/)
    await act('shut')
    await f.tap('.dock [data-a=back]')
    await act('verify')
    await act('post')
    await scene('part')
    assert.match(await txt(), /13 шт\./)
    await scene('scan', 0)
    await act('batch')
    await act('batchmode:one')
    await act('example')
    assert.match(await txt(), /Набор · 1/)
    await act('example')
    assert.match(await txt(), /уже в наборе/)
    await scene('catalog', 0)
    assert.equal(await f.$('.gesture'), null)
    await scene('pick', 0)
    await act('calc')
    await f.evaluate(() => {
      document.querySelector('[name=packs]').value = '3'
      const v = document.querySelector('[name=perPack]')
      v.value = '2'
      v.dispatchEvent(new Event('input', { bubbles: true }))
    })
    assert.equal(await f.$eval('#qty', (q) => q.value), '6')
    await snap('packHB')
    await f.evaluate(() => {
      const v = document.querySelector('[name=packs]')
      v.value = '9'
      v.dispatchEvent(new Event('input', { bubbles: true }))
    })
    assert.ok(await f.$('dialog [data-a=add]:disabled'))
    await scene('edit')
    await f.evaluate(() => {
      window.BarcodeDetector = undefined
      document.querySelector('input[name=name]').value = 'NGK'
    })
    await act('readProduct')
    await act('typeProduct')
    assert.equal(await f.$eval('main input[name=name]', (v) => v.value), 'NGK')
    await act('fields')
    await f.tap('dialog [data-tog=show_tags]')
    await act('shut')
    assert.ok(await f.$eval('main input[name=tags]', (e) => !e.offsetWidth))
    await scene('reportlist')
    await act('pinReport:stock')
    assert.equal(await f.$eval('dialog .reportPick .line', (e) => e.dataset.a), 'report:stock')
    await scene('catalog')
    await f.focus('[data-a="actions:0"]')
    await page.keyboard.press('Enter')
    await act('shelve:0')
    assert.match(await txt(), /Нельзя убрать товар/)
    assert.deepEqual(errors, [])
    console.log('OK layout, roles, swipe, press, stock, scan, repeat, fields, keyboard, archive')
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
