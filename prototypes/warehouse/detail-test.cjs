const assert = require('node:assert/strict')
const path = require('node:path')
const out = path.resolve(process.argv[2])
;(async () => {
  const b = await require('puppeteer-core').launch({ executablePath: process.env.CHROME_BIN, headless: true })
  try {
    for (const width of [390, 1280, 320]) {
      const ctx = await b.createBrowserContext(),
        p = await ctx.newPage(),
        errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      await p.setViewport({ width, height: width === 320 ? 640 : 850, hasTouch: width < 500 })
      await p.goto(require('url').pathToFileURL(path.join(out, 'Терминал.html')).href, { timeout: 60000 })
      const open = (k, r = 2) => p.evaluate((k, r) => window.demo(k, r), k, r)
      const hit = async (k) => {
        const sel = ((await p.$('dialog[open]')) ? 'dialog ' : 'main ') + '[data-a="' + k + '"]'
        assert.ok(await p.$(sel), k + ' ' + (await text()).slice(-140))
        await p.$eval(sel, (b) => b.scrollIntoView({ block: 'center' }))
        if (width < 500) await p.tap(sel)
        else await p.click(sel)
      }
      const text = () => p.evaluate(() => document.body.innerText)
      const noOverflow = async () =>
        assert.equal(
          await p.evaluate(() =>
            [document.documentElement, ...document.querySelectorAll('dialog[open],.pad')].some(
              (x) => x.scrollWidth > x.clientWidth + 1,
            ),
          ),
          false,
        )
      const shot = async (n) => {
        await noOverflow()
        await p.screenshot({ path: path.join(out, 'audit', n + '-' + width + '.png') })
      }
      const config = () => p.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')).settings)
      const fill = async (sel, t) => {
        await p.$eval(sel, (x) => (x.value = ''))
        await p.type(sel, t)
      }
      const submit = () => p.click('dialog button[type=submit]')
      await open('docs')
      await hit('filterMenu')
      await shot('docType')
      await hit('group:sale')
      assert.ok((await text()).includes('Расход №000123'))
      assert.ok(!(await text()).includes('Приход №000122'))
      await open('kitStart')
      await fill('#kitFilter', 'CR7HSA')
      assert.equal(await p.$$eval('.kitPicker .line:not([hidden])', (els) => els.length), 1)
      await hit('composition:0')
      await hit('kitPick')
      await fill('#kitFilter', 'none000')
      assert.ok(await p.$('#kitEmpty:not([hidden])'))
      await fill('#kitFilter', '4627102211096')
      await shot('kitSearch')
      assert.equal(await p.$$eval('.kitPicker .line:not([hidden])', (els) => els.length), 1)
      await p.click('.kitPicker .line:not([hidden])')
      assert.ok(await p.$('[data-form=kitQuantity]'))
      await open('periodSettings')
      await shot('general')
      await p.click('[data-tog=periodActive]')
      await submit()
      assert.ok((await config()).closed)
      await p.click('[data-tog=periodActive]')
      assert.equal((await config()).closed, '')
      await hit('imageSize')
      await fill('dialog [name=size]', '80')
      await submit()
      assert.match(await text(), /Укажите от 128/)
      await fill('dialog [name=size]', '420')
      await submit()
      assert.equal((await config()).pictureSize, 420)
      await open('edit')
      await fill('main [name=name]', 'Тест фильтра')
      const file = await p.$('#image')
      await file.uploadFile(path.join(out, 'audit/general-' + width + '.png'))
      await p.waitForSelector('.previewStock canvas', { timeout: 5000 })
      const sizes = () => p.$eval('.previewStock canvas', (c) => [c.width, c.height])
      const original = await sizes()
      assert.equal(Math.max(...original), 420)
      await hit('rotatePicture')
      assert.deepEqual(await sizes(), original.reverse())
      await hit('squarePicture')
      const [x, y] = await sizes()
      assert.equal(x, y)
      await shot('photoAdjust')
      await hit('applyPicture')
      await p.waitForSelector('#photo img', { timeout: 8000 })
      await noOverflow()
      await hit('adjustPicture')
      await p.waitForSelector('dialog[open] .previewStock canvas',{timeout:8000})
      await p.keyboard.press('Escape')
      await p.waitForSelector('dialog:not([open])',{timeout:5000})
      assert.ok(await p.$('#photo img'))
      await hit('adjustPicture')
      await p.waitForSelector('dialog[open] .previewStock canvas',{timeout:8000})
      await hit('removePicture')
      assert.equal(await p.$('#photo img'), null)
      assert.equal(await p.$eval('main [name=name]', (e) => e.value), 'Тест фильтра')
      await open('scanneropts')
      await hit('scannerOption:mode')
      await hit('setScanner:mode:2')
      for (const k of ['industry', 'qr', 'matrix', 'retail']) await p.click('[data-tog=decode_' + k + ']')
      assert.equal(await p.$$eval('[data-tog^=decode_]:checked', (es) => es.length), 1)
      assert.deepEqual(errors, [])
      await ctx.close()
      console.log('OK nested controls', width)
    }
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
