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
      ['Название', 'Штрихкод', 'Количество'],
      ['Гайка М6', '4601111100111', 15],
      ['Болт М6', '4601111100128', 0],
    ],
    [['A', 'B', 'C']],
  ]
  await xls(
    source.map((items) =>
      items.map((r) => r.map((value) => ({ value, type: typeof value === 'number' ? Number : String }))),
    ),
    { sheets: ['Товары', 'Проверка'], filePath: table },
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
      await scene('home')
      await hit('catalog')
      await hit('terminalMenu')
      await hit('xlPick')
      await shot('choice')
      await hit('xlOpen:inc')
      const pick = p.waitForFileChooser()
      if (width > 500) {
        await p.focus('[data-a=xlBrowse]')
        await p.keyboard.press('Enter')
      } else await hit('xlBrowse')
      const changing = path.join(fs.mkdtempSync(path.join(process.env.TEMP || out, 'hulk-sheet-')), 'book.xlsx')
      fs.copyFileSync(table, changing)
      await (await pick).accept([changing])
      await p.waitForSelector('.xlGrid')
      assert.match(await p.evaluate(() => document.body.innerText), /2 поз. · 15 шт/)
      await shot('preview')
      fs.writeFileSync(changing, 'Файл заменён после открытия первого листа')
      await hit('xlSheet:1')
      await p.waitForSelector('.xlIssues')
      assert(await p.$eval('[data-a=import]', (b) => b.disabled))
      await hit('xlSheet:0')
      await hit('xlColumn:0')
      await shot('column')
      await hit('xlChoose:0:code')
      assert.match(await p.$eval('dialog .error', (e) => e.innerText), /используется/)
      await hit('shut')
      await hit('xlMinus')
      assert(await p.$eval('[data-a=import]', (b) => b.disabled))
      await hit('xlPlus')
      await hit('import')
      const posted = await data()
      assert.equal(posted.items.at(-2).name, 'Гайка М6')
      assert.equal(posted.docs[0].opening, true)
      await shot('result')
      await hit('shut')
      await hit('terminalMenu')
      await hit('xlPick')
      await hit('xlOpen:inc')
      await upload(table)
      assert.match(await p.$eval('.xlIssues', (el) => el.innerText), /уже проведён/)
      await scene('home')
      await hit('docs')
      await hit('doc:' + posted.docs[0].id)
      assert.equal(posted.items.at(-2).stock[0], 15)
      assert.equal(posted.docs[0].total, 0)
      assert.equal(posted.docs[0].lines.length, 2)
      await hit('undo')
      await p.type('dialog [name=why]', 'QA')
      await p.click('dialog button[type=submit]')
      assert.equal((await data()).items.at(-2).stock[0], 0)
      await scene('files')
      await hit('xlConfig')
      await shot('config')
      await hit('xlField:sku')
      await hit('xlBind:sku:0')
      assert.match(await p.$eval('dialog .error', (e) => e.innerText), /занят/)
      await hit('xlBind:sku:3')
      assert.equal((await data()).settings.excelMap[3], 'sku')
      await scene('inc')
      await hit('editMenu')
      await hit('xlOpen:inc')
      const csv = path.join(out, 'audit/test-' + width + '.csv')
      fs.writeFileSync(csv, 'Товар;Штрихкод;Количество;Артикул\r\n"Свеча; стандарт";1234567;3;NG-1')
      await upload(csv)
      await hit('import')
      await p.waitForSelector('[data-a="verify"]:not([hidden])')
      assert.equal((await data()).items.at(-1).name, 'Свеча; стандарт')
      assert.equal((await data()).items.at(-1).stock[0], 0)
      await hit('editMenu')
      await hit('xlOpen:inc')
      await upload(csv)
      assert.match(await p.$eval('.xlIssues', (el) => el.innerText), /уже добавлен/)
      await scene('home', 0)
      assert(!(await p.$('#xlsx')))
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
