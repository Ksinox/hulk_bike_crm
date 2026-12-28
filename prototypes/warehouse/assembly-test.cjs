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
      await page.type('dialog [name=name]', 'Batch')
      await page.select('dialog [name=kind]', 'Число')
      await page.click('dialog .moreDocKinds')
      await page.focus('dialog [name=doc_kit]')
      await page.keyboard.press('Space')
      await submit()
      const column = (await data()).columns.find((x) => x.name === 'Batch')
      assert.ok(column.docs.includes('kit'))
      const field = 'dialog [name=' + column.id + ']'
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
      await shot('shortage')
      await set(2)
      assert.ok(!(await disabled()))
      await submit()
      await hit('kitBuild')
      await page.type(field, '625')
      await submit()
      await hit('kitBuild')
      assert.equal(await page.$eval(field, (i) => i.value), '625')
      await submit()
      await shot('confirmRecipe')
      await hit('kitConfirm')
      await shot('output')
      const after = await data(),
        d = after.docs[0]
      const levels = (db) => [id, 0, 4].map((n) => db.items[n].stock[d.wh])
      console.log('stock', levels(start), levels(after))
      assert.equal(d.k, 'kit')
      assert.equal(d[column.id], '625')
      assert.match(await text(), /Batch/)
      assert.equal(after.docs.length, start.docs.length + 1)
      assert.deepEqual(
        levels(after),
        levels(start).map((v, i) => v + [2, -4, -2][i]),
      )
      await hit('docTools')
      await hit('kitRepeat')
      await hit('kitBuild')
      assert.equal(await page.$eval(input, (e) => e.value), '2')
      assert.equal(await page.$eval(field, (e) => e.value), '')
      await hit('shut')
      await hit('shut')
      assert.equal((await data()).docs.length, after.docs.length)
      const client = await page.createCDPSession()
      const folder = fs.mkdtempSync(path.join(out, 'kit-files-'))
      await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder })
      for (const ext of ['xlsx', 'csv']) {
        await hit('docTools')
        await hit('exportLines')
        await hit('saveLines:' + ext)
        const name = 'Документ-' + String(d.serialNo ?? d.id).padStart(6, '0') + '.' + ext
        for (let i = 0; i < 100 && !fs.existsSync(path.join(folder, name)); i++)
          await new Promise((r) => setTimeout(r, 80))
        const file = path.join(folder, name)
        if (ext === 'csv') {
          const csv = fs.readFileSync(file, 'utf8')
          console.log(csv.slice(-175))
          assert.ok(csv.includes('"-4";"Списание"'))
          assert.ok(csv.includes('"2";"Выпуск"'))
        } else {
          let read = require(path.join(out, 'node_modules', 'read-excel-file', 'node'))
          const list = await (read.default || read)(file)
          assert.equal(list[0].at(-1), 'Batch')
          assert.ok(list.slice(1).every((row) => row.at(-1) === 625))
          assert.deepEqual(
            list.slice(1).map((row) => row[5]),
            [2, -4, -2],
          )
        }
        fs.copyFileSync(file, path.join(out, 'audit', 'kit-doc-' + width + '.' + ext))
      }
      await hit('docTools')
      await hit('print')
      await hit('pfOpen:0')
      await hit('pfView:0')
      await shot('kitPaper')
      assert.match(await text(), /-4/)
      await hit('pfZoom')
      assert.ok(await page.$('#pfPreview.originalSize'))
      await hit('pfZoom')
      await hit('back')
      if (await page.$('main [data-a="pfNew"]')) await hit('back')
      await hit('undo')
      await page.type('dialog [name=why]', 'QA')
      await submit()
      await shot('kitUndo')
      const last = await data()
      assert.deepEqual(levels(last), levels(start))
      assert.equal(last.docs[0].cancel, 'QA')
      console.log(width, 'assembly undo OK', levels(last))
      assert.deepEqual(errs, [])
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
