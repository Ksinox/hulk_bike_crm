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
        await p.screenshot({ path: path.join(out, 'audit', 'docpay-' + n + '-' + width + '.png') })
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))

      const put = async (name, value) =>
        p.$eval(
          'dialog [name=' + name + ']',
          (field, value) => {
            field.value = value
            field.dispatchEvent(new Event('input', { bubbles: true }))
          },
          value,
        )
      const submit = '!dialog [type=submit]'
      const doc = async () => (await saved()).docs.find((d) => d.id === 127)
      await scene('incomingdoc')
      await hit('payHistory')
      await shot('list')
      await hit('payment')
      const dateBox = await p.$eval('dialog input[type=date]', (e) => ({
        iso: e.value,
        display: e.nextElementSibling.textContent,
        visible: getComputedStyle(e.nextElementSibling).display,
      }))
      assert.equal(dateBox.display, dateBox.iso.split('-').reverse().join('.'))
      assert.equal(dateBox.visible, width === 1280 ? 'none' : 'flex')
      await put('comment', 'Первый перевод\nЗачислить по чеку')
      await hit('moneyCalc')
      await hit('!button[data-key="7"]')
      await hit('cancelKind')
      const amount = () => p.$eval('dialog [name=v]', (e) => e.valueAsNumber)
      assert.equal(await amount(), 1080)
      await hit('moneyCalc')
      if (width === 1280) {
        await p.keyboard.type('1080/2')
        await p.keyboard.press('Enter')
      } else {
        for (const k of ['1', '0', '8', '0', '÷', '2', '=']) await hit('!button[data-key="' + k + '"]')
      }
      await shot('calculator')
      await hit('useAmount')
      assert.equal(await amount(), 540)
      assert.equal(
        await p.$eval('dialog [name=comment]', (e) => e.value),
        'Первый перевод\nЗачислить по чеку',
      )
      await hit('moneyCalc')
      for (const k of ['9', '9', '9', '9']) await hit('!button[data-key="' + k + '"]')
      await hit('useAmount')
      assert((await txt()).includes('Можно внести до'))
      assert.equal(await amount(), 540)
      await hit('cancelKind')
      await put('v', 400000)
      assert(await p.$eval('dialog [type=submit]', (b) => b.disabled))
      await put('v', 123.45)
      await put('comment', 'Первый перевод')
      await shot('add')
      assert(await p.$eval('dialog [type=submit]', (b) => b.getBoundingClientRect().bottom <= innerHeight))
      await hit(submit)
      const one = await doc()
      assert.equal(one.paid, 4123.45)
      assert.equal(one.payments.length, 2)
      await shot('partial')
      await hit('payEdit:1')
      await put('v', 100.05)
      await put('reason', 'Уточнили сумму по чеку')
      await hit(submit)
      assert.equal((await doc()).paid, 4100.05)
      await scene('cashReport')
      await shot('cash')
      assert((await txt()).includes('-100,05'))
      assert(!(await txt()).includes('123,45'))
      await scene('incomingdoc')
      await hit('payHistory')
      await hit('payment')
      await hit(submit)
      assert.equal((await doc()).paid, one.total)
      assert(!(await p.$('[data-a=payment]')))
      const stocks = (await saved()).items.map((x) => x.stock)
      await hit('payOptions:2')
      await hit('!dialog [data-a="payRemove:2"]')
      await put('reason', 'Ошиблись при вводе')
      await hit(submit)
      assert.equal((await doc()).paid, 4100.05)
      assert((await saved()).log[0].t.includes('Ошиблись'))
      await p.focus('[data-a="payEdit:0"]')
      await p.keyboard.press('Enter')
      await put('v', 3900)
      await put('reason', 'В чеке другая сумма')
      await p.focus('dialog [name=reason]')
      await p.keyboard.press('Enter')
      await p.waitForSelector('dialog:not([open])', { visible: false })
      assert.equal((await doc()).paid, 4000.05)
      assert.deepEqual(
        (await saved()).items.map((x) => x.stock),
        stocks,
      )
      await scene('incomingdoc', 1)
      assert(!(await p.$('[data-a=payHistory]')))
      await scene('incomingdoc', 0)
      assert(!(await p.$('[data-a=payment]')))
      await p.reload()
      await scene('incomingdoc')
      await hit('payHistory')
      assert.equal((await doc()).paid, 4000.05)
      await hit('payEdit:1')
      await put('v', 200)
      await put('reason', 'Тест нехватки места')
      await p.evaluate(() => {
        Storage.prototype.setItem = () => {
          throw Error('quota')
        }
      })
      await hit(submit)
      assert((await txt()).includes('Освободите место'))
      await hit('shut')
      assert.equal((await doc()).paid, 4000.05)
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
