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
      page.on('pageerror', (err) => console.error(err.message) || errs.push(err.message))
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
      const set = (s, v) =>
        page.$eval(
          s,
          (e, v) => {
            e.value = v
            e.dispatchEvent(new Event('input', { bubbles: true }))
          },
          v,
        )
      await scene('inc')
      await hit('additems')
      await hit('line:0')
      await submit()
      await hit('editor')
      await hit('editMenu')
      await hit('draft')
      const seed = await data()
      seed.drafts[0].customNo = 'TEST-164'
      const key = seed.drafts[0].temp
      const start = async (model, r = 2) => {
        await page.evaluate((x) => localStorage.setItem('hb-stock-model-v1', JSON.stringify(x)), model)
        await page.reload()
        await scene('home', r)
        await hit('docs')
        await hit('terminalMenu')
        await hit('selectDocs')
      }
      await start(seed)
      for (const k of ['markDoc:127', 'markDoc:122', 'markDraft:' + key]) await hit(k)
      await shot('batch-inc')
      await hit('printSelected')
      await shot('batch-print')
      await hit('pfOpen:0')
      await hit('pfView:0')
      assert.equal(await page.$$eval('#pfPreview .pfSheet', (pages) => pages.length), 3)
      assert.match(await text(), /TEST-164/)
      assert.match(await text(), /не проведён/)
      await shot('batch-preview')
      await page.evaluate(() => (window.print = () => (window.printBatch = true)))
      await hit('pfPrintReady')
      assert(await page.evaluate(() => window.printBatch))
      await page.pdf({
        path: path.join(out, 'audit', 'batch-printed-' + width + '.pdf'),
        preferCSSPageSize: true,
        printBackground: true,
      })
      await hit('back')
      await page.evaluate(
        () =>
          (window.WarehousePreview = {
            savePdf() {},
            batchFiles: (f, w, s) => {
              window.result = { files: JSON.parse(f), w, s }
            },
          }),
      )
      await hit('printSelected')
      await hit('pfOpen:0')
      await hit('pfSaveDoc:0')
      const pdf = await page.evaluate(() => window.result)
      assert.equal(pdf.files.length, 3)
      assert(pdf.w > 300)
      assert.equal(pdf.s, false)
      assert.equal(new Set(pdf.files.map((f) => f.name)).size, 3)
      const docs = ['TEST-164', '000127', '000122']
      for (const f of pdf.files) {
        assert(f.name.endsWith('.pdf'))
        assert.equal(docs.filter((x) => f.name.includes(x) && f.data.includes(x)).length, 1)
      }
      await hit('exportSelected')
      await shot('batch-xlsx')
      await hit('batchSend')
      await page.waitForFunction(() => window.result.w === 0)
      const books = await page.evaluate(() => window.result)
      assert.equal(books.files.length, 3)
      assert.equal(books.s, true)
      const excel = require(path.join(out, 'node_modules/read-excel-file/node'))
      for (const f of books.files) {
        assert(f.name.endsWith('.xlsx'))
        const rows = await (excel.default || excel)(Buffer.from(f.data, 'base64'))
        assert.deepEqual(rows[0], ['Наименование товара', 'Штрих-код товара', 'Количество'])
        assert.equal(rows.length, f.name.includes('TEST-164') ? 2 : 3)
        if (f.name.includes('000127')) assert.equal(rows[1][2], 10)
      }
      await page.evaluate(() => delete window.WarehousePreview)
      const folder = fs.mkdtempSync(path.join(process.env.TEMP, 'batch-xls-'))
      const cdp = await page.createCDPSession()
      await cdp.send('Browser.setDownloadBehavior', {
        browserContextId: context.id,
        behavior: 'allow',
        downloadPath: folder,
      })
      await hit('exportSelected')
      await hit('batchSave')
      for (let i = 0; i < 120 && !fs.readdirSync(folder).some((f) => f.endsWith('.zip')); i++)
        await new Promise((r) => setTimeout(r, 100))
      const file = fs.readdirSync(folder).find((f) => f.endsWith('.zip'))
      const zip = await require(path.join(out, 'node_modules/jszip')).loadAsync(
        fs.readFileSync(path.join(folder, file)),
      )
      assert.equal(Object.keys(zip.files).length, 3)
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await hit('markDoc:125')
      await hit('printSelected')
      assert(await page.$('[data-a=batchList]'))
      await hit('batchList')
      assert.match(await page.$eval('.printonly', (x) => x.textContent), /000125/)
      assert.deepEqual((await data()).docs, seed.docs)
      assert.deepEqual(errs, [])
      console.log(width, 'OK')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
