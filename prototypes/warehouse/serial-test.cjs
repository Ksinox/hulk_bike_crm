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
        await p.screenshot({ path: path.join(out, 'audit', 'serial-' + n + '-' + width + '.png') })
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))

      const serial = 'main [name=serial]'
      const setNo = async (value) => {
        await p.focus(serial)
        await p.keyboard.down('Control')
        await p.keyboard.press('a')
        await p.keyboard.up('Control')
        await p.keyboard.type(value)
      }
      await scene('inc')
      assert.equal(await p.$eval(serial, (x) => x.value), '000129')
      await setNo('TEST-164')
      await p.select('main [name=party]', '0')
      await shot('number')
      await hit('additems')
      await hit('line:0')
      await hit('!dialog [type=submit]')
      await hit('editor')
      await hit('editMenu')
      await hit('draft')
      const temp = (await saved()).drafts[0]
      assert.equal(temp.customNo, 'TEST-164')
      await hit('resume:' + temp.temp)
      assert.equal(await p.$eval(serial, (x) => x.value), 'TEST-164')
      await hit('verify')
      assert.match(await txt(), /TEST-164/)
      await hit('post')
      const after = await saved()
      assert.equal(after.docs[0].customNo, 'TEST-164')
      assert.equal(after.docs[0].id, 129)
      await shot('posted')
      await hit('docTools')
      await hit('print')
      await hit('pfOpen:0')
      await hit('pfView:0')
      await p.waitForSelector('.pfSheet')
      assert.match(await p.$eval('.pfSheet', (el) => el.innerText), /TEST-164/)
      await scene('inc')
      assert.equal(await p.$eval(serial, (x) => x.value), '000129')
      await setNo('test-164')
      assert.match(await p.$eval('#serialError', (x) => x.innerText), /занят/)
      await shot('duplicate')
      await hit('editMenu')
      await hit('draft')
      assert.equal((await saved()).drafts.length, 0)
      await scene('inc')
      await setNo('<svg/>')
      assert.equal(await p.$eval(serial, (x) => x.getAttribute('aria-invalid')), 'true')
      await setNo('А-123/01')
      assert.equal(await p.$eval(serial, (x) => x.getAttribute('aria-invalid')), 'false')
      await setNo('000129')
      await p.select('main [name=party]', '0')
      await hit('additems')
      await hit('line:1')
      await hit('!dialog [type=submit]')
      await hit('editor')
      await hit('verify')
      await hit('post')
      const second = (await saved()).docs[0]
      assert.equal(second.id, 130)
      assert.equal(second.serialNo, 129)
      assert.match(await txt(), /№000129/)
      await scene('docs')
      await hit('findList')
      await p.type('#search', 'test-164')
      assert(await p.$('[data-a="doc:129"]'))
      assert(!(await p.$('[data-a="doc:130"]')))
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
