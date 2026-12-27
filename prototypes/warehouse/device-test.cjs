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
      const put = async (name, value) => {
        const s = 'dialog[open] [name="' + name + '"]'
        await page.focus(s)
        await page.keyboard.press('Home')
        await page.keyboard.down('Shift')
        await page.keyboard.press('End')
        await page.keyboard.up('Shift')
        await page.keyboard.type(value)
      }
      const submit = async () => {
        await page.keyboard.press('Enter')
        await settle()
      }
      const wait = async (s) => page.waitForSelector(s, { timeout: 5500 })
      const db = () => page.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))
      await scene('periodSettings')
      await hit('pinEdit')
      await put('fresh', '1357')
      await put('repeat', '1356')
      await put('minutes', '0')
      await submit()
      await wait('dialog .error:not(:empty)')
      assert.match(await text(), /не совпадают/)
      await put('repeat', '1357')
      await submit()
      await wait('[data-a=pinTime]')
      await shot('lockedSetup')
      assert.ok(!JSON.stringify(await db()).includes('1357'))
      await page.reload()
      await wait('#stockLock[open]')
      await page.keyboard.press('Escape')
      await put('pin', '1234')
      await submit()
      await wait('#stockLock .error:not(:empty)')
      await put('pin', '1357')
      await submit()
      await wait('#stockLock:not([open])')
      await scene('periodSettings')
      await page.evaluate(() => {
        window.stockVisibility(true)
        window.stockVisibility(false)
      })
      await wait('#stockLock[open]')
      await page.type('#stockLock input', '1357')
      await submit()
      await wait('#stockLock:not([open])')
      await hit('pinTime')
      await put('current', '1357')
      await put('minutes', '5')
      await submit()
      await wait('[data-a=pinRemove]')
      await page.evaluate(() => {
        window.stockVisibility(true)
        window.stockVisibility(false)
      })
      assert.ok(!(await page.$('#stockLock[open]')))
      await hit('pinRemove')
      await put('current', '1357')
      await submit()
      await wait('[data-a=pinEdit]')
      assert.equal(await page.evaluate(() => localStorage.getItem('hb-stock-local-pin-v1')), null)
      console.log(width, 'PIN and timeout OK')
      await scene('buyerForm')
      const file = path.join(out, 'audit', 'sample.vcf')
      fs.writeFileSync(
        file,
        'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Проверка\r\nTEL;TYPE=cell:+70000000000\r\nEND:VCARD\r\n',
      )
      const [chooser] = await Promise.all([page.waitForFileChooser(), hit('takeContact')])
      await chooser.accept([file])
      await page.waitForFunction(
        () => document.querySelector('#partyEdit [name=tel]').value === '+70000000000',
        { timeout: 3000 },
      )
      assert.equal(await page.$eval('#partyEdit [name=name]', (e) => e.value), 'Проверка')
      await shot('contactReady')
      assert.equal(await page.$eval('#partyEdit', (el) => el.scrollWidth - el.clientWidth), 0)
      await page.click('#partyEdit input[name=hidden]')
      await page.click('button[form=partyEdit]')
      await settle()
      const buyer = (await db()).parties.at(-1)
      assert.equal(buyer.hidden, true)
      assert.equal(buyer.tel, '+70000000000')
      assert.equal(buyer.kind, 'Покупатель')
      await scene('supplierForm')
      await put('name', 'Тест')
      const [supplierFile] = await Promise.all([page.waitForFileChooser(), hit('takeContact')])
      await supplierFile.accept([file])
      await page.waitForFunction(
        () => document.querySelector('#partyEdit [name=tel]').value === '+70000000000',
        { timeout: 4500 },
      )
      assert.equal(await page.$eval('#partyEdit [name=name]', (e) => e.value), 'Тест')
      await page.click('button[form=partyEdit]')
      await settle()
      const supplier = (await db()).parties.at(-1)
      assert.equal(supplier.kind, 'Поставщик')
      assert.equal(supplier.hidden, false)
      assert.equal(supplier.tel, '+70000000000')
      console.log(width, 'contact OK')
      await scene('prices', 1)
      assert.ok(!(await page.$('main [data-a=priceRule]')))
      await scene('prices')
      await hit('priceRule')
      await page.select('dialog select[name=rule]', 'factor')
      await put('factor', '1.5')
      await submit()
      await wait('[data-a=priceRule]')
      const original = await db()
      assert.equal(original.settings.saleFactor, 1.5)
      const line = async (expected) => {
        await scene('sale')
        await hit('additems')
        await hit('line:0')
        assert.equal(await page.$eval('dialog [name=price]', (e) => Number(e.value)), expected)
      }
      await line(330)
      await scene('prices')
      await hit('priceRule')
      await page.select('dialog select[name=rule]', 'recent')
      await page.click('dialog .primary')
      await settle()
      assert.deepEqual((await db()).docs, original.docs)
      await line(370)
      await page.evaluate(() => {
        const db = JSON.parse(localStorage.getItem('hb-stock-model-v1'))
        const d = db.docs.find((d) => d.k === 'sale')
        for (const [price, cancel, tariff] of [
          [428, false, 0],
          [555, true, 0],
          [600, false, 1],
        ])
          db.docs.push({
            ...d,
            id: db.next++,
            wh: db.wh,
            cancel,
            tariff,
            lines: [{ p: 0, q: 1, price, buy: 220 }],
            total: price,
            paid: price,
          })
        localStorage.setItem('hb-stock-model-v1', JSON.stringify(db))
      })
      await page.reload()
      await line(428)
      assert.deepEqual(errs, [])
      console.log(width, 'retail, markup, history, cancellation and separate prices OK')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
