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
      page.setDefaultTimeout(75000)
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

      const client = await page.createCDPSession(),
        folder = fs.mkdtempSync(path.join(out, 'pf-transfer-'))
      await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder })

      await scene('invoiceQR')
      const set = async (name, value) =>
        page.$eval(
          '.pfForm [name="' + name + '"]',
          (el, v) => {
            el.value = v
            el.dispatchEvent(new Event('input', { bubbles: true }))
          },
          value,
        )
      await set('widthMm', 20)
      await set('caption', 'QR')
      await hit('pfKeep')
      await set('name', 'HB Codes 158')
      await hit('pfLine:body:1')
      await set('key', 'barcode')
      await set('format', 'CODE93')
      await set('caption', 'CODE-93')
      await hit('pfKeep')
      await hit('pfSave')
      await hit('pfMore:0')
      await hit('pfExternal:0')
      await hit('pfWrite')
      const filename = path.join(folder, 'HB Codes 158.pf')
      for (let j = 0; j < 90 && !fs.existsSync(filename); j++) await new Promise((r) => setTimeout(r, 90))
      const src = JSON.parse(fs.readFileSync(filename))
      assert.equal(src.bodyValues[1].valueId, 'viBarcodeImageCode93')
      assert.equal(src.bodyValues[2].valueId, 'viQrCode')
      assert.equal(src.bodyValues[2].widthMm, 20)
      if (width === 390) fs.copyFileSync(filename, path.join(out, 'audit', 'HB-Codes-158.pf'))
      await hit('shut')
      const [chooser] = await Promise.all([page.waitForFileChooser(), hit('pfImport')])
      await chooser.accept([filename])
      await page.waitForSelector('.pfForm [name=name]')
      await hit('pfSave')
      const forms = (await data()).printForms,
        i = forms.length - 1
      assert.ok(i > 0)
      assert.equal(forms[i].body[1].format, 'CODE93')
      assert.equal(forms[i].body[2].key, 'qr')
      await hit('pfOpen:' + i)
      await hit('pfView:' + i)
      await page.waitForSelector('#pfPreview .pfQr')
      assert.ok(await page.$('#pfPreview svg:not(.pfQr)'))
      await shot('codes158')
      assert.deepEqual(errs, [])
      console.log(width, 'QR и CODE93, экспорт, импорт и отрисовка OK')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
