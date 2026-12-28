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
            if (width < 500) await el.tap()
            else await el.click()
            await settle()
            return
          }
        }
        throw Error('missing ' + k + ' ' + (await text()).slice(-180))
      }
      const text = () => page.evaluate(() => document.body.innerText)
      const shot = (n) => page.screenshot({ path: path.join(out, 'audit', n + '-' + width + '.png') })
      const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))
      const submit = async () => {
        await page.click('dialog[open] [type=submit]')
        await settle()
      }

      const put = async (name, value) =>
        page.$eval(
          'dialog [name="' + name + '"]',
          (i, s) => {
            i.value = String(s)
            i.dispatchEvent(new Event('input', { bubbles: true }))
          },
          value,
        )
      const choose = async (index) => {
        await page.select('dialog [name=binding]', String(index))
        await settle()
      }
      const snap = async (name) => {
        assert.deepEqual(
          await page.evaluate(() =>
            [...document.querySelectorAll('dialog[open],#partyEdit,#storeEdit,.bindRate,.rateBadge,main')]
              .filter((x) => x.scrollWidth > x.clientWidth + 1)
              .map((x) => x.className),
          ),
          [],
        )
        await shot('rate-' + name)
      }
      await scene('supplierForm')
      assert.equal(await page.$('[name=binding]'), null)
      await scene('buyerForm')
      if (width === 390) {
        await page.setViewport({ width: 400, height: 764, hasTouch: true })
        await settle()
        await snap('buyer-android')
        const bottom = await page.$eval(
          '#partyEdit .partyHide input',
          (e) => e.getBoundingClientRect().bottom,
        )
        assert.ok(bottom <= 756, 'Переключатель скрытия за границей экрана · ' + bottom)
        await page.setViewport({ width, height: 860, hasTouch: true })
      }
      await put('name', 'Сервис Тест')
      await put('discount', 10)
      await choose('new')
      await put('name', 'Опт')
      await hit('shut')
      assert.equal(await page.$eval('#partyEdit [name=name]', (e) => e.value), 'Сервис Тест')
      await choose('new')
      await put('name', 'Цена для сервиса')
      await put('cut', 10)
      await snap('create-child')
      await submit()
      assert.equal(await page.$eval('dialog [name=binding]', (e) => e.value), 'pending')
      await snap('new-buyer')
      await page.keyboard.press('Escape')
      await settle()
      assert(await page.$('.discardBinding'))
      await snap('discard')
      await hit('shut')
      await page.evaluate(() => {
        window.origSet = Storage.prototype.setItem
        Storage.prototype.setItem = function () {
          throw Error('quota')
        }
      })
      const before = await data()
      await submit()
      assert.match(await text(), /Не удалось сохранить карточку/)
      assert.deepEqual(await data(), before)
      await page.evaluate(() => (Storage.prototype.setItem = window.origSet))
      await submit()
      const current = await data()
      const party = current.parties.length - 1
      assert.equal(current.parties[party].tariff, 1)
      assert.equal(current.parties[party].discount, 10)
      assert.equal(current.rates[0].values[0], 333)
      await snap('buyer-row')
      await hit('partyActions:' + party)
      await hit('who:' + party)
      assert.match(await text(), /Цена для сервиса/)
      await hit('editwho')
      await choose(-1)
      await hit('shut')
      await hit('discardBound')
      assert.equal((await data()).parties[party].tariff, 1)
      await scene('storeForm')
      await hit('shut')
      await hit('storeForm:0')
      await choose('new')
      await put('name', 'Складской')
      await put('cut', 20)
      await submit()
      await snap('warehouse')
      await page.focus('dialog [type=submit]')
      await page.keyboard.press('Enter')
      await settle()
      assert.equal((await data()).storeTariffs[0], 2)
      await snap('warehouse-row')
      // Цена покупателя выше цены склада, после скидки покупателя оплатить нужно 299,70 ₽.
      await scene('home')
      await hit('new:sale')
      const price = async () => await page.$eval('main [name=tariff]', (x) => x.value)
      assert.equal(await price(), '2')
      await hit('additems')
      await hit('line:0')
      assert.equal(await page.$eval('dialog [name=price]', (x) => +x.value), 296)
      await submit()
      await hit('editor')
      await page.select('main [name=party]', String(party))
      assert.equal(await price(), '1')
      await hit('payall')
      await hit('verify')
      await snap('verify-price')
      await hit('post')
      let saved = await data()
      const sale = saved.docs[0]
      assert.equal(sale.total, 299.7)
      assert.equal(sale.paid, 299.7)
      assert.equal(sale.tariffTitle, 'Цена для сервиса')
      await scene('orders')
      await hit('neworder')
      await hit('new:quote')
      await page.select('main [name=party]', String(party))
      await hit('additems')
      await hit('line:0')
      await submit()
      await hit('editor')
      await hit('verify')
      await hit('post')
      const quote = (await data()).docs[0]
      assert.equal(quote.k, 'quote')
      assert.equal(quote.total, 299.7)
      await scene('prices')
      await hit('pricetab:1')
      await hit('deleteRate')
      await hit('dropRate:1')
      saved = await data()
      assert.equal(saved.storeTariffs[0], 1)
      assert.equal(saved.rates[0].name, 'Складской')
      assert.equal(saved.parties[party].tariff, undefined)
      assert.deepEqual(saved.docs[1], sale)
      await scene('orders')
      await hit('doc:' + quote.id)
      await hit('convert')
      assert.equal(await price(), '-2')
      await snap('conversion')
      await hit('verify')
      assert.match(await text(), /Цена для сервиса/)
      await hit('post')
      const issued = (await data()).docs[0]
      assert.equal(issued.total, 299.7)
      assert.equal(issued.tariffTitle, 'Цена для сервиса')
      assert.equal(issued.source, quote.id)
      await hit('docTools')
      await hit('cloneDoc')
      assert.equal(await price(), '-2')
      await page.select('main [name=tariff]', '-1')
      assert.equal(await price(), '1')
      await hit('verify')
      await hit('post')
      const copy = (await data()).docs[0]
      assert.equal(copy.lines[0].price, 296)
      assert.equal(copy.total, 266.4)
      assert.equal(copy.paid, 0)
      assert.equal(copy.tariffTitle, 'Складской')
      await scene('buyerForm', 0)
      assert.equal(await page.$('[name=binding]'), null)
      assert.deepEqual(errs, [])
      console.log(width, 'прайс из карточки, отмена, ошибка записи, заказ, отгрузка и копия OK')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
