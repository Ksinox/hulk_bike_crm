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
      await scene('storeForm')
      await hit('shut')
      const key = 'hb-stock-model-v1'
      await hit('storeSort')
      const initial = await data()
      const sample = structuredClone(initial)
      sample.places.push('Запасной', 'Отдел сервиса')
      sample.wh = 3
      sample.items.forEach((p, i) => {
        p.stock.push(0, i === 0 ? 2 : 0)
      })
      sample.items[0].only = [3]
      sample.storeTariffs = { 2: 0, 3: 1 }
      sample.rates = [{ name: 'Детали', values: { 0: 200 } }]
      sample.placeInfo = { 2: { color: '#ffeedd' }, 3: { color: '#aabbcc' } }
      sample.docs[0].wh = 3
      sample.docs[0].costLog = [{ w: 3, p: 0, before: null, after: 1400 }]
      sample.docs.find((x) => x.k === 'move').to = 3
      sample.valuation = { '3:0': 1400 }
      sample.cart = [{ p: 0, q: 1, wh: 3 }]
      sample.expenses[0].wh = 3
      sample.drafts = [{ k: 'move', wh: 0, to: 3 }]
      sample.folderInfo = { A: { stores: [3] } }
      const use = async (db, r = 2) => {
        await page.evaluate((k, d) => localStorage.setItem(k, JSON.stringify(d)), key, db)
        await page.reload()
        await scene('stock', r)
      }
      await use(sample)
      await hit('findList')
      await page.type('main #search', 'сервиса')
      assert.equal(await page.$$eval('[data-store]', (els) => els.length), 1)
      await hit('storeSort')
      assert.match(await text(), /Отдел сервиса/)
      await hit('findList')
      await hit('storeMenu')
      await hit('shut')
      const del = async (n) => {
        await page.focus('[data-a="storeForm:' + n + '"]')
        await page.keyboard.press('Delete')
        await settle()
      }
      for (const [i, rx] of [
        [0, /Основной склад нужен/],
        [1, /документы|остатки/],
        [3, /выберите другой склад/],
      ]) {
        await del(i)
        assert.match(await text(), rx)
        await hit('shut')
      }
      const sel = '[data-store="2"] .line'
      const box = await (await page.$(sel)).boundingBox()
      const x = box.x + box.width * 0.73,
        y = box.y + box.height / 2
      if (width < 500) {
        await page.touchscreen.touchStart(x, y)
        for (const dx of [18, 43, 70, 94, 110]) {
          await new Promise((resolve) => setTimeout(resolve, 35))
          await page.touchscreen.touchMove(x - dx, y)
        }
        await new Promise((resolve) => setTimeout(resolve, 105))
        await page.touchscreen.touchEnd()
      } else {
        await page.mouse.move(x, y)
        await page.mouse.down()
        await page.mouse.move(x - 110, y, { steps: 5 })
        await page.mouse.up()
      }
      await settle()
      assert.ok(await page.$('[data-store="2"].open'))
      await shot('store-swipe')
      await hit('storeRemove:2')
      await shot('store-confirm')
      await hit('shut')
      assert.deepEqual((await data()).places, sample.places)
      await del(2)
      await hit('storeDelete:2')
      let d = await data()
      assert.deepEqual(d.places, [...initial.places, 'Отдел сервиса'])
      assert.equal(d.wh, 2)
      assert.deepEqual(d.items[0].only, [2])
      assert.deepEqual(d.items[0].stock, [...initial.items[0].stock, 2])
      assert.equal(d.storeTariffs[2], 1)
      assert.equal(d.placeInfo[2].color, '#aabbcc')
      assert.equal(d.docs[0].wh, 2)
      assert.equal(d.docs[0].costLog[0].w, 2)
      assert.equal(d.docs.find((x) => x.k === 'move').to, 2)
      assert.equal(d.drafts[0].to, 2)
      assert.equal(d.cart[0].wh, 2)
      assert.equal(d.expenses[0].wh, 2)
      assert.deepEqual(d.folderInfo.A.stores, [2])
      assert.deepEqual(d.valuation, { '2:0': 1400 })
      await use(initial, 1)
      assert.equal(await page.$('[data-a="create:stock"],[data-store]'), null)
      await scene('stock', 0)
      assert.equal(await page.$('[data-a="create:stock"],[data-store]'), null)
      assert.deepEqual(errs, [])
      console.log(width, 'склады, поиск, свайп, Delete, отказ, перенос ссылок, права OK')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
