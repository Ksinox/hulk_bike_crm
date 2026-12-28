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

      await scene('ownDocField')
      await page.type('dialog [name=name]', 'Test')
      await submit()
      const db = await data()
      const first = db.items.length
      // Цепочка из трёх выпусков. Сначала собираем деталь A, затем B и итоговый комплект.
      for (let i = 0; i < 3; i++) {
        const name = 'SET-' + (i + 1)
        db.items.push({
          ...db.items[0],
          name,
          sku: name,
          id: first + i,
          stock: [0, 0],
          code: '',
          alt: i === 2 ? '77331,77332' : '773325',
          unit: 'компл.',
          kit: [{ p: i === 0 ? 0 : first + i - 1, q: 2 }],
        })
      }
      await page.evaluate((d) => localStorage.setItem('hb-stock-model-v1', JSON.stringify(d)), db)
      await page.reload()
      await scene('kitStart')
      const enter = async (v) => {
        await page.focus('#kitFilter')
        await page.$eval('#kitFilter', (i) => i.select())
        await page.keyboard.type(v)
        await page.keyboard.press('Enter')
        await settle()
      }
      await enter('77332')
      await hit('kitBuild')
      await hit('kitDeficit')
      for (let i = 0; i < 2; i++) {
        await hit('kitNext')
        await submit()
        await hit('kitConfirm')
      }
      await submit()
      await hit('kitConfirm')
      const state = await data()
      const [parent, second, firstRun] = state.docs
      assert.deepEqual(parent.prepared, [second.id])
      assert.deepEqual(second.prepared, [firstRun.id])
      assert.deepEqual(
        state.items.slice(first).map((p) => p.stock[0]),
        [0, 0, 1],
      )
      assert.equal(state.items[0].stock[0], 4)
      assert.equal(parent.lines[0].basis, 176000)
      assert.equal(second.lines[0].basis, 176000)
      const branch = parent.id + '-1'
      await hit('expandKit:' + branch)
      await hit('expandKit:' + branch + '-' + second.id + '-1')
      const ref = 'kitLinked:' + firstRun.id
      const trace = await page.$eval('.kitParts .kitParts', (el) =>
        el.innerText.replaceAll(String.fromCharCode(160), ' '),
      )
      assert.match(trace, /SET-2 › SET-1/)
      assert.match(trace, /8 шт/)
      await shot('kit-three-levels')
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      await hit(ref)
      assert.match(await text(), /SET-1/)
      await hit('back')
      assert.equal(await page.$$eval('.kitPart button[aria-expanded=true]', (els) => els.length), 2)
      assert.deepEqual((await data()).docs, state.docs)
      assert.deepEqual((await data()).items, state.items)
      assert.deepEqual(errs, [])
      console.log(width, '3 уровня, вложенные документы и неизменная стоимость OK')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
