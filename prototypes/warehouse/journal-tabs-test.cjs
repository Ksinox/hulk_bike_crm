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
      for (const [type, ret, id] of [
        ['inc', 'vendor', 127],
        ['sale', 'back', 125],
      ]) {
        await scene('home')
        await hit('docs')
        await hit('group:' + type)
        assert(await page.$('[data-a="doc:' + id + '"]'))
        await shot('tab-' + type)
        await hit('journalKind:' + ret)
        assert.equal(await page.$('[data-a="doc:' + id + '"]'), null)
        assert(await page.$('button[aria-pressed=true][data-a="journalKind:' + ret + '"]'))
        await shot('tab-' + ret)
        await hit('new:' + ret)
        assert(await page.$('[data-route=editor]'))
        await shot('tab-' + ret + 'Add')
        await hit('back')
        if (await page.$('dialog[open] [data-a=discardChanges]')) await hit('discardChanges')
        assert(await page.$('.journalSubtabs'))
        if (await page.$('.journalSubtabs'))
          assert(await page.$('[aria-pressed=true][data-a="journalKind:' + ret + '"]'))
        await scene(type + 'Journal')
        await hit('new:' + type)
        await hit('targetWh:0')
        assert(await page.$('[data-route=editor]'))
      }
      await scene('vendorJournal')
      await hit('new:vendor')
      await hit('targetWh:0')
      assert(await page.$('[data-route=editor]'))
      await scene('incJournal')
      await page.focus('[data-a="journalKind:vendor"]')
      await page.keyboard.press('Enter')
      assert.equal(await page.evaluate(() => document.activeElement.dataset.a), 'journalKind:vendor')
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
