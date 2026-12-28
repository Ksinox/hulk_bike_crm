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
      p.setDefaultTimeout(7500)
      await p.setViewport({ width, height: width === 320 ? 596 : 850, hasTouch: width < 500 })
      await p.goto(require('url').pathToFileURL(path.join(out, 'Терминал.html')).href)
      const scene = (k, r = 2) => p.evaluate((k, r) => window.demo(k, r), k, r)
      const hit = async (a) => {
        const selector = a.startsWith('!') ? a.slice(1) : '[data-a="' + a + '"]'
        try {
          await p.waitForSelector(selector, { visible: true })
          await p.$eval(selector, (el) => el.scrollIntoView({ block: 'center' }))
          await p[width < 500 ? 'tap' : 'click'](selector)
        } catch (err) {
          console.error(a, await p.evaluate(() => document.body.innerText.slice(-250)))
          throw err
        }
      }
      const shot = async (n) => {
        await new Promise((r) => setTimeout(r, 140))
        await p.screenshot({ path: path.join(out, 'audit', 'theme-' + n + '-' + width + '.png') })
        assert.equal(
          await p.evaluate(() =>
            [document.documentElement, ...document.querySelectorAll('dialog[open],.pad')].every(
              (el) => el.clientWidth >= el.scrollWidth - 1,
            ),
          ),
          true,
          n,
        )
      }
      const db = () => p.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))
      await p.evaluate(() => {
        window.barLog = []
        window.WarehousePreview = { systemBars: mode => window.barLog.push(mode) }
      })
      await scene('lesson')
      await scene('setup')
      assert.equal(await p.evaluate(() => window.barLog.at(-1)), 'light')
      assert(await p.evaluate(() => window.barLog.includes('lesson')))
      await hit('look')
      await hit('lookTheme')
      await hit('lookSet:1')
      await shot('look')
      assert.equal(await p.evaluate(() => window.barLog.at(-1)), 'dark')
      await hit('lookCatalog')
      await shot('chooser')
      await hit('!.sizeChoice label:nth-child(3)')
      await hit('!dialog [type=submit]')
      await hit('![data-tog=look2dates]')
      for (const k of ['min', 'inc', 'sale', 'count', 'move', 'back', 'vendor']) {
        await hit('lookPalette:' + k)
        if (k === 'min') await shot('palette')
        await hit(
          'lookTint:' +
            k +
            ':' +
            (['inc', 'min'].includes(k) ? 1 : ['sale', 'count', 'move', 'back', 'vendor'].indexOf(k) + 4),
        )
      }
      const before = await db()
      assert.equal(before.settings.look2inc, '#c2185b')
      assert.equal(before.settings.catalog2mode, 2)
      await scene('home')
      await shot('home')
      await hit('catalog')
      assert(await p.$('.gridmode .qtyTone'))
      await shot('goods')
      await scene('inc')
      await p.select('main [name=party]', '0')
      await hit('additems')
      await hit('line:0')
      await hit('!dialog [type=submit]')
      await hit('editor')
      await shot('draft')
      await hit('verify')
      await hit('post')
      assert(await p.$('.changedAt'))
      await shot('posted')
      await scene('docs')
      assert.match(await p.evaluate(() => document.body.innerText), /Изм\. /)
      assert(await p.$('.tile.docTint[style*="c2185b"]'))
      await shot('docs')
      await scene('home', 1)
      assert.equal(await p.evaluate(() => window.barLog.at(-1)), 'light')
      assert.equal(await p.$('html.stockDark'), null)
      await p.reload()
      await scene('look')
      assert(await p.$('html.stockDark'))
      await hit('lookTheme')
      await p.focus('[data-a="lookSet:0"]')
      await p.keyboard.press('Enter')
      await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }])
      await p.waitForSelector('html.stockDark')
      await hit('lookTheme')
      await hit('lookSet:2')
      assert.equal(await p.$('html.stockDark'), null)
      await hit('![data-tog=look2dates]')
      await scene('docs')
      assert.doesNotMatch(await p.evaluate(() => document.body.innerText), /Изм\. /)
      await shot('day')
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
