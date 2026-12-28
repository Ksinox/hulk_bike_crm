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
        await p.screenshot({ path: path.join(out, 'audit', 'returns-' + n + '-' + width + '.png') })
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))

      const put = async (name, value) =>
        p.$eval(
          'dialog [name=' + name + ']',
          (field, value) => {
            field.value = value
            field.dispatchEvent(new Event('input', { bubbles: true }))
          },
          value,
        )
      const submit = '!dialog [type=submit]'
      const first = async () => (await saved()).docs[0]
      await scene('incomingdoc')
      await hit('return')
      await shot('pick')
      await p.type('#search', 'NGK')
      assert(!(await p.$('[data-a="line:3"]')))
      await hit('line:0')
      await put('q', 11)
      assert(await p.$eval('dialog [type=submit]', (b) => b.disabled))
      await shot('excess')
      await put('q', 3)
      await hit(submit)
      await shot('selected')
      await hit('back')
      await shot('doc')
      await hit('verify')
      await hit('post')
      let d = await first()
      assert.equal(d.origin, 127)
      assert.equal(d.total, 660)
      assert.equal(d.lines.length, 1)
      assert.equal(d.lines[0].q, 3)
      await hit('doc:127')
      await hit('return')
      await hit('line:0')
      assert.equal(await p.$eval('dialog [name=q]', (x) => x.max), '7')
      await hit('shut')
      await hit('returnAll')
      await hit('back')
      await hit('verify')
      await hit('post')
      assert.equal((await first()).total, 4420)
      await hit('doc:127')
      await hit('return')
      assert((await txt()).includes('уже возвращены'))
      await scene('home')
      await hit('docs')
      await hit('operations')
      await hit('new:back')
      await shot('sources')
      await hit('returnFrom:123')
      await hit('line:0')
      await hit('upCount:q')
      await hit(submit)
      await hit('back')
      await hit('verify')
      await hit('post')
      d = await first()
      assert.equal(d.origin, 123)
      assert.equal(d.lines[0].q, 2)
      await hit('undo')
      await put('why', 'Отмена возврата')
      await hit(submit)
      await scene('home')
      await hit('docs')
      await hit('operations')
      await hit('new:back')
      await hit('returnFrom:123')
      await hit('line:0')
      assert.equal(await p.$eval('dialog [name=q]', (x) => x.max), '3')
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
