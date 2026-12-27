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
      await scene('incomingPF')
      await hit('pfEdit:0')
      await page.$eval('.pfForm [name=name]', (e) => {
        e.value = 'HB Receipt'
        e.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await hit('pfSave')
      await hit('pfMore:0')
      await hit('pfExternal:0')
      await shot('pfIncoming')
      await hit('pfWrite')
      const filename = path.join(folder, 'HB Receipt.pf')
      for (let j = 0; j < 90 && !fs.existsSync(filename); j++) await new Promise((r) => setTimeout(r, 90))
      const src = JSON.parse(fs.readFileSync(filename))
      assert.equal(src.docType, 1)
      if (width === 390) fs.copyFileSync(filename, path.join(out, 'audit', 'HB-Receipt.pf'))
      await hit('shut')
      const choose = async (n) => {
        const [ch] = await Promise.all([page.waitForFileChooser(), hit('pfImport')])
        await ch.accept([n])
      }
      await choose(filename)
      await page.waitForSelector('.pfForm input[name=name]', { timeout: 3600 }).catch(async () => {
        throw Error((await text()).slice(-195))
      })
      await hit('pfSave')
      const i = (await data()).printForms.length - 1
      assert.equal((await data()).printForms[i].incOnly, true)
      await hit('pfOpen:' + i)
      await hit('pfView:' + i)
      await page.waitForSelector('#pfPreview .pfSheet', { timeout: 3600 })
      await shot('pfReceipt')
      await scene('afterInvoice')
      await choose(filename)
      await page.waitForFunction(() => document.body.innerText.includes('для прихода'), { timeout: 3000 })
      await scene('ownProductField')
      await page.type('dialog [name=name]', 'Цвет')
      await page.select('dialog [name=kind]', 'Список значений')
      const add = async (v) => {
        await page.click('#addOption')
        await page.keyboard.type(v)
      }
      await add('Лайм, 01')
      await add('Сталь')
      await add('Сталь')
      await submit()
      await shot('duplicateValues')
      assert.match(await text(), /повторяющиеся/)
      await page.click('#fieldOptions .fieldOrder:last-child .icbtn')
      await page.focus('#fieldOptions .fieldOrder:last-child .plGrip')
      await page.keyboard.press('Home')
      await shot('newOptions')
      await submit()
      const fields = async () => (await data()).columns.filter((c) => c.scope === 'goods')
      assert.deepEqual((await fields()).at(-1).options, ['Сталь', 'Лайм, 01'])
      await hit('column:goods')
      await page.type('dialog [name=name]', 'Серия')
      await submit()
      await page.focus('#fieldOrder .fieldOrder:last-child .plGrip')
      await page.keyboard.press('Home')
      assert.equal((await fields())[0].name, 'Серия')
      await shot('orderedFields')
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      assert.deepEqual(errs, [])
      console.log(width, 'Приход PF, запрет подмены вида документа, дубли, порядок полей и вариантов OK')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
