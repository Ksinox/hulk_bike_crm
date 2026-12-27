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
      await scene('invoiceTop')
      await hit('back')
      assert.ok(!(await page.$('dialog[open]')))
      await scene('invoiceQty')
      await page.type('.pfForm [name=caption]', '1')
      await hit('back')
      await hit('pfExitSave')
      await hit('back')
      await shot('discardEdit')
      await hit('shut')
      assert.ok(await page.$('.pfForm [name=name]'))
      await hit('back')
      await hit('pfAbandon')
      await scene('invoiceQty')
      assert.ok(!(await page.$eval('.pfForm [name=caption]', (e) => e.value)).endsWith('1'))
      await hit('back')
      await page.type('.pfForm [name=name]', ' NEW')
      await hit('back')
      await hit('pfExitSave')
      assert.match(await text(), /NEW/)
      console.log(width, 'change, cancel and save OK')
      for (const file of ['a4', 'roll', 'pos', 'pos2', 'posEs', 'posEs2', 'sample', 'sample2', 'invoice']) {
        console.log(width, file)
        if (file === 'sample2')
          await page.evaluate(() => {
            const db = JSON.parse(localStorage.getItem('hb-stock-model-v1'))
            for (const d of db.docs) if (d.k === 'sale') d.paid = 111
            localStorage.setItem('hb-stock-model-v1', JSON.stringify(db))
          })
        await page.reload()
        await scene('afterInvoice')
        const [chooser] = await Promise.all([page.waitForFileChooser(), hit('pfImport')])
        await chooser.accept([path.join(out, 'analysis', file + '.pf')])
        await page.waitForSelector('.pfForm input[name=name]', { timeout: 5000 }).catch(async () => {
          throw Error((await text()).slice(-400))
        })
        await settle()

        await hit('pfSave')
        const list = await page.evaluate(
          () => JSON.parse(localStorage.getItem('hb-stock-model-v1')).printForms,
        )
        const i = list.length - 1,
          form = list[i]
        assert.equal(
          form.name.replace(/ \(\d+\)$/, ''),
          JSON.parse(fs.readFileSync(path.join(out, 'analysis', file + '.pf'), 'utf8')).name,
        )
        await hit('pfOpen:' + i)
        await hit('pfView:' + i)
        await page.waitForSelector('#pfPreview .pfSheet', { timeout: 2600 }).catch(async (e) => {
          throw Error((await text()).slice(-300))
        })
        await settle()
        await shot('verify-' + file)
        const metrics = await page.$$eval('#pfPreview .pfSheet', (els) =>
          els.map((e) => [
            e.scrollWidth - e.clientWidth,
            e.scrollHeight - e.clientHeight,
            e.querySelectorAll('svg').length,
            e.innerText.slice(-78),
          ]),
        )
        console.log(metrics)
        assert.ok(metrics.every(([w, h]) => w <= 2 && h <= 2))
        if (file === 'roll' || file === 'a4') assert.ok(metrics.some((x) => x[2] > 0))
        if (file === 'sample2')
          assert.deepEqual(
            form.foot.slice(-2).map((x) => x.key),
            ['paid', 'debt'],
          )
        if (file === 'sample2')
          assert.match((await page.$eval('#pfPreview', (e) => e.innerText)).replace(/\s/g, ''), /111₽.*2309₽/)
        if (width === 1280) {
          await page.evaluate(() => {
            window.print = () => {}
          })
          await hit('pfPrintReady')
          await page.waitForSelector('.printonly .pfSheet', { timeout: 4000 })
          const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true })
          assert.ok(pdf.length > 1500)
          fs.writeFileSync(path.join(out, 'audit', file + '-check.pdf'), pdf)
        }
      }
      assert.deepEqual(errs, [])
      await context.close()
    }
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
