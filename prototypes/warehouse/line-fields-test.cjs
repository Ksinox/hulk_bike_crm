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
        await p.screenshot({ path: path.join(out, 'audit', 'line-fields-' + n + '-' + width + '.png') })
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))

      const fs = require('node:fs')
      const folder = fs.mkdtempSync(path.join(out, 'line-test-'))
      const c = await p.createCDPSession()
      await c.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder })
      await scene('ownDocField')
      await p.type('dialog [name=name]', 'Партия')
      await hit('!dialog [type=submit]')
      const key = (await saved()).columns.at(-1).id
      await scene('inc')
      await p.select('main [name=party]', '0')
      await hit('additems')
      for (const [id, label] of [
        [0, 'A-189'],
        [1, 'B-209'],
      ]) {
        await hit('line:' + id)
        const field = 'dialog [name=' + key + ']'
        await p.type(field, label)
        if (id === 1) await shot('edit')
        if (width === 1280) await p.keyboard.press('Enter')
        else await hit('!dialog [type=submit]')
      }
      await hit('editor')
      await hit('line:0')
      assert.equal(await p.$eval('dialog [name=' + key + ']', (x) => x.value), 'A-189')
      await p.type('dialog [name=' + key + ']', '99')
      await p.keyboard.press('Escape')
      await hit('verify')
      await hit('post')
      const d = (await saved()).docs[0]
      assert.deepEqual(
        d.lines.map((l) => l[key]),
        ['A-189', 'B-209'],
      )
      await p.$eval('.lineFields', (x) => x.scrollIntoView({ block: 'center' }))
      await shot('posted')
      for (const ext of ['xlsx', 'csv']) {
        await hit('docTools')
        await hit('exportLines')
        await hit('saveLines:' + ext)
        const file = path.join(folder, 'Документ-' + String(d.id).padStart(6, '0') + '.' + ext)
        for (let i = 0; i < 100 && !fs.existsSync(file); i++) await new Promise((r) => setTimeout(r, 60))
        if (ext === 'csv') {
          assert.deepEqual(
            fs
              .readFileSync(file, 'utf8')
              .trim()
              .split('\n')
              .map((l) => l.trim().split(';').at(-1)),
            ['"Партия"', '"A-189"', '"B-209"'],
          )
        } else {
          const read = require(path.join(out, 'node_modules', 'read-excel-file', 'node'))
          const rows = await (read.default || read)(file)
          assert.deepEqual(
            rows.map((l) => l.at(-1)),
            ['Партия', 'A-189', 'B-209'],
          )
        }
      }
      await hit('docTools')
      await hit('print')
      await hit('pfManage')
      await hit('pfMore:0')
      await hit('pfCopy:0')
      await hit('pfLine:body:-1')
      await p.select('main select[name=key]', key)
      await hit('pfKeep')
      await hit('pfSave')
      const i = (await saved()).printForms.length - 1
      await hit('pfOpen:' + i)
      await hit('pfView:' + i)
      await p.waitForSelector('.pfSheet')
      const printed = await p.$eval('.pfSheet', (sheet) => sheet.innerText)
      assert.match(printed, /A-189/)
      assert.match(printed, /B-209/)
      await shot('paper')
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
