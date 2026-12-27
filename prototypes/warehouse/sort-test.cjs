const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const out = path.resolve(process.argv[2])
;(async () => {
  const browser = await require('puppeteer-core').launch({
    executablePath: process.env.CHROME_BIN,
    headless: true,
  })
  try {
    for (const width of [390, 320, 1280]) {
      const context = await browser.createBrowserContext(),
        page = await context.newPage(),
        errs = []
      page.on('pageerror', (err) => errs.push(err.message))
      await page.setViewport({ width, height: width === 320 ? 640 : 860, hasTouch: width < 500 })
      await page.goto(require('node:url').pathToFileURL(path.join(out, 'Терминал.html')).href)
      const scene = async (key, r = 2) => {
        await page.evaluate((k, r) => window.demo(k, r), key, r)
        await settle()
      }
      const settle = async () =>
        await page.evaluate(() =>
          Promise.all(
            document
              .getAnimations()
              .filter((a) => a.effect.getTiming().iterations !== Infinity)
              .map((a) => a.finished.catch(() => {})),
          ),
        )
      const hit = async (k, attr = 'data-a') => {
        const sel = ((await page.$('dialog[open]')) ? 'dialog ' : 'main ') + '[' + attr + '="' + k + '"]'
        const h = await page.$$(sel)
        for (const el of h) {
          if (await el.isVisible()) {
            await el.evaluate((x) => x.scrollIntoView({ block: 'center', behavior: 'instant' }))
            if (width < 500) await el.tap()
            else await el.click()
            await settle()
            return
          }
        }
        throw Error('missing ' + k + ' ' + (await text()).slice(-180))
      }
      const text = () => page.evaluate(() => document.body.innerText)
      const shot = (n) => page.screenshot({ path: path.join(out, 'audit', n + '-' + width + '.png') })
      const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))
      const submit = async () => {
        await page.click('dialog[open] [type=submit]')
        await settle()
      }
      await scene('plFields')
      const order = () => page.$$eval('[data-col]', (a) => a.map((x) => x.dataset.col))
      const drag = async () => {
        const handle = await page.$('[data-col=net] .plGrip')
        await handle.evaluate((e) => e.scrollIntoView({ block: 'end' }))
        const b = await handle.boundingBox()
        const top = await page.$eval('.plFields', (e) => e.getBoundingClientRect().top)
        const x = b.x + b.width / 2,
          y = b.y + b.height / 2
        const pointer = width < 500 ? page.touchscreen : page.mouse
        if (width < 500) await pointer.touchStart(x, y)
        else {
          await pointer.move(x, y)
          await pointer.down()
        }
        for (let i = 1; i <= 8; i++)
          await pointer[width < 500 ? 'touchMove' : 'move'](x, y + ((top + 8 - y) * i) / 8)
        await new Promise((r) => setTimeout(r, 360))
        await pointer[width < 500 ? 'touchEnd' : 'up']()
        assert.equal((await order())[0], 'net')
      }
      await drag()
      await hit('shut')
      await hit('plOptions')
      assert.equal((await order()).at(-1), 'net')
      await drag()
      const toggle = async (k) => {
        await page.focus('dialog [name=' + k + ']')
        await page.keyboard.press('Space')
      }
      await toggle('sales')
      await shot('pl-reordered')
      await submit()
      assert.deepEqual(
        await page.$$eval('.plScroll thead th', (a) => a.map((e) => e.textContent).slice(0, 3)),
        ['Месяц', 'Чистая прибыль', 'Остаток на начало'],
      )
      await page.reload()
      await scene('plFields')
      assert.equal((await order())[0], 'net')
      assert.equal((await order())[3], 'sales')
      for (const k of (await order()).filter((k) => k !== 'sales')) await toggle(k)
      assert.equal(await page.$eval('dialog [type=submit]', (e) => e.disabled), true)
      await toggle('net')
      await toggle('month')
      await submit()
      assert.equal(await page.$$eval('thead th', (a) => a.length), 1)
      await page.focus('tbody tr')
      await page.keyboard.press('Enter')
      await settle()
      assert.match(await text(), /Январь/)
      await scene('invoiceBody')
      for (const section of ['head', 'body', 'foot']) {
        const handles = await page.$$('#pf-' + section + ' .plGrip')
        assert.ok(handles.length > 1)
        const last = handles.at(-1)
        await last.focus()
        await page.keyboard.press('Home')
        assert.equal(await last.evaluate((el) => el.closest('.pfRow').dataset.pfRow), section + ':0')
      }
      await shot('print-reorder')
      await hit('pfSave')
      const print = (await data()).printForms[0]
      assert.equal(print.body[0].key, 'sum')
      assert.equal(print.head[0].key, 'party')
      assert.equal(print.foot[0].key, 'text')
      await hit('pfMore:0')
      await hit('pfEdit:0')
      await hit('pfLine:body:0')
      assert.equal(await page.$eval('.pfForm [name=key]', (el) => el.value), 'sum')
      assert.deepEqual(errs, [])
      console.log(width, 'drag OK, visibility, keyboard, storage, monthly detail')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
