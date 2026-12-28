const assert = require('node:assert/strict'),
  path = require('node:path'),
  fs = require('node:fs'),
  { pathToFileURL } = require('node:url')
const out = path.resolve(process.argv[2]),
  xls = require(path.join(out, 'node_modules/write-excel-file/node'))
const table = path.join(out, 'audit/LearnWarehouse164.xlsx')
;(async () => {
  const b = await require('puppeteer-core').launch({ executablePath: process.env.CHROME_BIN, headless: true })
  const source = [
    [
      'Наименование товара',
      'Штрихкод',
      'Количество',
      ...Array.from({ length: 9 }, (_, i) => 'Изображение' + (i ? ' ' + (i + 1) : '')),
    ],
    ['Подшипник 164', '4601111102222', 2, ...Array(9).fill('')],
  ]
  const file = path.join(out, 'audit', 'WarehousePhotos.xlsx')
  const content = fs.readFileSync(path.resolve(__dirname, '../../apps/web/src/assets/hulk-logo.png'))
  await xls(
    source.map((r) => r.map((value) => ({ value, type: typeof value === 'number' ? Number : String }))),
    {
      images: Array.from({ length: 9 }, (_, i) => ({
        content,
        contentType: 'image/png',
        dpi: 96,
        anchor: { row: 2, column: i + 4 },
        width: 40,
        height: 40,
      })),
      filePath: file,
    },
  )
  try {
    for (const width of [390, 320, 1280]) {
      const ctx = await b.createBrowserContext(),
        p = await ctx.newPage(),
        errors = []
      p.on('pageerror', (e) => {
        errors.push(e.message)
        console.error(e.message)
      })
      p.setDefaultTimeout(4500)
      await p.setViewport({ width, height: width === 320 ? 596 : 816, hasTouch: width < 500 })
      await p.goto(pathToFileURL(path.join(out, 'Терминал.html')).href)
      const scene = (k, r = 2) => p.evaluate((k, r) => window.demo(k, r), k, r)
      const hit = async (a) => {
        const s = '[data-a="' + a + '"]'
        try {
          await p.waitForSelector(s, { visible: true })
          await p[width < 500 ? 'tap' : 'click'](s)
        } catch (e) {
          console.error(a, await p.evaluate(() => document.body.innerText.slice(-450)))
          throw e
        }
      }
      const shot = async (n) => {
        await new Promise((r) => setTimeout(r, 160))
        await p.screenshot({ path: path.join(out, 'audit', 'excel-' + width + '-' + n + '.png') })
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      const upload = async (file) => {
        await (await p.$('#xlsx')).uploadFile(file)
        await p.waitForSelector('.xlGrid')
      }
      const data = () => p.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))

      const folder = fs.mkdtempSync(path.join(out, 'xls-images-'))
      const c = await p.createCDPSession()
      await c.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder })
      await scene('files')
      await hit('xlOpen:goods')
      await upload(file)
      await p.$eval('.xlGrid', (e) => (e.scrollLeft = e.scrollWidth))
      await shot('photos')
      assert.equal((await p.$$('.xlGrid img')).length, 9)
      await hit('import')
      const last = (await data()).items.at(-1)
      assert.equal(last.name, 'Подшипник 164')
      assert.equal(last.gallery.length, 8)
      assert.equal(last.stock[0], 0)
      await scene('files')
      await hit('xlConfig')
      await hit('xlImageSize')
      await shot('size')
      const num = 'dialog [name=size]'
      await p.focus(num)
      await p.keyboard.down('Control')
      await p.keyboard.press('a')
      await p.keyboard.up('Control')
      await p.keyboard.type('160')
      await p.keyboard.press('Enter')
      assert.equal((await data()).settings.xlImageSize, 160)
      for (const i of [1, 2, 9]) {
        await hit('xlField:picture' + i)
        await hit('xlBind:picture' + i + ':' + (i + 2))
      }
      await scene('files')
      await hit('export:items')
      for (let j = 0; j < 80 && !fs.readdirSync(folder).some((n) => n.endsWith('.xlsx')); j++)
        await new Promise((r) => setTimeout(r, 110))
      const name = fs.readdirSync(folder).find((n) => n.endsWith('.xlsx'))
      if (!name) throw Error(await p.evaluate(() => document.body.innerText))
      await hit('xlOpen:goods')
      await upload(path.join(folder, name))
      assert.equal((await p.$$('.xlGrid img')).length, 3)
      await shot('photos-back')
      assert.deepEqual(errors, [])
      console.log(width, '9 imported, 3 selected, 3 read back')
      await ctx.close()
    }
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
