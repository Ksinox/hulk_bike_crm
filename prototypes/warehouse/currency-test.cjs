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
        await p.screenshot({ path: path.join(out, 'audit', 'currency-' + n + '-' + width + '.png') })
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

      await scene('prices', 1)
      assert(!(await p.$('[data-a=currencyPrefs]')))
      await scene('prices')
      await hit('currencyPrefs')
      await hit('!dialog [type=submit]')
      const before = await db()
      await hit('currencyPrefs')
      const change = async (text) => {
        await p.focus('[name=symbol]')
        await p.keyboard.down('Control')
        await p.keyboard.press('a')
        await p.keyboard.up('Control')
        await p.keyboard.type(text)
      }
      await change('<test>')
      await p.keyboard.press('Enter')
      assert(await p.$eval('dialog .error', (el) => !!el.innerText))
      await change('руб.')
      await p.select('[name=moneyOrder]', 'left')
      await p.select('[name=moneyDigits]', '2')
      await hit('!input[name=screenCurrency]')
      await shot('prefs')
      const check = () =>
        p.$$eval('#amountPreview b', (bs) =>
          bs.map((b) => b.innerText.replaceAll(String.fromCharCode(160), ' ')),
        )
      assert.deepEqual(await check(), ['1 250,00', 'руб. 1 250,00'])
      await hit('!dialog [type=submit]')
      await p.reload()
      await scene('prices')
      await hit('currencyPrefs')
      assert.deepEqual(await check(), ['1 250,00', 'руб. 1 250,00'])
      assert.deepEqual((await db()).docs, before.docs)
      assert.deepEqual((await db()).items, before.items)
      await p.keyboard.press('Escape')
      await scene('invoicePdfReady')
      const paper = () => p.$eval('#pfPreview', (e) => e.innerText)
      assert((await paper()).includes('руб.'))
      await shot('print')
      await scene('prices')
      await hit('currencyPrefs')
      await hit('!input[name=screenCurrency]')
      await hit('!input[name=printCurrency]')
      assert.deepEqual(await check(), ['руб. 1 250,00', '1 250,00'])
      await hit('!dialog [type=submit]')
      await scene('invoicePdfReady')
      assert(!(await paper()).includes('руб.'))
      await scene('docs')
      await hit('doc:127')
      assert((await p.$eval('main', (e) => e.innerText)).includes('руб.'))
      await shot('docs')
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
