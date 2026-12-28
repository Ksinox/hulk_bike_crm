const assert = require('node:assert/strict')
const path = require('node:path')
const out = path.resolve(process.argv[2])
;(async () => {
  const b = await require('puppeteer-core').launch({ executablePath: process.env.CHROME_BIN, headless: true })
  try {
    for (const width of [390, 320, 1280]) {
      const ctx = await b.createBrowserContext(),
        p = await ctx.newPage(),
        errors = []
      p.on('pageerror', (err) => errors.push(err.message))
      p.setDefaultTimeout(7500)
      await p.setViewport({ width, height: width === 320 ? 596 : 850, hasTouch: width < 500 })
      await p.goto(require('url').pathToFileURL(path.join(out, 'Терминал.html')).href)
      const hit = async (a) => {
        const selector = '[data-a="' + a + '"]'
        await p.waitForSelector(selector, { visible: true })
        await p.$eval(selector, (el) => el.scrollIntoView({ block: 'center' }))
        await p[width < 500 ? 'tap' : 'click'](selector)
      }
      const shot = async (n) => {
        await new Promise((r) => setTimeout(r, 200))
        await p.screenshot({ path: path.join(out, 'audit', 'gallery-' + n + '-' + width + '.png') })
        assert.equal(
          await p.evaluate(() =>
            [
              document.documentElement,
              ...document.querySelectorAll('dialog[open],.photoPick,.itemEdit'),
            ].every((el) => el.clientWidth >= el.scrollWidth - 1),
          ),
          true,
        )
      }
      const db = () => p.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))
      const file = path.resolve(__dirname, '../../apps/web/src/assets/hulk-logo.png')
      const upload = async (src = file) => {
        await (await p.$('#image')).uploadFile(src)
        await p.waitForSelector('dialog[open] .previewStock canvas')
      }
      await p.evaluate(() => window.demo('edit', 2))
      await p.evaluate(() => document.getElementById('image').click())
      assert.equal(await p.evaluate(() => document.activeElement.name), 'name')
      await p.type('[name=name]', 'Галерея')
      await upload()
      const rect = () =>
        p.$eval('.picCrop', (el) =>
          ['left', 'top', 'width', 'height'].map((k) => Math.round(parseFloat(el.style[k]) * 10) / 10),
        )
      const change = async (edge, key) => {
        await p.focus('[data-edge=' + edge + ']')
        await p.keyboard.press('Arrow' + key)
      }
      await change('nw', 'Right')
      await change('ne', 'Down')
      await change('sw', 'Up')
      await change('se', 'Left')
      await change('nw', 'Right')
      assert.deepEqual(await rect(), [5, 2.5, 92.5, 95])
      await hit('picGFlip')
      await p.keyboard.press('Escape')
      await hit('picGFlip')
      await hit('picGHorizontal')
      assert.deepEqual(await rect(), [2.5, 2.5, 92.5, 95])
      await hit('rotatePicture')
      assert.deepEqual(await rect(), [2.5, 2.5, 95, 92.5])
      await hit('picGFlip')
      await hit('picGVertical')
      assert.deepEqual(await rect(), [2.5, 5, 95, 92.5])
      await hit('picGReset')
      assert.deepEqual(await rect(), [0, 0, 100, 100])
      await hit('applyPicture')
      await upload(path.join(out, 'audit', 'learn-origExcelDoc.png'))
      await hit('picGFlip')
      await hit('picGHorizontal')
      await hit('squarePicture')
      await p.focus('.picCrop button')
      await p.keyboard.press('ArrowLeft')
      await p.keyboard.press('ArrowUp')
      await shot('crop')
      await hit('applyPicture')
      const count = () => p.$$eval('.picStrip button', (bs) => bs.length)
      assert.equal(await count(), 2)
      const current = () => p.$eval('.picFrame img', (el) => el.src)
      const second = await current()
      await p.$eval('.picFrame', (el) => el.scrollIntoView({ block: 'center' }))
      await shot('two')
      await hit('picGMain')
      assert.ok((await current()) !== second)
      await hit('picGSelect:0')
      assert.ok((await current()) === second)
      await p.keyboard.press('ArrowRight')
      assert.ok((await current()) !== second)
      await hit('picGZoom')
      await hit('picGEnlarge')
      await hit('picGLeft')
      await shot('zoom')
      await p.keyboard.press('Escape')
      await hit('savePart')
      await p.waitForSelector('.pictureCover')
      const product = (await db()).items.at(-1)
      assert.equal(product.photo === second, true)
      assert.equal(product.gallery.length, 1)
      await hit('picGView:' + product.id)
      await hit('picGRight')
      await hit('shut')
      await hit('edit:' + product.id)
      assert.equal(await count(), 2)
      await hit('picGRemove')
      await hit('picGDeleted')
      assert.equal(await count(), 1)
      await hit('back')
      assert.equal((await db()).items.at(-1).gallery.length, 1)
      await hit('edit:' + product.id)
      for (let i = 2; i < 9; i++) {
        await upload()
        await hit('applyPicture')
      }
      assert.equal(await count(), 9)
      await (await p.$('#image')).uploadFile(file)
      await p.waitForFunction(() => document.body.innerText.includes('до 9 фотографий'))
      await hit('picGSelect:8')
      await shot('nine')
      await p.evaluate(() => {
        window.galleryOriginal = Storage.prototype.setItem
        Storage.prototype.setItem = () => {
          throw new DOMException('Full', 'QuotaExceededError')
        }
      })
      await hit('savePart')
      await p.waitForFunction(() => document.body.innerText.includes('Не хватает места'))
      assert.equal((await db()).items.at(-1).gallery.length, 1)
      await p.evaluate(() => {
        Storage.prototype.setItem = window.galleryOriginal
      })
      await hit('savePart')
      assert.equal((await db()).items.at(-1).gallery.length, 8)
      assert.deepEqual(errors, [])
      console.log(width, 'OK')
      await ctx.close()
    }
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
