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
      page.setDefaultTimeout(90000)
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

      await scene('invoiceBody')
      await hit('pfSave')
      assert.ok((await data())?.docs?.length)
      await page.evaluate(() => {
        const key = 'hb-stock-model-v1',
          model = JSON.parse(localStorage.getItem(key))
        const base = model.docs.find((d) => d.k === 'sale')
        model.docs = Array.from({ length: 500 }, (_, i) => ({
          ...base,
          id: i + 1000,
          date: '2026-12-' + String(1 + Math.floor(i / 20)).padStart(2, '0'),
        }))
        localStorage.setItem(key, JSON.stringify(model))
      })
      await page.reload()
      await scene('docs')
      const inspect = async () =>
        page.evaluate(() => {
          const b = document.querySelector('main .body')
          const rows = [...document.querySelectorAll('.docEntry > .line')]
          const drawn = rows.filter((x) => x.checkVisibility({ contentVisibilityAuto: true })).length
          const rect = b.getBoundingClientRect()
          const pivot = document
            .elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
            ?.closest('[data-a]')
          return {
            count: rows.length,
            drawn,
            y: b.scrollTop,
            overflow: b.scrollWidth - b.clientWidth,
            h: b.scrollHeight,
            key: pivot?.dataset.a,
            top: pivot?.getBoundingClientRect().top,
          }
        })
      for (const pct of [0.55, 1]) {
        await page.evaluate((p) => {
          const b = document.querySelector('main .body')
          b.scrollTop = p * (b.scrollHeight - b.clientHeight)
        }, pct)
        await new Promise((r) => setTimeout(r, 400))
        const before = await inspect()
        console.log(width, pct, JSON.stringify(before))
        assert.equal(before.count, 500)
        assert.ok(before.drawn < 120)
        assert.ok(before.overflow <= 1)
        assert.match(before.key, /^doc:/)
        const button = await page.$('[data-a="' + before.key + '"]')
        if (width < 500) await button.tap()
        else {
          await button.focus()
          await page.keyboard.press('Enter')
        }
        await settle()
        await page.click('main [data-a="back"]')
        await settle()
        await new Promise((r) => setTimeout(r, 350))
        const after = await inspect()
        assert.equal(after.key, before.key)
        assert.ok(Math.abs(after.top - before.top) < 2, JSON.stringify(after))
      }
      assert.deepEqual(errs, [])
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
