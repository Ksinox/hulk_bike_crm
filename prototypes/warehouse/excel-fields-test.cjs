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
        await p.screenshot({ path: path.join(out, 'audit', 'xfields-' + n + '-' + width + '.png') })
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))

      const fs = require('node:fs')
      const folder = fs.mkdtempSync(path.join(out, 'field-batch-'))
      const c = await p.createCDPSession()
      await c.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder })
      const submit = '!dialog [type=submit]'
      await scene('ownDocField')
      await p.type('dialog [name=name]', 'Номер партии')
      await p.select('dialog [name=excel]', '3')
      await p.$eval('dialog [name=excel]', (x) => x.scrollIntoView({ block: 'center' }))
      await shot('doc')
      await hit(submit)
      const key = (await saved()).columns.at(-1).id
      assert.equal((await saved()).settings.excelMap[3], key)
      await scene('ownProductField')
      assert(await p.$eval('dialog [name=excel] option[value="3"]', (o) => o.disabled))
      await p.type('dialog [name=name]', 'Марка')
      await p.select('dialog [name=excel]', '26')
      await shot('goods')
      await hit(submit)
      const brand = (await saved()).columns.at(-1).id
      assert.equal((await saved()).settings.excelMap[26], brand)
      await scene('inc')
      await p.select('main [name=party]', '0')
      await hit('editMenu')
      await hit('xlOpen:inc')
      const csv = path.join(folder, 'batch.csv')
      fs.writeFileSync(
        csv,
        [
          'Наименование товара;Штрихкод;Количество;Документ · Номер партии' + ';'.repeat(23) + 'Марка',
          'Втулка;2140000000014;2;B-009' + ';'.repeat(23) + 'MotoBrand',
        ].join('\r\n'),
      )
      await (await p.$('#xlsx')).uploadFile(csv)
      await p.waitForSelector('.xlGrid')
      await hit('import')
      await p.waitForSelector('main [data-a=verify]:not([hidden])')
      await hit('verify')
      await hit('post')
      const stock = await saved(),
        d = stock.docs[0]
      assert.equal(stock.items.at(-1)[brand], 'MotoBrand')
      assert.equal(d.lines[0][key], 'B-009')
      await hit('docTools')
      await hit('exportLines')
      await hit('saveLines:xlsx')
      const file = path.join(folder, 'Документ-' + String(d.id).padStart(6, '0') + '.xlsx')
      for (let i = 0; i < 100 && !fs.existsSync(file); i++) await new Promise((r) => setTimeout(r, 60))
      const read = require(path.join(out, 'node_modules', 'read-excel-file', 'node'))
      const lines = await (read.default || read)(file)
      assert.equal(lines[1][3], 'B-009')
      assert.equal(lines[1][26], 'MotoBrand')
      assert(lines[1].includes('Втулка'))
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
