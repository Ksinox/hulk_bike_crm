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
      const stats = async () =>
        page.$$eval('.plScroll tfoot td', (els) =>
          els.map((e) => Number(e.textContent.replace(/\s/g, '').replace(',', '.'))),
        )
      const set = (s, v) =>
        page.$eval(
          s,
          (e, v) => {
            e.value = v
            e.dispatchEvent(new Event('input', { bubbles: true }))
          },
          v,
        )
      const pref = async () => {
        await scene('itemfields')
        await hit('quantityPrefs')
      }
      const mat = async (k, i, q, price) => {
        await scene(k)
        await page.select('main [name=party]', k === 'sale' ? '1' : '0')
        await hit('additems')
        await hit('line:' + i)
        await set('dialog [name=q]', q)
        if (price != null) await set('dialog [name=price]', price)
      }
      const commit = async (snap) => {
        await submit()
        await hit('editor')
        await hit('verify')
        if (snap) await shot('stock-' + snap)
        await hit('post')
        return data()
      }
      const undo = async () => {
        await hit('undo')
        await page.type('dialog [name=why]', 'QA')
        await submit()
        return data()
      }
      const docScreen = async (id) => {
        await scene('docs')
        await hit('doc:' + id)
      }
      await pref()
      const toggle = () => hit('negativeSale', 'data-tog')
      assert.equal(await page.$eval('[data-tog=negativeSale]', (x) => x.checked), false)
      await shot('stock-settings')
      await page.focus('#qtyDigits')
      await page.keyboard.press('End')
      assert.equal(await page.$eval('#qtyDigits', (el) => el.value), '10')
      await toggle()
      await shot('stock-allow')
      const base = await data()
      assert.equal(base.settings.negativeSale, true)
      assert.equal(base.settings.qtyDigits, 10)
      const start = base.items[0].stock[0]
      await mat('sale', 0, start + 1)
      await shot('stock-more')
      assert.match(await page.$eval('#calc', (e) => e.textContent.replace(/\s/g, '')), /Соскидкой5%4569,5/)
      assert.equal(await page.$eval('dialog [type=submit]', (x) => x.disabled), false)
      const sale = await commit('preview')
      const id = sale.docs[0].id,
        key = '0:0',
        est = base.items[0].buy
      assert.equal(sale.docs[0].k, 'sale')
      assert.equal(sale.items[0].stock[0], -1)
      assert.equal(sale.valuation[key], -est * 100)
      await scene('catalog')
      await shot('stock-red')
      await scene('home', 0)
      await hit('catalog')
      await hit('part:0')
      assert.equal(await page.$('dialog [data-a=add]'), null)
      assert.deepEqual((await data()).cart, base.cart)
      await pref()
      await toggle()
      assert.equal((await data()).settings.negativeSale, false)
      // Копия, сделанная до запрета, не должна возвращать разрешение.
      await scene('backup')
      await hit('arcCheck')
      assert((await text()).includes('Проверка пройдена'))
      await hit('shut')
      const file = path.join(out, 'audit', 'deficit-' + width + '.json')
      const restore = async (model) => {
        fs.writeFileSync(file, JSON.stringify({ kind: 'manual', id: Date.now(), data: model }))
        await (await page.$('#arcInput')).uploadFile(file)
      }
      const invalid = structuredClone(sale)
      invalid.items[0].stock[0] = -2
      await restore(invalid)
      await page.waitForFunction(() => document.body.innerText.includes('Проверьте карточки и остатки'), {
        timeout: 4000,
      })
      assert.equal((await data()).items[0].stock[0], -1)
      await restore(sale)
      await page.waitForSelector('dialog[open] [data-a=arcApply]', { timeout: 4000 })
      await settle()
      await hit('arcApply')
      await page.waitForSelector('.launchHome', { timeout: 4000 })
      assert.equal((await data()).items[0].stock[0], -1)
      assert.equal((await data()).settings.negativeSale, false)
      await scene('sale')
      await hit('additems')
      await hit('line:0')
      await shot('stock-blocked')
      assert(await page.$('dialog[open]'))
      assert(!(await page.$('[data-form=line]')))
      assert.equal((await data()).docs.length, sale.docs.length)
      await mat('inc', 0, 2, est + 57)
      const inc = await commit()
      assert.equal(inc.items[0].stock[0], 1)
      assert.equal(inc.valuation[key], (est + 57) * 100)
      assert.equal(inc.docs[0].costLog[0].variance, 5700)
      await shot('stock-closed')
      await scene('plTable')
      const yearly = await stats()
      await shot('stock-pl')
      await docScreen(inc.docs[0].id)
      const ret = await undo()
      assert.equal(ret.items[0].stock[0], -1)
      assert.equal(ret.valuation[key], -est * 100)
      await docScreen(id)
      const original = await undo()
      assert.equal(original.items[0].stock[0], start)
      assert.equal(original.valuation?.[key], base.valuation?.[key])
      await scene('plTable')
      const baseline = await stats()
      assert.equal(yearly[4] - baseline[4], sale.docs[0].total - sale.docs[0].lines[0].basis / 100 - 57)
      await mat('inc', 3, '0.12345678912')
      assert(await page.$eval('dialog [type=submit]', (x) => x.disabled))
      await set('dialog [name=q]', '0.1234567891')
      await shot('stock-digits')
      const oil = await commit()
      assert.equal(oil.items[3].stock[0], 8.1234567891)
      await scene('catalog')
      await shot('stock-oil')
      await docScreen(oil.docs[0].id)
      assert.equal((await undo()).items[3].stock[0], 8)
      await scene('itemfields', 1)
      if (await page.$('[data-a=quantityPrefs]')) await hit('quantityPrefs')
      assert(!(await page.$('dialog [data-tog=negativeSale]')))
      assert.deepEqual(errs, [])
      console.log(width, 'OK отрицательный остаток, возврат, отчёт, точность')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
