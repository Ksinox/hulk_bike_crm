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
        await p.screenshot({ path: path.join(out, 'audit', 'inventory-' + n + '-' + width + '.png') })
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))

      const submit = '!dialog [type=submit]'
      await scene('count')
      await hit('editMenu')
      await hit('invMissing')
      await shot('warn')
      await hit('!#invSkip')
      await hit('invOpen')
      await shot('list')
      await hit('invAll')
      await hit('invAll')
      assert(await p.$eval('main [data-a=invAppend]', (x) => x.disabled))
      await hit('invPick:0')
      await hit('sortList')
      await hit('sortField:qty:-1')
      await hit('acceptSort')
      assert.equal(await p.$eval('[data-a="invPick:0"]', (b) => b.getAttribute('aria-pressed')), 'true')
      await shot('sel')
      await hit('invAppend')
      await shot('doc')
      await hit('editMenu')
      await hit('invMissing')
      assert(!(await p.$('[data-a="invPick:0"]')))
      await hit('back')
      assert.equal((await saved()).items[0].stock[0], 12)
      await hit('verify')
      await shot('review')
      await hit('post')
      const stock = await saved()
      assert.equal(stock.items[0].stock[0], 0)
      assert.equal(stock.docs[0].lines.length, 1)
      await hit('undo')
      await p.type('dialog [name=why]', 'Отмена сверки')
      await hit(submit)
      assert.equal((await saved()).items[0].stock[0], 12)
      await scene('count', 1)
      await hit('editMenu')
      await hit('invMissing')
      assert(await p.$('#invSkip'))
      await hit('invOpen')
      await hit('sortList')
      assert(!(await p.$('dialog [data-a="sortField:buy:1"]')))
      await hit('shut')
      await p.focus('[data-a="invPick:1"]')
      await p.keyboard.press('Enter')
      await hit('invAppend')
      await hit('line:1')
      assert.equal(await p.$eval('dialog input[name=q]', (e) => e.value), '0')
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
