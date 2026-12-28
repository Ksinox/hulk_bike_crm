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
      await hit('editMenu')
      await hit('retSources')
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
      await hit('editMenu')
      await hit('retSources')
      await hit('returnFrom:123')
      await hit('line:0')
      assert.equal(await p.$eval('dialog [name=q]', (x) => x.max), '3')

      await scene('home')
      await hit('docs')
      await hit('operations')
      await hit('new:back')
      await hit('additems')
      await shot('pool')
      await hit('retFilters')
      await shot('filters')
      await hit('retField:6')
      await p.type('#search', '000123')
      assert(!(await p.$('[data-a="retItem:125:3"]')))
      await p.$eval('#search', (x) => {
        x.value = ''
        x.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await hit('retMulti')
      await hit('retItem:125:3')
      await hit('retItem:123:0')
      await shot('multi')
      await hit('retApply')
      await hit('back')
      await shot('multiDoc')
      await hit('verify')
      await hit('post')
      const multi = await first()
      assert.deepEqual(
        multi.lines.map((l) => l.sourceDoc),
        [125, 123],
      )
      await shot('multiSaved')
      await hit('doc:123')
      await hit('return')
      assert(!(await p.$('[data-a="line:0"]')))
      assert(await p.$('[data-a="line:1"]'))

      // Одна позиция от одного поставщика в двух разных документах.
      const base = await saved()
      const inc = base.docs.find((d) => d.id === 127)
      const copy = structuredClone(inc)
      copy.id = base.next++
      copy.lines = [{ ...copy.lines[0], q: 2, price: 200 }]
      copy.paid = copy.total = 400
      const other = structuredClone(inc)
      other.id = base.next++
      other.lines = [{ ...inc.lines[0] }]
      other.paid = other.total = 2200
      base.docs.unshift(copy, other)
      base.items[0].stock[0] = 16
      base.valuation['0:0'] = 352001
      await p.evaluate((db) => localStorage.setItem('hb-stock-model-v1', JSON.stringify(db)), base)
      await p.reload()
      await scene('home')
      await hit('docs')
      await hit('operations')
      await hit('new:vendor')
      await hit('additems')
      await hit('retMulti')
      await hit('retItem:' + copy.id + ':0')
      await hit('retItem:' + other.id + ':0')
      await hit('retApply')
      await hit('back')
      await hit('retEdit:0')
      await put('q', 1)
      await hit(submit)
      await hit('verify')
      await shot('same-product')
      await hit('post')
      const same = await saved()
      assert.equal(same.items[0].stock[0], 5)
      assert.equal(same.docs[0].total, 2400)
      assert.equal(same.valuation['0:0'], 352001 - Math.round((352001 * 11) / 16))
      await hit('undo')
      await put('why', 'Отмена возврата')
      await hit(submit)
      const undone = await saved()
      assert.equal(undone.items[0].stock[0], 16)
      assert.equal(undone.valuation['0:0'], 352001)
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
