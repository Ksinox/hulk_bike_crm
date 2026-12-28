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
      const stats = async () =>
        page.$$eval('.plScroll tfoot td', (els) => els.map((e) => Number(e.textContent.replace(/\s/g, ''))))
      await scene('plChoose')
      await page.focus('dialog [type=submit]')
      await page.keyboard.press('Enter')
      await settle()
      const base = await stats()
      assert.equal(base.length, 7)
      await scene('kitStart')
      await hit('kitCreate')
      await page.type('main input[name=name]', 'KIT-A')
      await hit('savePart')
      console.log(width, (await text()).slice(-134))
      const start = await data(),
        kit = start.items.at(-1),
        id = kit.id
      assert.equal(kit.unit, 'компл.')
      for (const n of [0, 4]) {
        await hit('kitPick')
        assert.ok(!(await page.$('dialog [data-a="kitLine:' + id + '"]')))
        await hit('kitLine:' + n)
        if (n === 0) await hit('upCount:q')
        await submit()
      }
      await shot('recipe')
      await hit('kitBuild')
      await hit('upCount:q')
      const input = 'dialog [name=q]',
        set = async (v) =>
          page.$eval(
            input,
            (i, v) => {
              i.value = v
              i.dispatchEvent(new Event('input', { bubbles: true }))
            },
            v,
          )
      const disabled = () => page.$eval('dialog [type=submit]', (e) => e.disabled)
      for (const v of ['0', '1.5', '999', '-1', '']) {
        await set(v)
        assert.ok(await disabled(), v)
      }
      await set('99')
      await hit('kitDeficit')
      await shot('kitLack')
      assert.match(await text(), /Свеча/)
      await hit('shut')
      await set(2)
      assert.ok(!(await disabled()))
      await submit()
      await shot('confirmRecipe')
      await hit('kitConfirm')
      await shot('output')
      const after = await data(),
        d = after.docs[0]
      const levels = (db) => [id, 0, 4].map((n) => db.items[n].stock[d.wh])
      console.log('stock', levels(start), levels(after))
      assert.equal(d.k, 'kit')
      assert.equal(after.docs.length, start.docs.length + 1)
      assert.deepEqual(
        levels(after),
        levels(start).map((v, i) => v + [2, -4, -2][i]),
      )
      const single = Math.round((start.items[0].buy * 2 + start.items[4].buy) * 100)
      const key = d.wh + ':' + id
      assert.ok(single > 0)
      assert.equal(after.valuation[key], 2 * single)
      assert.equal(d.lines[0].basis, 2 * single)
      await hit('kitCosts')
      await shot('kitCalc')
      await hit('shut')
      await scene('sale')
      await page.select('main [name=party]', '1')
      await hit('additems')
      await hit('line:' + id)
      await page.$eval('dialog [name=price]', (i) => {
        i.value = 2500
        i.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await submit()
      await hit('editor')
      await hit('payall')
      await hit('verify')
      await hit('post')
      const sale = await data()
      assert.equal(sale.docs[0].discount, 5)
      assert.equal(sale.docs[0].total, 2375)
      assert.equal(sale.docs[0].lines[0].basis, single)
      assert.equal(sale.valuation[key], single)
      console.log(width, 'Копейки', single, 'прибыль', 237500 - single)
      await hit('return')
      await hit('returnAll')
      await hit('back')
      await hit('verify')
      await hit('post')
      const ret = await data()
      assert.equal(ret.docs[0].k, 'back')
      assert.equal(ret.valuation[key], 2 * single)
      assert.equal(ret.docs[0].lines[0].basis, single)
      await hit('undo')
      await page.type('dialog [name=why]', 'QA')
      await submit()
      assert.equal((await data()).valuation[key], single)
      console.log(width, 'сборка → продажа → возврат → отмена OK')
      await scene('plTable')
      let amounts = await stats()
      assert.equal(amounts[2] - base[2], 2375)
      assert.equal(amounts[3] - base[3], -single / 100)
      assert.equal(amounts[6] - base[6], 2375 - single / 100)
      await shot('profit-table')
      const client = await page.createCDPSession(),
        folder = fs.mkdtempSync(path.join(out, 'pl-'))
      await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder })
      await hit('plShare')
      await hit('plExport')
      for (let i = 0; i < 100 && !fs.readdirSync(folder).some((v) => v.endsWith('.xlsx')); i++)
        await new Promise((r) => setTimeout(r, 80))
      const read = require(path.join(out, 'node_modules', 'read-excel-file', 'node'))
      const file = path.join(
        folder,
        fs.readdirSync(folder).find((v) => v.endsWith('.xlsx')),
      )
      const rows = await (read.default || read)(file)
      assert.equal(rows.length, 14)
      assert.deepEqual(rows[13].slice(1), amounts)
      fs.copyFileSync(file, path.join(out, 'audit', 'report-' + width + '.xlsx'))
      await hit('plShare')
      await hit('plPrint')
      assert.equal(await page.$$eval('.printonly tr', (x) => x.length), 14)
      await hit('plOptions')
      await page.focus('[data-col=net] .plGrip')
      await page.keyboard.press('ArrowUp')
      await page.focus('[data-col=opening] input')
      await page.keyboard.press('Space')
      assert.equal(await page.$eval('[data-col=opening] input', (i) => i.checked), false)
      await submit()
      assert.deepEqual(await stats(), [...amounts.slice(1, 5), amounts[6], amounts[5]])
      await hit('plToggle')
      for (const chart of ['line', 'pie', 'bar']) {
        await hit('plOptions')
        await page.select('dialog [name=kind]', chart)
        await page.select('dialog [name=metric]', 'sales')
        await submit()
        assert.ok(
          await page.$(chart === 'pie' ? '.plPie' : chart === 'line' ? '.plGraph polyline' : '.plGraph rect'),
        )
        assert.equal(await page.$$eval('.plLegend', (a) => a.length), 12)
        await shot('profit-' + chart)
      }
      const m = new Date().getMonth()
      await hit('plMonth:' + m)
      await shot('profit-detail')
      await hit('doc:' + sale.docs[0].id)
      assert.match(await text(), /KIT-A/)
      await hit('back')
      await hit('plChoose')
      await page.$eval('dialog [name=year]', (i) => (i.value = 1999))
      await submit()
      assert.match(await text(), /Нет значений/)
      await scene('plTable', 0)
      assert.equal(await page.$('.plScroll'), null)
      console.log(width, 'прибыль, печать, Excel, данные за 12 месяцев и права OK', amounts)
      assert.deepEqual(errs, [])
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
