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
      page.setDefaultTimeout(90000)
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

      await scene('invoiceQR')
      const field = (k) => 'main [name="' + k + '"]'
      const set = async (k, v) =>
        page.$eval(
          field(k),
          (el, v) => {
            el.value = v
            el.dispatchEvent(new Event('input', { bubbles: true }))
          },
          String(v),
        )
      const read = (k) => page.$eval(field(k), (el) => el.value)
      assert.equal(await read('caption'), 'QR-код')
      await set('widthMm', 18)
      await hit('pfKeep')
      await hit('pfSave')
      assert.equal((await data()).printForms[0].body[2].widthMm, 18)
      await hit('pfOpen:0')
      await hit('pfView:0')
      assert.ok(await page.$('.pfQr'), (await text()).slice(-180))
      const pixels = await page.$eval('.pfQr', async (el) => {
        const svg = el.cloneNode(true)
        svg.removeAttribute('style')
        svg.setAttribute('width', 420)
        svg.setAttribute('height', 420)
        const img = new Image()
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.outerHTML)
        await img.decode()
        const c = document.createElement('canvas')
        c.width = c.height = 420
        const ctx = c.getContext('2d')
        ctx.drawImage(img, 0, 0)
        return Array.from(ctx.getImageData(0, 0, 420, 420).data.filter((_, i) => !(i % 4)))
      })
      const z = require(path.join(out, 'decoder/node_modules/@zxing/library'))
      const code = new z.QRCodeReader()
        .decode(
          new z.BinaryBitmap(
            new z.HybridBinarizer(new z.RGBLuminanceSource(Uint8ClampedArray.from(pixels), 420, 420)),
          ),
        )
        .getText()
      assert.ok((await data()).items.some((x) => x.code === code && code.length))
      await shot('qrPreview')
      await scene('invoiceBars')
      assert.equal(await page.$$eval('[name=format] option', (a) => a.length), 9)
      await page.select(field('format'), 'CODE93')
      assert.match(await read('caption'), /CODE-93/)
      await set('widthMm', 32)
      await set('heightMm', 14)
      await hit('pfKeep')
      await hit('pfSave')
      await hit('pfOpen:0')
      await hit('pfView:0')
      assert.ok(await page.$('#pfPreview svg[style*="32mm"]'), (await text()).slice(-140))
      await scene('invoicePhoto')
      await page.focus(field('square'))
      await page.keyboard.press('Space')
      assert.equal(await page.$(field('height')), null)
      await scene('optionColor')
      await page.click('[data-swatch="#CA3752"]')
      await page.click('#fieldOptions .colorPick')
      await page.$eval('.customSwatch input', (el) => {
        el.value = '#b2abe1'
        el.dispatchEvent(new Event('change', { bubbles: true }))
      })
      await submit()
      assert.equal((await data()).columns.at(-1).optionColors['Синий'], '#CA3752')
      const custom = (await data()).columns.at(-1)
      assert.equal(custom.optionColors['Чёрный'], '#b2abe1')
      assert.equal(custom.options.length, 3)
      await hit('column:' + custom.id)
      await page.click('#fieldOptions .colorPick')
      await page.keyboard.press('Escape')
      assert.ok(await page.$('[data-form="columnSave"]'))
      await hit('shut')
      assert.ok(await page.$('#fieldOrder'))
      await hit('shut')
      assert.ok(await page.$('[data-a="columns:goods"]'))
      await scene('kitTree')
      assert.match(await page.$eval('#kitTree', (el) => el.innerText), /Свеча зажигания/)
      await shot('treeOpen')
      await hit('kitTree')
      assert.ok(await page.$('#kitTree[hidden]'))
      await scene('priceset')
      await page.type('dialog [name=name]', 'Тест')
      await submit()
      await hit('rateEdit:1')
      await page.$eval('dialog [name=name]', (el) => (el.value = 'Опт'))
      await submit()
      assert.equal((await data()).rates[0].name, 'Опт')
      await hit('rateGroup')
      await hit('rateFolder:0')
      await shot('ratesFiltered')
      assert.ok(await page.$$eval('#paper .line', (els) => els.length > 0 && els.length < 7))
      assert.deepEqual(errs, [])
      console.log(width, code, 'QR, CODE93, фото, палитра, состав комплекта, прайс OK')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
