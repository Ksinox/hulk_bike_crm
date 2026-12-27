const assert = require('node:assert/strict')
const path = require('node:path')
const out = path.resolve(process.argv[2])
;(async () => {
  const b = await require('puppeteer-core').launch({ executablePath: process.env.CHROME_BIN, headless: true })
  try {
    for (const width of [390, 1280, 320]) {
      const ctx = await b.createBrowserContext()
      const p = await ctx.newPage(),
        errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      await p.setViewport({ width, height: width === 320 ? 640 : 850, hasTouch: width < 500 })
      await p.goto(require('url').pathToFileURL(path.join(out, 'Терминал.html')).href)
      const open = (k, r = 2) => p.evaluate((k, r) => window.demo(k, r), k, r)
      const hit = async (k) => {
        const sel = '[data-a="' + k + '"]'
        assert.ok(await p.$(sel), k)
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
      await open('home')
      await hit('setup')
      await hit('scanSettings')
      await shot('reader')
      await hit('scannerOption:mode')
      await shot('readerChoice')
      await hit('setScanner:mode:1')
      assert.ok((await text()).includes('Завершающий символ'))
      await shot('readerExternal')
      for (const [i, key] of ['Enter', 'Tab', 'Space'].entries()) {
        await hit('scannerOption:suffix')
        await hit('setScanner:suffix:' + i)
        assert.equal((await config()).suffix, i === 2 ? ' ' : key)
        await p.keyboard.press('Escape')
        await open('home', 0)
        await hit('scan')
        await p.waitForSelector('dialog [name=code]', { timeout: 1700 })
        await p.keyboard.type('CR7HSA')
        await p.keyboard.press(key)
        assert.ok(await p.$('#qty'), (await text()).slice(-230))
        await open('home')
        await hit('setup')
        await hit('scanSettings')
      }
      await hit('scannerOption:mode')
      await hit('setScanner:mode:2')
      await hit('scannerOption:quantity')
      await hit('setScanner:quantity:0')
      await hit('scannerOption:autoFlash')
      await hit('setScanner:autoFlash:0')
      assert.equal((await config()).autoFlash, true)
      assert.equal((await config()).auto2, true)
      await open('home', 0)
      await p.addScriptTag({ path: path.join(out, 'node_modules/jsbarcode/dist/JsBarcode.all.min.js') })
      await p.evaluate(() => {
        const c = document.createElement('canvas')
        JsBarcode(c, '4627102211058', {
          format: 'CODE128',
          width: 4,
          height: 190,
          displayValue: false,
          margin: 65,
        })
        const canvas = document.createElement('canvas')
        canvas.width = c.width
        canvas.height = c.height
        const ctx = canvas.getContext('2d')
        setInterval(() => ctx.drawImage(c, 0, 0), 100)
        Object.defineProperty(navigator, 'mediaDevices', {
          configurable: true,
          value: { getUserMedia: async () => (window.liveTest = canvas.captureStream(10)) },
        })
      })
      await hit('scan')
      await hit('camera')
      await p.waitForSelector('#qty', { timeout: 7500 })
      assert.match(await text(), /Свеча зажигания NGK/)
      assert.equal(await p.evaluate(() => window.liveTest.getTracks()[0].readyState), 'ended')
      await shot('readerResult')
      await open('home', 0)
      await p.evaluate(
        () =>
          (navigator.mediaDevices.getUserMedia = async () => {
            throw new Error('denied')
          }),
      )
      await hit('scan')
      await hit('camera')
      assert.match(await text(), /Камера недоступна/)
      assert.deepEqual(errors, [])
      await ctx.close()
      console.log('OK scanner', width)
    }
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
