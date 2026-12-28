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
        await p.screenshot({ path: path.join(out, 'audit', 'draft-' + n + '-' + width + '.png') })
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))

      const fs = require('node:fs')
      const folder = fs.mkdtempSync(path.join(out, 'draft-sheet-'))
      const c = await p.createCDPSession()
      await c.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder })
      const submit = '!dialog [type=submit]'
      await scene('count')
      await hit('editMenu')
      await hit('countall')
      await hit('editMenu')
      await shot('menu')
      await hit('listPrefs')
      await shot('prefs')
      await hit('!dialog [name=sku]')
      await hit('!dialog [name=code]')
      await hit(submit)
      assert(!(await p.$eval('main', (e) => e.innerText)).includes('CR7HSA'))
      await hit('editMenu')
      await hit('sortList')
      await shot('sort')
      await hit('sortField:added:-1')
      await hit('acceptSort')
      const last = await p.$eval('.face .line', (b) => b.dataset.a)
      assert.equal(last, 'line:7')
      const before = await saved()
      await hit('line:0')
      await hit('downCount:q')
      await hit(submit)
      await hit('editMenu')
      await hit('draftPrint')
      await hit('pfOpen:-1')
      await hit('pfView:-1')
      const table = await p.$$eval('#pfPreview tr', (rows) =>
        rows.map((row) => [...row.cells].map((x) => x.innerText.trim())),
      )
      assert.deepEqual(table.find((r) => r.includes('CR7HSA')).slice(-3), ['12', '11', '-1'])
      assert((await p.$eval('#pfPreview', (e) => e.innerText)).includes('Черновик'))
      await shot('print')
      await hit('back')
      await hit('editMenu')
      await hit('draftExport')
      await hit('draftFile:xlsx')
      for (let i = 0; i < 100 && !fs.readdirSync(folder).some((x) => x.endsWith('.xlsx')); i++)
        await new Promise((r) => setTimeout(r, 60))
      const file = fs.readdirSync(folder).find((x) => x.startsWith('Черновик-') && x.endsWith('.xlsx'))
      assert(file)
      const read = require(path.join(out, 'node_modules', 'read-excel-file', 'node'))
      const lines = await (read.default || read)(path.join(folder, file))
      assert.equal(lines.length, 8)
      const spark = lines.find((l) => l[3] === 'CR7HSA')
      assert.equal(spark[5], 11)
      assert.equal(spark[6], 12)
      assert.equal(spark[7], -1)
      assert(spark[0].includes('Черновик'))
      assert.deepEqual((await saved()).docs, before.docs)
      assert.deepEqual((await saved()).items, before.items)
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
