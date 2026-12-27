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

      const client = await page.createCDPSession(),
        folder = fs.mkdtempSync(path.join(out, 'pf-transfer-'))
      await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder })
      await scene('afterInvoice')
      await hit('pfMore:0')
      await hit('pfEdit:0')
      await page.$eval('.pfForm [name=name]', (e) => {
        e.value = 'HB Demo'
        e.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await hit('pfSave')
      for (let i = 1; i <= 5; i++) {
        await hit('pfTab:1')
        await hit('pfGet:' + i)
      }
      for (let i = 0; i < 6; i++) {
        await hit('pfMore:' + i)
        if (i === 0) await shot('pf-transfer')
        await hit('pfExternal:' + i)
        if (i === 0) await shot('pf-export')
        const f = (await data()).printForms[i],
          filename = path.join(folder, f.name + '.pf')
        await hit('pfWrite')
        for (let j = 0; j < 90 && !fs.existsSync(filename); j++) await new Promise((r) => setTimeout(r, 90))
        assert.ok(fs.existsSync(filename), filename)
        const src = JSON.parse(fs.readFileSync(filename))
        assert.equal(src.docType, 2)
        assert.equal(src.bodyValues.length, f.body.length)
        assert.equal(src.version, 14)
        if (width === 390) fs.copyFileSync(filename, path.join(out, 'audit', 'HB-' + i + '.pf'))
        await hit('shut')
        const [chooser] = await Promise.all([page.waitForFileChooser(), hit('pfImport')])
        await chooser.accept([filename])
        await page.waitForSelector('.pfForm input[name=name]', { timeout: 4200 }).catch(async () => {
          throw Error((await text()).slice(-180))
        })
        await hit('pfSave')
        const list = (await data()).printForms
        const brought = list.at(-1)
        assert.equal(brought.name, f.name + ' (2)')
        assert.deepEqual(
          brought.body.map((x) => x.key),
          f.body.map((x) => x.key),
        )
        assert.equal(brought.paper, f.paper)
        assert.equal(brought.saleOnly, true)
        await hit('pfOpen:' + (list.length - 1))
        await hit('pfView:' + (list.length - 1))
        await page.waitForSelector('#pfPreview .pfSheet', { timeout: 4500 })
        await shot('pf-round-' + i)
        await hit('back')
      }
      assert.deepEqual(errs, [])
      console.log(width, 'PF export, import, preview x 6 OK')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
