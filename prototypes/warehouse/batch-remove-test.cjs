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
      page.on('pageerror', (err) => console.error(err.message) || errs.push(err.message))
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
      const set = (s, v) =>
        page.$eval(
          s,
          (e, v) => {
            e.value = v
            e.dispatchEvent(new Event('input', { bubbles: true }))
          },
          v,
        )
      await scene('inc')
      await hit('additems')
      await hit('line:0')
      await submit()
      await hit('editor')
      await hit('editMenu')
      await hit('draft')
      const seed = await data()
      seed.drafts[0].customNo = 'TEST-164'
      const key = seed.drafts[0].temp
      const start = async (model, r = 2) => {
        await page.evaluate((x) => localStorage.setItem('hb-stock-model-v1', JSON.stringify(x)), model)
        await page.reload()
        await scene('home', r)
        await hit('docs')
        await hit('terminalMenu')
        await hit('selectDocs')
      }
      await start(seed, 1)
      assert.equal(await page.$('[data-a=batchRemove]'), null)
      await start(seed)
      assert(await page.$('[data-a=batchRemove]:disabled'))
      await hit('markDraft:' + key)
      await hit('markDoc:125')
      await shot('batch-chosen')
      assert.equal(await page.$$eval('.choosingDoc [aria-pressed=true]', (xs) => xs.length), 2)
      await hit('batchRemove')
      await shot('batch-remove')
      await hit('shut')
      assert.deepEqual((await data()).docs, seed.docs)
      const confirm = async () => {
        await set('dialog [name=why]', 'Учебная отмена')
        await submit()
      }
      await hit('batchRemove')
      await page.evaluate(() => {
        window.origSet = Storage.prototype.setItem
        Storage.prototype.setItem = function () {
          throw Error('quota')
        }
      })
      await confirm()
      assert.match(await text(), /свободное место/)
      assert.deepEqual((await data()).docs, seed.docs)
      await page.evaluate(() => (Storage.prototype.setItem = window.origSet))
      await confirm()
      const saved = await data()
      const sale = saved.docs.find((d) => d.id === 125)
      assert.equal(sale.cancel, 'Учебная отмена')
      assert.equal(sale.removed, true)
      assert.equal(saved.drafts.length, 0)
      assert.equal(saved.log.length, seed.log.length + 2)
      assert.equal(saved.items[3].stock[0], seed.items[3].stock[0] + 2)
      assert.equal(await page.$('[data-a="doc:125"]'), null)
      const invalid = structuredClone(seed)
      invalid.settings.closed = invalid.docs.find((d) => d.id === 125).date
      await start(invalid)
      for (const k of ['markDoc:128', 'markDoc:125', 'markDraft:' + key, 'batchRemove']) await hit(k)
      await confirm()
      assert.match(await text(), /закрытый период/)
      assert.deepEqual((await data()).items, invalid.items)
      assert.deepEqual((await data()).docs, invalid.docs)
      assert.equal((await data()).drafts.length, 1)
      await hit('shut')
      await hit('markDoc:125')
      await hit('batchRemove')
      await confirm()
      assert.equal((await data()).items[0].stock[0], invalid.items[0].stock[0] + 1)
      const paired = structuredClone(seed)
      const src = paired.docs.find((d) => d.id === 125)
      paired.docs.unshift({ ...src, id: paired.next++, k: 'back', origin: src.id })
      await start(paired)
      await hit('markDoc:125')
      await hit('batchRemove')
      await confirm()
      assert.match(await text(), /связанные операции/)
      await hit('shut')
      await hit('markDoc:' + paired.docs[0].id)
      await hit('batchRemove')
      await confirm()
      assert.deepEqual((await data()).items, paired.items)
      assert.equal((await data()).docs.filter((d) => d.removed).length, 2)
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      assert.deepEqual(errs, [])
      console.log(width, 'OK')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
