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
      // Два узла используют одну деталь. В остатке есть 12 свечей, а нужно 8 + 7.
      for (const [name, kit] of [
        ['QA-A', [{ p: 0, q: 8 }]],
        ['QA-B', [{ p: 0, q: 7 }]],
        [
          'QA-C',
          [
            { p: first, q: 1 },
            { p: first + 1, q: 1 },
          ],
        ],
      ]) {
        db.items.push({
          ...db.items[0],
          name,
          sku: name,
          id: db.items.length,
          stock: [0, 0],
          code: '',
          alt: '',
          unit: 'компл.',
          kit,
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
      await enter('QA-')
      assert.match(await text(), /Выберите нужную/)
      await enter('qa-c')
      await hit('kitBuild')
      await hit('kitDeficit')
      await shot('kit-nested')
      const needed = await page.$eval('dialog', (d) => d.innerText)
      assert.match(needed, /3 шт/)
      assert.match(needed, /QA-A/)
      assert.match(needed, /QA-B/)
      assert.deepEqual((await data()).docs, db.docs)
      await scene('kitStart')
      await enter('QA-A')
      await hit('kitPick')
      assert.ok(!(await page.$('dialog [data-a="kitLine:' + (first + 2) + '"]')))
      await enter('JOG-3KJ')
      assert.ok(await page.$('dialog [name=q]'))
      await submit()
      await shot('kit-key')
      assert.deepEqual(errs, [])
      console.log(width, 'Enter, общий компонент, запрет цикла OK')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
