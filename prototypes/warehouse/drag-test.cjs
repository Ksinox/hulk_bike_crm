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
      page.setDefaultTimeout(95000)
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

      for (const [view, host, selector, grip] of [
        ['sortT', '.sortRows', '.sortField', '.handle'],
        ['journalSort', '.sortRows', '.sortField', '.handle'],
        ['plFields', '.plFields', '[data-col]', '.plGrip'],
        ['invoiceBody', '#pf-body', '.pfRow', '.plGrip'],
      ]) {
        await scene(view)
        const rows = await page.$$(host + ' ' + selector)
        const get = async (el) =>
          el.evaluate((n) => {
            const box = n.getBoundingClientRect()
            return [Math.floor(box.left + box.width / 2), Math.floor(box.top + box.height / 2)]
          })
        const a = await rows[0].$(grip),
          b = await rows[1].$(grip)
        await a.evaluate((el) => el.scrollIntoView({ block: 'center' }))
        const [x, y] = await get(a),
          [, end] = await get(b)
        const mouse = width > 500
        const pointer = mouse ? page.mouse : page.touchscreen
        if (mouse) {
          await page.mouse.move(x, y)
          await page.mouse.down()
        } else await pointer.touchStart(x, y)
        const count = async () => page.$eval(host, (el) => el.dataset.moves || '0')
        await page.$eval(host, (el) =>
          new MutationObserver((records) => {
            el.dataset.moves = String(Number(el.dataset.moves || 0) + records.length)
          }).observe(el, { childList: true }),
        )
        for (let i = 1; i <= 5; i++)
          await pointer[mouse ? 'move' : 'touchMove'](x, Math.round(y + ((end - y) * i) / 5))
        await page.waitForSelector(host + ' .plHeld')
        assert.equal(await count(), '0', view)
        if (mouse) await page.mouse.up()
        else await pointer.touchEnd()
        await new Promise((r) => setTimeout(r, 260))
        assert.ok(
          await a.evaluate(
            (el, h, s) => el.closest(s) === document.querySelector(h).querySelectorAll(s)[1],
            host,
            selector,
          ),
          view,
        )
        assert.ok(+(await count()) <= 2, view)
        assert.equal(await page.$('.isReordering'), null)
      }
      console.log(width, 'товары, документы, отчёт, накладная. До отпускания 0 перестановок, после одна')
      assert.deepEqual(errs, [])
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
