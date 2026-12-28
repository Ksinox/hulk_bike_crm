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
      const start = seed.docs.find((d) => d.id === 127).date
      seed.drafts[0].customNo = 'TEST-164'
      const order = { ...seed.docs.find((d) => d.id === 127), k: 'order', id: 163, customNo: 'A-163' }
      seed.docs.push(order)
      await page.evaluate((x) => localStorage.setItem('hb-stock-model-v1', JSON.stringify(x)), seed)
      await page.reload()
      await scene('home')
      await hit('docs')
      const visible = () =>
        page.$$eval('.body [data-a]', (els) =>
          els.map((e) => e.dataset.a).filter((a) => /^(doc|resume):/.test(a)),
        )
      assert((await visible()).includes('doc:163'))
      await hit('findList')
      await page.type('#search', '000127')
      assert.deepEqual(await visible(), ['doc:127'])
      await set('#search', '')
      await hit('journalFilters')
      await shot('journal-filters')
      assert(
        await page.$$eval(
          'dialog fieldset label',
          (labels) =>
            labels.length === 3 &&
            labels.every((label) => {
              const area = label.getBoundingClientRect()
              const control = label.querySelector('input').getBoundingClientRect()
              return (
                area.height >= 44 && Math.abs(area.y + area.height / 2 - control.y - control.height / 2) < 2
              )
            }),
        ),
      )
      const radio = async (value) => page.click('dialog input[value="' + value + '"]')
      const range = async (a, b) => {
        await set('dialog [name=from]', a)
        await set('dialog [name=until]', b)
      }
      await range(start, '2000-01-01')
      await submit()
      assert.match(await text(), /позже даты/)
      await range(start, start)
      await radio('posted')
      await submit()
      assert.deepEqual((await visible()).sort(), ['doc:127', 'doc:128'])
      await hit('doc:127')
      await hit('back')
      assert.deepEqual((await visible()).sort(), ['doc:127', 'doc:128'])
      await hit('journalFilters')
      await radio('draft')
      await submit()
      assert.match(await text(), /TEST-164/)
      assert.equal((await visible()).length, 2)
      await shot('journal-pending')
      await hit('group:sale')
      assert.equal((await visible()).length, 0)
      await hit('group:inc')
      assert.equal((await visible()).length, 2)
      if (width === 390) {
        await page.evaluate(
          () =>
            (window.WarehousePreview = {
              exportFile(name, data) {
                window.xls = { name, data }
              },
            }),
        )
        await hit('exportCurrent')

        await page.waitForFunction(() => window.xls, { timeout: 10000 })
        const x = await page.evaluate(() => window.xls)
        assert.match(x.name, /\.xlsx$/)
        const excel = require(path.join(out, 'node_modules/read-excel-file/node'))
        const rows = await (excel.default || excel)(Buffer.from(x.data, 'base64'))
        assert.equal(rows.length, 3)
        const raw = JSON.stringify(rows)
        await page.evaluate(() => delete window.WarehousePreview)
        assert.match(raw, /TEST-164/)
        assert.equal(rows[1][5], 'Черновик')
        assert.equal(rows[2][5], 'Заказ')
        assert.match(raw, /A-163/)
        assert.doesNotMatch(raw, /000127/)
      }
      await hit('resetJournal')
      assert((await visible()).includes('doc:127'))
      await hit('group:Все')
      await page.focus('main [data-a=journalFilters]')
      await page.keyboard.press('Enter')
      await settle()
      await page.focus('dialog [value=any]')
      await page.keyboard.press('ArrowDown')
      await page.focus('dialog [type=submit]')
      await page.keyboard.press('Enter')
      await settle()
      assert(!(await visible()).includes('doc:163'))
      await hit('findList')
      assert(await page.$('.journalTags'))
      await hit('resetJournal')
      await hit('terminalMenu')
      await hit('listPrefs')
      await page.click('dialog [name=changed]')
      await submit()
      await hit('findList')
      await page.setViewport({ width, height: width < 500 ? 390 : 690, hasTouch: width < 500 })
      await set('#search', 'TEST-164')
      await shot('journal-short')
      assert.equal((await visible()).length, 1)
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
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
