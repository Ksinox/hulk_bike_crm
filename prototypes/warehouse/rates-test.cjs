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

      await scene('priceset')
      await val('name', 'Мастерская')
      await val('cut', 10)
      await submit()
      assert.equal((await saved()).rates[0].values[0], 333)
      await act('rateBindings')
      await f.select('dialog [name=party1]', '1')
      await shot('bindings')
      await submit()
      assert.equal((await saved()).parties[1].tariff, 1)
      await scene('home')
      await act('new:sale')
      await act('additems')
      await act('line:0')
      await submit()
      await act('editor')
      await f.select('main [name=party]', '1')
      assert.equal(await f.$eval('main [name=tariff]', (x) => x.value), '1')
      await act('payall')
      await act('verify')
      await shot('rateVerification')
      await act('post')
      assert.equal((await saved()).docs[0].total, 316.35)
      await scene('catalog')
      await act('part:0')
      await act('quick:sale')
      await f.select('dialog [name=party]', '1')
      assert.equal(await f.$eval('dialog [name=price]', (x) => x.value), '333')
      await shot('rateQuick')
      await submit()
      assert.equal((await saved()).docs[0].total, 316.35)
      await scene('prices')
      await act('pricetab:1')
      await act('deleteRate')
      assert.match(await txt(), /Сервис/)
      await act('dropRate:1')
      const after = await saved()
      assert.equal(after.rates.length, 0)
      assert.equal(after.parties[1].tariff, undefined)
      assert.equal(after.docs[0].tariffTitle, 'Мастерская')
      await scene('priceset')
      await val('name', 'Без цен')
      await f.select('dialog [name=base]', '-1')
      await submit()
      await act('rateBindings')
      await f.select('dialog [name=wh0]', '1')
      await submit()
      await scene('home')
      await act('new:sale')
      await act('additems')
      await act('line:0')
      assert.ok(await f.$('dialog [type=submit]:disabled'))
      assert.match(await txt(), /нет цены/)
      await shot('missingPrice')
      await scene('prices', 0)
      assert.equal(await f.$('[data-a="rateBindings"]'), null)
      await ctx.close()
      console.log('OK rates', width)
    }
    assert.deepEqual(errors, [])
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
