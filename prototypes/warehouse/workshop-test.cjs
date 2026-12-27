const assert = require('node:assert/strict')
const path = require('node:path')
const url = require('node:url')
const out = path.resolve(process.argv[2])
;(async () => {
  const b = await require('puppeteer-core').launch({
    executablePath: process.env.CHROME_BIN,
    headless: true,
    args: ['--disable-background-networking'],
  })
  try {
    const errors = []
    for (const width of [390, 1280, 320]) {
      const ctx = await b.createBrowserContext()
      const page = await ctx.newPage()
      page.on('pageerror', (err) => errors.push(err.message))
      const mobile = width < 500
      await page.setViewport({ width, height: width === 320 ? 640 : 860, hasTouch: mobile })
      await page.goto(
        url.pathToFileURL(path.join(out, 'Склад.html')).href + '#role=2&screen=home&view=desktop',
      )
      const f = page.frames()[1]
      await f.waitForSelector('[data-a="new:inc"]')
      const shot = async (name) => {
        await f.evaluate(() =>
          Promise.all(
            document
              .getAnimations()
              .filter((a) => a.effect.getTiming().iterations !== Infinity)
              .map((a) => a.finished.catch(() => {})),
          ),
        )
        await page.screenshot({ path: path.join(out, 'nested', 'hb-' + name + '-' + width + '.png') })
      }
      const act = async (k) => {
        const sel = ((await f.$('dialog[open]')) ? 'dialog ' : 'main ') + '[data-a="' + k + '"]'
        assert.ok(await f.$(sel), k + ' absent: ' + (await txt()).slice(-180))
        await f.$eval(sel, (b) => b.scrollIntoView({ block: 'center' }))
        if (mobile) await f.tap(sel)
        else await f.click(sel)
      }
      const scene = (k, r = 2) => f.evaluate((k, r) => window.demo(k, r), k, r)
      const txt = () => f.evaluate(() => document.body.innerText)
      const val = (name, v) => f.$eval('dialog [name="' + name + '"]', (i, s) => (i.value = s), v)
      const submit = () => f.click('dialog [type=submit]')

      const saved = () => f.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))

      await scene('stockNew')
      await shot('newProduct')
      await act('quick:inc')
      assert.match(await txt(), /наименование/i)
      await f.type('main [name=name]', 'Demo')
      await act('quick:inc')
      await act('upCount:q')
      await act('upCount:q')
      await act('downCount:q')
      assert.equal(await f.$eval('dialog [name=q]', (x) => x.value), '2')
      await act('quickProps')
      await shot('quick')
      await val('note', 'Контроль')
      await submit()
      assert.equal((await saved()).items.at(-1).stock[0], 2)
      assert.equal((await saved()).docs[0].note, 'Контроль')
      await act('quick:sale')
      await act('upCount:q')
      await act('upCount:q')
      assert.equal(await f.$eval('dialog [name=q]', (x) => x.value), '2')
      await act('downCount:q')
      await f.focus('dialog [type=submit]')
      await page.keyboard.press('Enter')
      assert.equal((await saved()).items.at(-1).stock[0], 1)
      assert.equal((await saved()).docs[0].k, 'sale')
      await scene('qGoods')
      await act('upCount:q')
      await shot('linePlus')
      await act('moneyCalc')
      await act('useAmount')
      assert.equal(await f.$eval('dialog [name=q]', (x) => x.value), '2')
      await scene('kitStart')
      await act('composition:1')
      await act('kitPick')
      await act('kitLine:0')
      await act('upCount:q')
      await submit()
      await act('kitBuild')
      await act('upCount:q')
      await submit()
      await shot('checkKit')
      await act('kitConfirm')
      assert.deepEqual(
        (await saved()).docs[0].lines.map((l) => l.q),
        [2, 4],
      )
      // PRINT_CHECK
      await page.setViewport({ width: mobile ? 375 : 1100, height: 768, hasTouch: mobile })
      assert.equal(await f.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      await ctx.close()
      console.log('OK workshop', width)
    }
    assert.deepEqual(errors, [])
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
