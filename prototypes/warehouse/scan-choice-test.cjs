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
        await p.screenshot({ path: path.join(out, 'audit', 'barcode-' + n + '-' + width + '.png') })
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

      const code = '4627102211058'
      const name = 'Запасная свеча M6'
      const duplicate = async () => {
        await scene('catalog')
        await hit('edit')
        await p.type('main [name=name]', name)
        await p.type('main [name=sku]', 'M6-166')
        await p.type('main [name=code]', code)
        await hit('savePart')
      }
      const state = () => p.evaluate(() => document.body.innerText)
      await duplicate()
      assert.match(await state(), /код или артикул уже есть/)
      await scene('codeOptions')
      await shot('policy')
      await hit('!dialog [name=unique]')
      await hit('!dialog [type=submit]')
      const before = await db()
      assert.equal(before.settings.uniqueBarcodes, false)
      await duplicate()
      const snapshot = await db()
      const alt = snapshot.items.at(-1)
      assert.equal(alt.name, name)
      assert.equal(snapshot.items.length, before.items.length + 1)
      await scene('codeOptions')
      await hit('!dialog [name=unique]')
      await hit('!dialog [type=submit]')
      assert.equal((await db()).settings.uniqueBarcodes, true)
      await scene('scan')
      await hit('example')
      assert.equal((await p.$$('[data-a^="part:"]')).length, 2)
      await shot('catalog')
      await hit('part:' + alt.id)
      assert.equal(await p.$eval('main [name=name]',e=>e.value),name)
      await scene('scan', 0)
      await hit('batch')
      await hit('batchmode:one')
      await hit('example')
      assert.equal((await p.$$('dialog [data-a^="selectScan:"]')).length, 2)
      await shot('choice')
      assert.deepEqual((await db()).cart, [])
      await hit('shut')
      assert.deepEqual((await db()).cart, [])
      await hit('example')
      await p.focus('[data-a="selectScan:0"]')
      await p.keyboard.press('Enter')
      assert(await p.$('#qty'))
      await hit('add')
      assert.deepEqual(
        (await db()).cart.map((l) => [l.p, l.q]),
        [[0, 1]],
      )
      await hit('example')
      await hit('selectScan:0')
      assert.match(await state(), /уже в наборе/)
      await hit('shut')
      await scene('inc')
      await p.select('main [name=party]', '0')
      await hit('docscan')
      await hit('batchmode:one')
      await hit('example')
      await shot('receipt')
      await hit('selectScan:' + alt.id)
      assert.match(await state(), /К документу · 1/)
      await hit('example')
      await hit('selectScan:' + alt.id)
      assert.match(await state(), /Уже в документе/)
      await hit('shut')
      await hit('!.dock [data-a=back]')
      assert((await state()).includes(name))
      assert.deepEqual((await db()).docs, before.docs)
      assert.deepEqual((await db()).items, snapshot.items)
      await scene('catalog', 0)
      assert(!(await p.$('[data-a=codeOptions]')))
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
