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
            if (width < 500) {
              await page.evaluate(() => {
                window.tapped = false
                window.addEventListener('click', () => (window.tapped = true), { capture: true, once: true })
              })
              await el.tap()
              await page.waitForFunction(() => window.tapped, { timeout: 3500 })
            } else await el.click()
            await settle()
            return
          }
        }
        throw Error('missing ' + k + ' ' + (await text()).slice(-180))
      }
      const text = () => page.evaluate(() => document.body.innerText)
      const shot = (n) => page.screenshot({ path: path.join(out, 'audit', n + '-' + width + '.png') })
      const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))
      await scene('home')
      await hit('buyers')
      await hit('reverseParty')
      const initial = await data()
      const use = async (db, r = 2) => {
        await page.evaluate((d) => localStorage.setItem('hb-stock-model-v1', JSON.stringify(d)), db)
        await page.reload()
        await scene('home', r)
        await page.evaluate(() => {
          window.sent = []
          window.WarehousePreview = {
            pickContact: () => {},
            contactAction: (...args) => window.sent.push(args),
            exportFile: (name, data, type, share) => (window.last = { name, data, type, share }),
            batchFiles: (items, w, share) => (window.batch = { items: JSON.parse(items), w, share }),
          }
        })
      }
      const sample = structuredClone(initial)
      sample.settings.partyGuide = true
      sample.settings.swipeGuide = true
      sample.settings.catalog2mode = 0
      const fits = async (name) => {
        await settle()
        await page.evaluate(
          () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
        )
        const info = await page.evaluate(() => {
          const layer = document.querySelector('[data-guide]')
          const r = layer.querySelector('span').getBoundingClientRect()
          return [
            r.left >= 0 && r.right <= innerWidth + 1 && r.top > 0 && r.bottom <= innerHeight + 1,
            layer === document.activeElement,
            document.querySelector('main').inert,
          ]
        })
        await shot('walk-' + name)
        assert.deepEqual(info, [true, true, true])
      }
      try {
        await use(sample)
        await hit('catalog')
        await fits('swipe')
        assert.ok(await page.$('.gesture.open'))
        if (width === 1280) {
          await page.setViewport({ width: 705, height: 500 })
          await fits('resize')
          await page.setViewport({ width: 1280, height: 860 })
          await page.keyboard.press('Escape')
        } else if (width === 320) await page.evaluate(() => window.warehouseBack())
        else await page.tap('.swipeLesson strong')
        await settle()
        assert.ok(!(await page.$('.gesture.open,main[inert],.swipeLesson')))
        assert.deepEqual((await data()).items, sample.items)
        assert.deepEqual((await data()).docs, sample.docs)
        await scene('home')
        await hit('buyers')
        await fits('directory')
        await page.keyboard.press('Enter')
        await settle()
        await hit('partyMenu')
        await hit('shut')
        await page.reload()
        await scene('home')
        await hit('suppliers')
        assert.ok(!(await page.$('[data-guide]')))
        await scene('home')
        await hit('catalog')
        assert.ok(!(await page.$('[data-guide]')))
        await use(sample, 0)
        await hit('catalog')
        assert.ok(!(await page.$('[data-guide]')))
        assert.deepEqual(errs, [])
        console.log(width, 'ok')
      } catch (e) {
        await shot('walk-failed')
        console.error(errs, (await text()).slice(-300))
        throw e
      }
      await context.close()
    }
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
