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

      await scene('kitSteps')
      await shot('together-method')
      await hit('kitTogether')
      await shot('together-review')
      await hit('shut')
      assert(await page.$('[data-a="kitTogether"]'))
      await hit('kitTogether')
      async function expand() {
        const summary = await page.$('.kitSnapshot summary')
        await summary.focus()
        await page.keyboard.press('Enter')
        const b = await page.$('.kitSnapshot button[data-branch]')
        await b.focus()
        await page.keyboard.press('Space')
        assert.equal(await b.evaluate((x) => x.nextElementSibling.hidden), true)
        await page.keyboard.press('Enter')
        assert.equal(await b.evaluate((x) => x.nextElementSibling.hidden), false)
        assert(
          await page.evaluate(() =>
            [...document.querySelectorAll('.kitNode,.kitSnapshot')].every(
              (x) => x.scrollWidth <= x.clientWidth + 1,
            ),
          ),
        )
      }
      await expand()
      await page.evaluate(() => {
        window.origSet = Storage.prototype.setItem
        Storage.prototype.setItem = function () {
          throw Error('quota')
        }
      })
      await hit('kitConfirm')
      assert.match(await text(), /Не удалось сохранить документ/)
      await page.evaluate(() => (Storage.prototype.setItem = window.origSet))
      await hit('kitConfirm')
      const after = await data()
      const d = after.docs[0]
      assert.deepEqual(
        d.lines.map((x) => x.q),
        [2, 4, 2],
      )
      assert.equal(d.lines[0].basis, 124000)
      const vm = require('node:vm')
      const sandbox = { items: after.items, d }
      vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, 'kit-combined.js'), 'utf8') +
          '\nfunction roundQty(n){return +n.toFixed(10)} function validQty(p,q){return q>0 && Number.isFinite(q)}',
        sandbox,
      )
      assert(sandbox.validAssemblySnapshot(d, after.items))
      for (const field of [{ parent: 1 }, { used: 0 }, { count: 9 }, { p: d.lines[0].p }]) {
        const bad = structuredClone(d)
        Object.assign(bad.assembly[1], field)
        assert(!sandbox.validAssemblySnapshot(bad, after.items))
      }
      const changed = structuredClone(d)
      changed.lines[1].q++
      assert(!sandbox.validAssemblySnapshot(changed, after.items))
      assert.equal(d.assembly[0].used, 0)
      assert.equal(d.assembly[1].parent, 0)
      assert.equal(d.assembly[1].used, 4)
      assert.equal(after.items.at(-1).stock[0], 0)
      assert.equal(after.items.at(-2).stock[0], 2)
      assert.equal(after.items[0].stock[0], 8)
      assert.equal(after.docs.filter((x) => x.k === 'kit').length, 1)
      await expand()
      await page.focus('.kitSnapshot summary')
      await shot('together-finished')
      await hit('kitCosts')
      assert.match((await text()).replaceAll(String.fromCharCode(160), ' '), /1 240 ₽/)
      await hit('shut')
      await hit('undo')
      await page.type('dialog [name=why]', 'QA один выпуск')
      await submit()
      const reverted = await data()
      assert.equal(reverted.items.at(-2).stock[0], 0)
      assert.equal(reverted.items[0].stock[0], 12)
      assert.equal(reverted.items[4].stock[0], after.items[4].stock[0] + 2)
      const db = reverted
      const first = db.items.length
      // На один итоговый комплект нужны 2 узла A (один готов), узел Б и одна отдельная свеча.
      // А требует 2 свечи, Б требует узел А и 3 свечи. Нужно ровно 8 свечей со склада.
      for (const [name, kit] of [
        ['Узел А', [{ p: 0, q: 2 }]],
        [
          'Узел Б',
          [
            { p: first, q: 1 },
            { p: 0, q: 3 },
          ],
        ],
        [
          'Комплект для ТО',
          [
            { p: first, q: 2 },
            { p: first + 1, q: 1 },
            { p: 0, q: 1 },
          ],
        ],
      ]) {
        db.items.push({
          ...db.items[0],
          name,
          sku: 'SET-' + db.items.length,
          id: db.items.length,
          stock: [0, 0],
          code: '',
          alt: '',
          unit: 'компл.',
          kit,
        })
      }
      db.items[first].stock[0] = 1
      db.items[first].buy = 440
      async function reload() {
        await page.evaluate((d) => localStorage.setItem('hb-stock-model-v1', JSON.stringify(d)), db)
        await page.reload()
        await scene('kitStart')
        await page.focus('#kitFilter')
        await page.keyboard.type('SET-' + (first + 2))
        await page.keyboard.press('Enter')
        await settle()
        await hit('kitBuild')
        assert.doesNotMatch(await text(), /Можно собрать 0/)
        if (db.items[0].stock[0] === 7) assert.match(await text(), /Не хватает деталей/)
        else assert.match(await text(), /Деталей достаточно/)
        const common = await page.$eval('#kitNeeds .line:last-of-type .grow', (x) => x.innerText)
        assert.match(common, /Всего нужно 8/)
        if (db.items[0].stock[0] === 7)
          assert.match(await page.$eval('#kitNeeds .kitShort', (x) => x.innerText), /1 шт/)
        await shot('together-quantity' + db.items[0].stock[0])
        await hit('kitDeficit')
      }
      await reload()
      await hit('kitTree')
      await shot('together-plan')
      await hit('kitTogether')
      await hit('kitConfirm')
      const multi = await data()
      const op = multi.docs[0]
      assert.deepEqual(
        op.lines.map((x) => [x.p, x.q]),
        [
          [first + 2, 1],
          [first, 1],
          [0, 8],
        ],
      )
      assert.equal(op.lines[0].basis, 220000)
      assert.equal(multi.items[0].stock[0], 4)
      assert.deepEqual(
        multi.items.slice(first).map((p) => p.stock[0]),
        [0, 0, 1],
      )
      assert.equal(multi.docs.length, db.docs.length + 1)
      await expand()
      await shot('together-multi')
      db.items[0].stock[0] = 7
      await reload()
      assert.equal(await page.$('[data-a=kitTogether]'), null)
      assert.match(await text(), /Не хватает/)
      assert.deepEqual((await data()).docs, db.docs)
      // Мерный полуфабрикат выпускается целиком, неиспользованная часть остаётся на складе.
      db.items[0].stock[0] = 12
      db.items[first].unit = 'л'
      db.items[first].stock[0] = 0
      db.items[first + 2].kit = [{ p: first, q: 0.5 }]
      await page.evaluate((d) => localStorage.setItem('hb-stock-model-v1', JSON.stringify(d)), db)
      await page.reload()
      await scene('kitStart')
      await page.focus('#kitFilter')
      await page.keyboard.type('SET-' + (first + 2))
      await page.keyboard.press('Enter')
      await settle()
      await hit('kitBuild')
      await hit('kitDeficit')
      assert.equal(await page.$('[data-a=kitTogether]'), null)
      await hit('kitNext')
      await submit()
      await hit('kitConfirm')
      await submit()
      await hit('kitConfirm')
      const measured = await data()
      assert.equal(measured.items[first].stock[0], 0.5)
      assert.equal(measured.items[0].stock[0], 10)
      assert.equal(measured.docs[0].lines[0].basis, 22000)
      assert.deepEqual(errs, [])
      console.log(width, 'единая сборка, 3 уровня, общий компонент, хранение и отмена OK')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
