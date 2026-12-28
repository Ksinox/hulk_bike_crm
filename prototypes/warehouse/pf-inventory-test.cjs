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

      const client = await page.createCDPSession(),
        folder = fs.mkdtempSync(path.join(out, 'pf-transfer-'))
      await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder })

      const original = path.join(out, 'analysis', 'count170.pf')
      const fromStock = JSON.parse(fs.readFileSync(original))
      assert.equal(fromStock.docType, 0)
      const openCount = async (r = 2) => {
        await scene('count', r)
        await hit('editMenu')
        await hit('countall')
        await hit('line:0')
        await hit('downCount:q')
        await submit()
        await hit('editMenu')
        await hit('draftPrint')
        await hit('pfManage')
      }
      const upload = async (file) => {
        const [picker] = await Promise.all([page.waitForFileChooser(), hit('pfImport')])
        await picker.accept([file])
      }
      await scene('rights')
      await page.click('[data-tog=cost]')
      const db = await data()
      const pics = await page.evaluate(() =>
        Array.from({ length: 9 }, (_, i) => {
          const cv = document.createElement('canvas')
          cv.width = cv.height = 16
          const ctx = cv.getContext('2d')
          ctx.fillStyle = 'hsl(' + i * 34 + ' 77% 40%)'
          ctx.fillRect(0, 0, 16, 16)
          return cv.toDataURL()
        }),
      )
      db.settings.price = false
      db.settings.canCount = true
      db.groups.push('Moto170', 'Spare170')
      db.folderInfo = {
        Moto170: { name: 'Мотор', parent: '' },
        Spare170: { name: 'Свечи', parent: 'Moto170' },
      }
      Object.assign(db.items[0], { photo: pics[0], gallery: pics.slice(1), cat: 'Spare170', sell: 764 })
      await page.evaluate((d) => localStorage.setItem('hb-stock-model-v1', JSON.stringify(d)), db)
      await page.reload()
      await openCount()
      assert(!(await page.$('[data-a="pfGet:3"]')))
      await hit('pfTab:0')
      assert(!(await page.$('[data-a="pfOpen:0"]')))
      await upload(original)
      await page.waitForSelector('.pfForm input[name=name]', { timeout: 4000 }).catch(async () => {
        throw Error((await text()).slice(-250))
      })
      await shot('pf-count-warning')
      await hit('pfLine:body:1')
      assert.equal(await page.$eval('.pfForm [name=square]', (e) => e.checked), true)
      await shot('pf-count-square')
      await hit('pfKeep')
      await hit('pfSave')
      const f = (await data()).printForms.at(-1)
      assert.equal(f.countOnly, true)
      assert.deepEqual(
        f.body.map((x) => x.key),
        ['before', 'photo9', 'catPath', 'priceOut', 'photo', 'photo2'],
      )
      await hit('pfMore:1')
      await hit('pfExternal:1')
      await page.focus('[name=pfExportName]')
      await page.$eval('[name=pfExportName]', (e) => e.select())
      await page.keyboard.press('Backspace')
      assert(await page.$eval('[data-a=pfWrite]', (e) => e.disabled))
      await page.keyboard.type('Inventory170')
      await shot('pf-count-export')
      if (width === 1280) await page.keyboard.press('Enter')
      else await hit('pfWrite')
      const filename = path.join(folder, 'Inventory170.pf')
      for (let j = 0; j < 90 && !fs.existsSync(filename); j++) await new Promise((r) => setTimeout(r, 90))
      const read = JSON.parse(fs.readFileSync(filename))
      assert.equal(read.docType, 0)
      assert.equal(read.name, 'Inventory170')
      assert.equal((await data()).printForms[1].name, fromStock.name)
      const info = (doc) => doc.bodyValues.map((x) => [x.valueId, x.useFixedHeight, x.caption, x.useTotal])
      assert.deepEqual(info(read), info(fromStock))
      if (width === 390) fs.copyFileSync(filename, path.join(out, 'audit', 'Inventory170.pf'))
      await hit('shut')
      await hit('pfMore:1')
      await hit('pfEdit:1')
      await hit('pfFixCaptions')
      assert(!(await page.$('.pfCaptionAlert')))
      assert.equal((await data()).printForms[1].body[3].caption, 'Штрих-код')
      await hit('pfLine:body:-1')
      await page.select('main [name=key]', 'q')
      await hit('pfKeep')
      await hit('pfSave')
      await hit('pfOpen:1')
      await hit('pfView:1')
      const cells = async () =>
        page.$$eval('#pfPreview tr', (rs) => rs.map((r) => [...r.cells].map((c) => c.innerText.trim())))
      const lines = await cells()
      assert(await page.$('#pfPreview th:nth-child(3) wbr'))
      const first = lines.find((r) => r.some((v) => v.includes('Свечи')))
      assert.ok(first, JSON.stringify(lines))
      assert.equal(first[0], '12')
      assert.equal(first.at(-1), '11')
      assert(first[2].includes('Мотор'))
      assert(first[3].includes('764'))
      assert.deepEqual(await page.$$eval('#pfPreview tr img', (els) => els.map((e) => e.src)), [
        pics[8],
        pics[0],
        pics[1],
      ])
      assert.deepEqual(lines[0].slice(3), ['Расходная цена', 'Изображение', 'Изображение 2', 'Количество'])
      assert.equal(lines.at(-1)[0], '36 шт. · 2 компл. · 8 л')
      assert.equal(lines.at(-1).at(-1), '35 шт. · 2 компл. · 8 л')
      await shot('pf-count-preview')
      await scene('afterInvoice')
      assert(!(await page.$('[data-a="pfOpen:1"]')))
      await upload(original)
      await page.waitForFunction(() => document.body.innerText.includes('для инвентаризации'), {
        timeout: 4000,
      })
      assert.equal((await data()).printForms.length, 2)
      await openCount(1)
      await hit('pfOpen:1')
      await hit('pfView:1')
      assert((await cells()).length > 1)
      assert.doesNotMatch(JSON.stringify(await cells()), /Расходная цена|764/)
      await hit('back')
      await hit('pfTab:1')
      await hit('pfGet:6')
      await hit('pfOpen:2')
      await hit('pfView:2')
      assert.deepEqual((await cells())[0], ['Наименование', 'Группа', 'Ед.', 'Учёт', 'Факт'])
      await shot('pf-count-included')
      assert.deepEqual((await data()).items, db.items)
      assert.deepEqual((await data()).docs, db.docs)
      assert.deepEqual(errs, [])
      console.log(width, 'Ведомость PF, возврат, фото 9/1/2, две суммы, запрет цены и чужого документа OK')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
