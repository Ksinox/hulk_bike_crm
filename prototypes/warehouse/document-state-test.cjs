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
      const paid = (base = 'main') => page.$eval(base + ' [name=paid]', (e) => e.valueAsNumber)
      const add = async (kind = 'sale') => {
        await scene(kind)
        await page.select('main [name=party]', kind === 'inc' ? '0' : '1')
        await hit('additems')
        await hit('line:0')
        await submit()
        await hit('editor')
      }
      const option = async (value) => {
        await scene('prices')
        await hit('defaultPaid')
        await page.focus('[value=' + value + ']')
        await page.keyboard.press('Space')
        await settle()
        await shot('state-' + value)
        await submit()
        assert.equal((await data()).settings.defaultPaid, value === 'yes')
      }
      await add()
      assert.equal(await paid(), 0)
      await option('yes')
      const base = await data()
      await add()
      assert.equal(await paid(), 351.5)
      await set('main [name=discount]', 10)
      assert.equal(await paid(), 333)
      await set('main [name=paid]', 127.8)
      await set('main [name=discount]', 15)
      assert.equal(await paid(), 127.8)
      await page.$eval('.paymentInput', (el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
      assert.equal(await page.$eval('#docPaidState', (el) => el.textContent), 'Частично')
      await shot('state-partial')
      await set('main [name=paid]', 400)
      await hit('verify')
      assert(!(await page.$('dialog[open] [data-a=post]')))
      await hit('paynone')
      assert.equal(await paid(), 0)
      await hit('payall')
      assert.equal(await paid(), 314.5)
      await hit('verify')
      await shot('state-check')
      await page.evaluate(() => {
        window.realWrite = Storage.prototype.setItem
        Storage.prototype.setItem = () => {
          throw Error('quota')
        }
      })
      await hit('post')
      assert((await text()).includes('Остатки и оплата не изменились'))
      await shot('state-failure')
      assert.deepEqual((await data()).docs, base.docs)
      assert.deepEqual((await data()).items, base.items)
      await page.evaluate(() => (Storage.prototype.setItem = window.realWrite))
      await hit('post')
      const result = await data()
      assert.equal(result.docs.length, base.docs.length + 1)
      assert.equal(result.items[0].stock[0], base.items[0].stock[0] - 1)
      assert.equal(result.docs[0].paid, 314.5)
      await hit('payHistory')
      assert.equal(await page.$$eval('[data-pay-index]', (els) => els.length), 1)
      await shot('state-history')
      await scene('docs')
      await hit('doc:' + result.docs[0].id)
      await hit('docTools')
      await hit('cloneDoc')
      assert.equal(await paid(), 0)
      await add('inc')
      assert.equal(await paid(), 220)
      await set('main [name=paid]', 80)
      await hit('verify')
      await hit('post')
      assert.equal((await data()).docs[0].paid, 80)
      await scene('catalog')
      await hit('part:0')
      await hit('quick:sale')
      await page.select('dialog [name=party]', '1')
      assert.equal(await paid('dialog'), 351.5)
      await hit('upCount:q')
      assert.equal(await paid('dialog'), 703)
      await set('dialog [name=paid]', 200)
      await set('dialog [name=price]', 400)
      assert.equal(await paid('dialog'), 200)
      await page.$eval('#quickTotal', (el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await shot('state-quick')
      await submit()
      assert.equal((await data()).docs[0].paid, 200)
      assert.equal((await data()).docs[0].total, 760)
      // 0,123 × 1,00 → 0,12. При скидке 5% остаётся 0,11.
      const reports = async () => {
        const totals = []
        for (const kind of ['items', 'daily', 'monthly', 'clients']) {
          await scene(kind)
          const amounts = await page.$$eval('.miniChart b', (els) =>
            els.map((x) =>
              Math.round(Number(x.textContent.replace(/[^0-9,.-]/g, '').replace(',', '.')) * 100),
            ),
          )
          assert(amounts.length > 0, kind)
          totals.push(amounts.reduce((x, y) => x + y, 0))
        }
        return totals
      }
      const before = await reports()
      await scene('catalog')
      await hit('part:3')
      await hit('quick:sale')
      await page.select('dialog [name=party]', '1')
      await set('dialog [name=q]', 0.123)
      await set('dialog [name=price]', 1)
      assert.equal(await paid('dialog'), 0.11)
      await submit()
      assert.equal((await data()).docs[0].total, 0.11)
      await scene('sale')
      await page.select('main [name=party]', '1')
      await hit('additems')
      await hit('line:3')
      await set('dialog [name=q]', 0.123)
      await set('dialog [name=price]', 1)
      assert((await text()).includes('0,11'))
      await submit()
      await hit('editor')
      assert.equal(await paid(), 0.11)
      await hit('verify')
      await hit('post')
      assert.equal((await data()).docs[0].total, 0.11)
      assert.deepEqual(
        (await reports()).map((n, i) => n - before[i]),
        [22, 22, 22, 22],
      )
      await option('no')
      await add()
      assert.equal(await paid(), 0)
      await scene('prices', 1)
      assert(!(await page.$('[data-a=defaultPaid]')))
      await scene('prices', 0)
      assert(!(await page.$('[data-a=defaultPaid]')))
      assert.deepEqual(errs, [])
      console.log(width, 'OK defaults, manual, partial, copy, quick, quota, roles')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
