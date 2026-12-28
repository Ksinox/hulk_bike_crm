const assert = require('node:assert/strict')
const path = require('node:path')
const out = path.resolve(process.argv[2])
;(async () => {
  const b = await require('puppeteer-core').launch({ executablePath: process.env.CHROME_BIN, headless: true })
  try {
    for (const width of [390, 320, 1280]) {
      const ctx = await b.createBrowserContext(),
        p = await ctx.newPage(),
        errors = []
      p.on('pageerror', (err) => {
        errors.push(err.message)
        console.log(err.message)
      })
      await p.setViewport({ width, height: width === 320 ? 596 : 850, hasTouch: width < 500 })
      p.setDefaultTimeout(5000)
      await p.goto(require('url').pathToFileURL(path.join(out, 'Терминал.html')).href)
      const scene = (k, r = 2) => p.evaluate((k, r) => window.demo(k, r), k, r)
      const txt = () => p.evaluate(() => document.body.innerText.slice(-450))
      const hit = async (a) => {
        const sel = a.startsWith('!') ? a.slice(1) : '[data-a="' + a + '"]'
        try {
          await p.waitForSelector(sel, { visible: true })
          await p.$eval(sel, (b) => b.scrollIntoView({ block: 'center' }))
          await p[width < 500 ? 'tap' : 'click'](sel)
        } catch (e) {
          console.error(a, await txt())
          throw e
        }
      }
      const shot = async (n) => {
        await new Promise((r) => setTimeout(r, 150))
        await p.screenshot({ path: path.join(out, 'audit', 'rate-index-' + n + '-' + width + '.png') })
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))

      await scene('priceset')
      await p.type('dialog [name=name]', 'Опт')
      await hit('!dialog [type=submit]')
      await hit('rateBindings')
      await p.select('dialog [name=party1]', '1')
      await p.select('dialog [name=wh1]', '1')
      await hit('!dialog [type=submit]')
      await shot('detail')
      await hit('back')
      await shot('index')
      assert.equal((await p.$$('.rateSwipe .rateTags span')).length, 2)
      const sw = await p.waitForSelector('.rateSwipe .face .line')
      const pos = await sw.boundingBox()
      if (width !== 1280) {
        const y = Math.round(pos.y + pos.height / 2)
        await p.touchscreen.touchStart(Math.round(pos.x + pos.width * 0.8), y)
        for (const part of [0.68, 0.54, 0.42, 0.3, 0.25]) {
          await new Promise((resolve) => setTimeout(resolve, 35))
          await p.touchscreen.touchMove(Math.round(pos.x + pos.width * part), y)
        }
        await new Promise((resolve) => setTimeout(resolve, 90))
        await p.touchscreen.touchEnd()
        await p.waitForSelector('.rateSwipe.open')
        await shot('swipe')
      } else {
        await p.focus('[data-a="listOptions:1"]')
        await p.keyboard.press('Enter')
        await shot('options')
      }
      await hit('!' + (width === 1280 ? 'dialog' : '.behind') + ' [data-a="listRename:1"]')
      await p.focus('dialog [name=name]')
      await p.keyboard.press('End')
      await p.type('dialog [name=name]', ' для СТО')
      await hit('!dialog [type=submit]')
      assert.equal((await saved()).rates[0].name, 'Опт для СТО')
      await hit('pricetab:1')
      await hit('back')
      await hit('listOptions:1')
      await hit('!dialog [data-a="listDelete:1"]')
      await shot('delete')
      assert.match(await txt(), /Мастерская/)
      await p.keyboard.press('Escape')
      assert.equal((await saved()).rates.length, 1)
      await hit('listOptions:1')
      await hit('!dialog [data-a="listDelete:1"]')
      await hit('dropRate:1')
      assert.equal((await saved()).rates.length, 0)
      assert.equal((await saved()).storeTariffs[1], 0)
      assert.equal((await saved()).parties[1].tariff, undefined)
      assert.equal(await p.$('.rateSwipe'), null)
      await hit('pricetab:0')
      assert.equal(await p.$('[data-a=deleteRate]'), null)
      await hit('back')
      assert(await p.$('[data-a="pricetab:0"]'))
      assert.deepEqual(errors, [])
      console.log(width, 'OK')
      await ctx.close()
    }
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
