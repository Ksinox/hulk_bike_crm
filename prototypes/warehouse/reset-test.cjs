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
        await p.screenshot({ path: path.join(out, 'audit', 'reset-' + n + '-' + width + '.png') })
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))
      await scene('setup')
      await hit('periodSettings')
      await hit('askReset:numbers')
      await shot('counter')
      await hit('runReset:numbers')
      const base = await saved()
      for (const [k, no] of [
        ['inc', 1],
        ['sale', 1],
        ['inc', 2],
      ]) {
        await scene(k)
        await p.select('main [name=party]', k === 'sale' ? '1' : '0')
        await hit('additems')
        await hit('line:0')
        await hit('!dialog [type=submit]')
        await hit('editor')
        await hit('verify')
        await hit('post')
        const last = (await saved()).docs[0]
        assert.equal(last.serialNo, no)
        assert.match(await txt(), new RegExp('№00000' + no))
      }
      const data = await saved()
      assert.deepEqual(data.docs.slice(3), base.docs)
      assert.deepEqual(
        data.docs.slice(0, 3).map((d) => d.id),
        [131, 130, 129],
      )
      for (const scope of ['documents', 'base']) {
        await scene('backup')
        await hit('askReset:' + scope)
        await shot(scope)
        await hit('!dialog [type=submit]')
        assert.equal((await saved()).docs.length, data.docs.length)
        await hit('!dialog [name=confirm]')
        await hit('!dialog [type=submit]')
        await p.waitForSelector('.launchHome')
        const clean = await saved()
        assert(!clean.docs.length)
        assert.equal(clean.items.length, scope === 'base' ? 0 : data.items.length)
        assert(clean.items.every((i) => i.equipment || i.stock.every((q) => q === 0)))
        await hit('catalog')
        await shot('catalog-' + scope)
        if (scope === 'base') {
          assert.match(await txt(), /На складе пока нет товаров/)
          await hit('edit')
          await p.type('[name=name]', 'Болт М10')
          await hit('savePart')
          assert.equal((await saved()).items.at(-1).name, 'Болт М10')
        }
        await scene('backup')
        await hit('![data-a^="snapshotInfo:"]')
        await hit('!dialog [data-a^="restore:"]')
        await hit('!dialog [data-a^="restoreok:"]')
        await p.waitForSelector('.launchHome')
        assert.deepEqual((await saved()).docs, data.docs)
        assert.deepEqual((await saved()).items, data.items)
      }
      await scene('backup', 1)
      assert.equal(await p.$('[data-a^="askReset"]'), null)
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
