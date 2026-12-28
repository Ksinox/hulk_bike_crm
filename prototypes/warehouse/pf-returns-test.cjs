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

      const upload = async (file) => {
        const [picker] = await Promise.all([page.waitForFileChooser(), hit('pfImport')])
        await picker.accept([file])
      }
      await scene('home')
      await hit('docs')
      let initial
      for (const [k, id, tpl, n, src, alias] of [
        ['back', 5, 7, 123, 'buyer171b', 'Покупатель'],
        ['vendor', 6, 8, 127, 'vendor171', 'Поставщик'],
      ]) {
        await scene('home')
        await hit('docs')
        await hit('operations')
        await hit('new:' + k)
        await hit('editMenu')
        await hit('draftForms')
        await hit('pfTab:1')
        assert(!(await page.$('[data-a="pfGet:' + (15 - tpl) + '"]')))
        assert(!(await page.$('[data-a="pfGet:3"]')))
        await hit('pfGet:' + tpl)
        initial ??= await data()
        const pos = (await data()).printForms.length - 1
        await hit('pfOpen:' + pos)
        assert(await page.$('.pfForm'))
        assert(
          (await page.$eval('[data-a="pfLine:head:0"]', (e) => e.innerText)).includes(
            k === 'back' ? 'Возврат от покупателя' : 'Возврат поставщику',
          ),
        )
        assert.equal(await page.$('[data-a="pfLine:head:2"] small'), null)
        await hit('pfSave')
        const exportPF = async (index, name) => {
          await hit('pfMore:' + index)
          await hit('pfExternal:' + index)
          await page.$eval('[name=pfExportName]', (e) => e.select())
          await page.keyboard.type(name)
          if (width === 1280) await page.keyboard.press('Enter')
          else await hit('pfWrite')
          const filename = path.join(folder, name + '.pf')
          for (let j = 0; j < 90 && !fs.existsSync(filename); j++) await new Promise((r) => setTimeout(r, 90))
          const read = JSON.parse(fs.readFileSync(filename))
          if (width === 390) fs.copyFileSync(filename, path.join(out, 'audit', name + '.pf'))
          assert.equal(read.docType, id)
          await hit('shut')
          return read
        }
        const file = await exportPF(pos, 'HB-' + k + '-171')
        const ids = file.headerValues.map((x) => x.valueId)
        assert(ids.includes(k === 'back' ? 'viSourceStore' : 'viDestStore'))
        assert(ids.includes(k === 'back' ? 'viCustomerName' : 'viProviderName'))
        await upload(path.join(out, 'analysis', src + '.pf'))
        await page.waitForSelector('.pfForm input[name=name]', { timeout: 3000 }).catch(async () => {
          throw Error((await text()).slice(-250))
        })
        await hit('pfLine:body:-1')
        await page.select('main [name=key]', 'name')
        await hit('pfKeep')
        await hit('pfSave')
        assert.equal((await data()).printForms[pos + 1][k + 'Only'], true)
        const copy = await exportPF(pos + 1, 'Copy-' + k)
        const orig = JSON.parse(fs.readFileSync(path.join(out, 'analysis', src + '.pf')))
        assert.deepEqual(
          copy.headerValues.map((x) => x.valueId),
          orig.headerValues.map((x) => x.valueId),
        )
        await upload(path.join(out, 'analysis', k === 'back' ? 'vendor171.pf' : 'buyer171.pf'))
        await page.waitForFunction(() => document.body.innerText.includes('Эта форма предназначена'), {
          timeout: 2500,
        })
        assert.equal((await data()).printForms.length, pos + 2)
        await scene('home')
        await hit('docs')
        await hit('doc:' + n)
        await hit('return')
        await hit('line:0')
        await submit()
        await hit('back')
        await hit('editMenu')
        await hit('draftPrint')
        await shot('return-' + k + '-list')
        assert(!(await text()).includes(k === 'back' ? 'HB-Vendor171' : 'HB-Buyer171'))
        await hit('pfOpen:' + pos)
        await hit('pfView:' + pos)
        const result = await page.$eval('#pfPreview', (e) => e.innerText)
        assert(result.includes('Сумма возврата'), result)
        assert(result.includes(k === 'back' ? 'Возврат от покупателя' : 'Возврат поставщику'), result)
        assert(result.includes(alias), result)
        assert(result.includes(k === 'back' ? '370' : '220'), result)
        assert(result.includes('Черновик'))
        await shot('return-' + k + '-print')
        assert.deepEqual((await data()).items, initial.items)
        assert.deepEqual((await data()).docs, initial.docs)
        console.log(width, k, 'OK')
      }
      assert.deepEqual(errs, [])
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
