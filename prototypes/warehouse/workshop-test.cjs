const assert = require('node:assert/strict')
const path = require('node:path')
const url = require('node:url')
const out = path.resolve(process.argv[2])
;(async () => {
  const b = await require('puppeteer-core').launch({
    executablePath: process.env.CHROME_BIN,
    headless: true,
    args: ['--disable-background-networking'],
  })
  try {
    const errors = []
    for (const width of [390, 1280, 320]) {
      const ctx = await b.createBrowserContext()
      const page = await ctx.newPage()
      page.on('pageerror', (err) => errors.push(err.message))
      const mobile = width < 500
      await page.setViewport({ width, height: width === 320 ? 640 : 860, hasTouch: mobile })
      await page.goto(
        url.pathToFileURL(path.join(out, 'Склад.html')).href + '#role=2&screen=home&view=desktop',
      )
      const f = page.frames()[1]
      await f.waitForSelector('[data-a="new:inc"]')
      const shot = async (name) => {
        await f.evaluate(() =>
          Promise.all(
            document
              .getAnimations()
              .filter((a) => a.effect.getTiming().iterations !== Infinity)
              .map((a) => a.finished.catch(() => {})),
          ),
        )
        await page.screenshot({ path: path.join(out, 'nested', 'hb-' + name + '-' + width + '.png') })
      }
      const act = async (k) => {
        const sel = ((await f.$('dialog[open]')) ? 'dialog ' : 'main ') + '[data-a="' + k + '"]'
        assert.ok(await f.$(sel), k + ' absent: ' + (await txt()).slice(-180))
        await f.$eval(sel, (b) => b.scrollIntoView({ block: 'center' }))
        if (mobile) await f.tap(sel)
        else await f.click(sel)
      }
      const scene = (k, r = 2) => f.evaluate((k, r) => window.demo(k, r), k, r)
      const txt = () => f.evaluate(() => document.body.innerText)
      const val = (name, v) => f.$eval('dialog [name="' + name + '"]', (i, s) => (i.value = s), v)
      const submit = () => f.click('dialog [type=submit]')

      const saved = () => f.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))

      await scene('ownProductField')
      await val('name', 'Цвет')
      await f.select('dialog select[name=kind]', 'Список значений')
      for (const value of ['Красный','Синий']) {
        await f.click('#addOption')
        await page.keyboard.type(value)
      }
      await submit()
      await scene('docFields')
      await act('column:docs')
      await val('name', 'Допуск')
      await submit()
      await scene('stockNew')
      await f.select('main select[name=attr1]', 'Синий')
      await shot('newProduct')
      await act('quick:inc')
      assert.match(await txt(), /наименование/i)
      await f.type('main [name=name]', 'Комплект свечей')
      await act('quick:inc')
      await act('upCount:q')
      await act('upCount:q')
      await act('downCount:q')
      assert.equal(await f.$eval('dialog [name=q]', (x) => x.value), '2')
      assert.equal(await f.$eval('#quickProps', (el) => el.hidden), false)
      await act('quickProps')
      assert.equal(await f.$eval('#quickProps', (el) => el.hidden), true)
      await act('quickProps')
      assert.ok(
        await f.$eval('.quickEnd [type=submit]', (el) => {
          const r = el.getBoundingClientRect()
          return r.bottom <= innerHeight && document.elementFromPoint(r.x + 10, r.y + 10) === el
        }),
        'Подтверждение должно быть на экране даже с дополнительными полями',
      )
      await shot('quick')
      await val('attr2', 'Проверка')
      await val('note', 'Контроль')
      await submit()
      assert.equal((await saved()).items.at(-1).stock[0], 2)
      assert.equal((await saved()).docs[0].note, 'Контроль')
      assert.equal((await saved()).docs[0].attr2, 'Проверка')
      assert.equal((await saved()).items.at(-1).attr1, 'Синий')
      await act('quick:sale')
      await act('upCount:q')
      await act('upCount:q')
      assert.equal(await f.$eval('dialog [name=q]', (x) => x.value), '2')
      await act('downCount:q')
      await f.focus('dialog [type=submit]')
      await page.keyboard.press('Enter')
      assert.equal((await saved()).items.at(-1).stock[0], 1)
      assert.equal((await saved()).docs[0].k, 'sale')
      await scene('qGoods')
      await act('upCount:q')
      await shot('linePlus')
      await act('moneyCalc')
      await act('useAmount')
      assert.equal(await f.$eval('dialog [name=q]', (x) => x.value), '2')
      await scene('kitStart')
      await act('composition:' + (await saved()).items.at(-1).id)
      await act('kitPick')
      await act('kitLine:0')
      await act('upCount:q')
      await submit()
      await act('kitBuild')
      await act('upCount:q')
      await submit()
      await shot('checkKit')
      await act('kitConfirm')
      assert.deepEqual(
        (await saved()).docs[0].lines.map((l) => l.q),
        [2, 4],
      )
      await scene('pdfChooser')
      await act('pfManage')
      await act('pfTab:1')
      await act('pfGet:1')
      await act('pfMore:0')
      await act('pfCopy:0')
      await shot('pfCopy')
      await act('pfLine:body:3')
      await shot('pfQty')
      await act('pfStyle:bold')
      await act('pfKeep')
      await act('pfSave')
      assert.equal((await saved()).printForms[2].body[3].bold, true)
      await act('pfOpen:2')
      await act('pfView:2')
      await f.waitForSelector('.pfSheet', { timeout: 2400 })
      await shot('pfInvoice')
      assert.ok(await f.$('.pfSheet table'))
      await act('back')
      await act('pfOpen:1')
      await act('pfView:1')
      assert.ok(await f.$('.pfSheet svg'))
      await shot('pfLabels')
      await act('back')
      await act('pfMore:2')
      await act('pfDel:2')
      await act('pfDestroy:2')
      assert.equal((await saved()).printForms.length, 2)
      await scene('pfNew')
      await f.type('main [name=name]', 'Акт')
      await act('pfLine:body:-1')
      assert.equal(await f.$eval('main select[name=key] option[value=attr1]', (el) => el.textContent), 'Цвет')
      await f.select('main select[name=key]', 'attr1')
      await act('pfKeep')
      await act('pfSave')
      assert.equal((await saved()).printForms[2].name, 'Акт')
      if (width === 1280) {
        const android = await ctx.newPage()
        await android.evaluateOnNewDocument(() => {
          window.WarehousePreview = {
            exportFile(name, data, type) {
              window.fileFromAndroid = { name, data, type }
            },
          }
        })
        await android.goto(url.pathToFileURL(path.join(out, 'Терминал.html')).href)
        await android.evaluate(()=>window.demo('home',2))
        for (const a of ['catalog', 'terminalMenu', 'exportCurrent']) {
          await android.click('[data-a="' + a + '"]')
        }
        await android.waitForFunction(() => window.fileFromAndroid, { timeout: 10000 })
        const exported = await android.evaluate(() => window.fileFromAndroid)
        assert.match(exported.name, /\.xlsx$/)
        const excel = require(path.join(out, 'node_modules/read-excel-file/node'))
        const parsed = await (excel.default || excel)(Buffer.from(exported.data, 'base64'))
        assert.ok(parsed.length > 1)
        assert.equal(parsed[0][0], 'Наименование')
        await android.close()
        const standalone = await ctx.newPage()
        await standalone.goto(url.pathToFileURL(path.join(out, 'Терминал.html')).href)
        await standalone.evaluate(() => {
          window.print = () => {}
          window.demo('invoicePdfReady', 2)
        })
        await standalone.click('[data-a=pfPrintReady]')
        const html = await standalone.$eval('.printonly', (x) => x.innerText)
        assert.match(html, /Количество итого/)
        await standalone.pdf({
          path: path.join(out, 'Накладная.pdf'),
          preferCSSPageSize: true,
          printBackground: true,
        })
        await standalone.evaluate(() => {
          const key = 'hb-stock-model-v1',
            db = JSON.parse(localStorage.getItem(key))
          const doc = db.docs.find((d) => d.k === 'sale' && d.lines.some((l) => db.items[l.p]?.code))
          doc.lines = Array.from({ length: 135 }, (_, i) => ({ ...doc.lines[0], q: i + 1 }))
          doc.discount = 0
          doc.total = doc.lines.reduce((a, l) => a + l.q * l.price, 0)
          localStorage.setItem(key, JSON.stringify(db))
        })
        await standalone.reload()
        await standalone.evaluate(() => {
          window.print = () => {}
          window.demo('invoicePdfReady', 2)
        })
        await standalone.click('[data-a=pfPrintReady]')
        const sheets = await standalone.$$eval('.printonly .pfSheet', (els) => els.length)
        assert.ok(sheets > 1)
        const qty = await standalone.$$eval('.printonly tbody tr', (rows) =>
          rows.slice(0, -1).map((row) => +row.children[3].innerText),
        )
        assert.deepEqual(
          qty,
          Array.from({ length: 135 }, (_, i) => i + 1),
        )
        await standalone.pdf({
          path: path.join(out, 'Многостраничная.pdf'),
          preferCSSPageSize: true,
          printBackground: true,
        })
        console.log('long document', sheets)
      }
      await page.setViewport({ width: mobile ? 375 : 1100, height: 768, hasTouch: mobile })
      assert.equal(await f.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      await ctx.close()
      console.log('OK workshop', width)
    }
    assert.deepEqual(errors, [])
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
