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
      const on = (k) => page.$eval('[data-a="' + k + '"]', (el) => el.classList.contains('on'))
      await scene('history', 0)
      await hit('root:basket')
      await hit('root:history')
      assert.match(await text(), /Мои выдачи/)
      console.log(width, 1, 'history')
      await scene('home')
      await hit('quick')
      await hit('density:4')
      assert.ok(await on('density:4'))
      await hit('density:8')
      assert.ok(await on('density:8'))
      await hit('density:4')
      await hit('defaultBoard')
      assert.ok(await on('density:8'))
      await scene('docs')
      await hit('group:inc')
      const inc = await text()
      await hit('group:Все')
      assert.notEqual(await text(), inc)
      console.log(width, 2, 3, 4, 'layout and journal')
      await scene('expenseCalc')
      const key = (k) => hit(k, 'data-key'),
        read = () => page.$eval('#cashPad output', (el) => el.textContent)
      for (const [seq, value] of [
        ['80', '80'],
        ['⌫', '8'],
        ['±', '-8'],
        ['C', '0'],
        ['200+10%=', '220'],
        ['C50%', '0,5'],
      ]) {
        for (const k of seq) await key(k)
        console.log(seq, await read())
        assert.equal(await read(), value)
      }
      console.log(width, '5-10 calculator')
      await scene('units')
      for (const x of [1, 0]) {
        await hit('defaultUnit:' + x)
        assert.match(await page.$eval('[data-a="defaultUnit:' + x + '"]', (e) => e.innerText), /По умолчанию/)
      }
      for (const [state, first] of [
        ['sortT', 'name'],
        ['journalSort', 'date'],
      ]) {
        await scene(state)
        const order = () => page.$$eval('.sortField', (els) => els.map((x) => x.dataset.key))
        assert.equal((await order())[0], first)
        await hit('priority:' + first)
        console.log(state, (await order()).slice(0, 2))
        assert.equal((await order())[1], first)
        await page.focus('[data-a="priority:' + first + '"]')
        await page.keyboard.press('ArrowUp')
        assert.equal((await order())[0], first)
      }
      await scene('qGoods')
      const q = () => page.$eval('dialog input[name=q]', (e) => e.value)
      await hit('upCount:q')
      assert.equal(await q(), '2')
      await hit('downCount:q')
      assert.equal(await q(), '1')
      await hit('downCount:q')
      assert.equal(await q(), '1')
      console.log(width, '11-14 unit, sort and quantity')
      for (const [state, attr] of [
        ['invoiceTop', 'align'],
        ['invoiceQty', 'cAlign'],
      ]) {
        await scene(state)
        for (const pos of ['left', 'center']) {
          const k = 'pfStyle:' + attr + ':' + pos
          await hit(k)
          assert.ok(await on(k))
        }
      }
      const upload = async (file) => {
        const [chooser] = await Promise.all([page.waitForFileChooser(), hit('pfImport')])
        await chooser.accept([path.join(out, 'analysis', file + '.pf')])
        await page.waitForSelector('.pfForm input[name=name]', { timeout: 5000 })
        await settle()
      }
      await scene('afterInvoice')
      await upload('invoice')
      await shot('imported')
      await hit('pfSave')
      const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))
      const docs = (await data()).printForms,
        form = docs.at(-1)
      console.log(
        width,
        'imported',
        docs.length,
        form.name,
        form.head.length,
        form.body.length,
        form.foot.length,
      )
      assert.deepEqual([form.head.length, form.body.length, form.foot.length], [6, 6, 5])
      assert.ok(form.saleOnly)
      await hit('pfOpen:' + (docs.length - 1))
      await hit('pfView:' + (docs.length - 1))
      await page.waitForSelector('#pfPreview table', { timeout: 4400 })
      await settle()
      await shot('importedInvoice')
      await scene('afterInvoice')
      await upload('label')
      await hit('pfSave')
      assert.ok(await page.$('.pfForm'))
      assert.match(await text(), /Добавьте поле/)
      const client = await page.createCDPSession()
      const folder = fs.mkdtempSync(path.join(out, 'print-test-'))
      await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder })
      await scene('invoiceMenu')
      await hit('pfDownload:0')
      for (let i = 0; i < 80 && !fs.readdirSync(folder).some((n) => n.endsWith('.json')); i++)
        await new Promise((r) => setTimeout(r, 80))
      const filename = fs.readdirSync(folder).find((n) => n.endsWith('.json'))
      assert.ok(filename)
      const template = JSON.parse(fs.readFileSync(path.join(folder, filename), 'utf8'))
      assert.equal(template.form.name, docs[0].name)
      assert.equal(template.version, 1)
      await scene('invoiceOpen')
      await hit('pfSaveDoc:0')
      for (let i = 0; i < 60 && !fs.readdirSync(folder).some((n) => n.endsWith('.html')); i++)
        await new Promise((r) => setTimeout(r, 80))
      const download = fs.readdirSync(folder).find((n) => n.endsWith('.html'))
      assert.ok(download)
      assert.match(fs.readFileSync(path.join(folder, download), 'utf8'), /class="pfSheet"/)
      await scene('invoicePdfReady')
      await hit('pfZoom')
      assert.ok(await page.$('#pfPreview.originalSize'))
      assert.equal(await page.$eval('#pfPreview .pfSheet', (e) => e.style.zoom), '1')
      await hit('pfZoom')
      assert.ok(!(await page.$('#pfPreview.originalSize')))
      console.log(width, 'template and zoom OK')
      // CDP формирует PDF один раз. Системное окно печати запускало вторую печать той же страницы.
      await page.evaluate(()=>{window.print=()=>{window.printRequested=true}})
      await hit('pfPrintReady')
      assert.equal(await page.evaluate(()=>window.printRequested),true)
      await page.waitForSelector('.printonly .pfSheet', { timeout: 3600 })
      await page.pdf({
        path: path.join(out, 'audit', 'report-' + width + '.pdf'),
        preferCSSPageSize: true,
        printBackground: true,
      })
      assert.deepEqual(errs, [])
      console.log(width, '15-19 import, alignment, saving, PDF OK')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
