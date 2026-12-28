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
            if (width < 500) {
              await page.evaluate(() => {
                window.tapped = false
                window.addEventListener('click', () => (window.tapped = true), { capture: true, once: true })
              })
              await el.tap()
              await page.waitForFunction(() => window.tapped, { timeout: 3500 })
            } else await el.click()
            await settle()
            return
          }
        }
        throw Error('missing ' + k + ' ' + (await text()).slice(-180))
      }
      const text = () => page.evaluate(() => document.body.innerText)
      const shot = (n) => page.screenshot({ path: path.join(out, 'audit', n + '-' + width + '.png') })
      const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))
      await scene('home')
      await hit('buyers')
      await hit('reverseParty')
      const initial = await data()
      const use = async (db, r = 2) => {
        await page.evaluate((d) => localStorage.setItem('hb-stock-model-v1', JSON.stringify(d)), db)
        await page.reload()
        await scene('home', r)
        await page.evaluate(() => {
          window.sent = []
          window.WarehousePreview = {
            pickContact: () => {},
            contactAction: (...args) => window.sent.push(args),
            exportFile: (name, data, type, share) => (window.last = { name, data, type, share }),
            batchFiles: (items, w, share) => (window.batch = { items: JSON.parse(items), w, share }),
          }
        })
      }
      const sample = structuredClone(initial)
      sample.settings.canFiles = true
      const book = path.join(out, 'analysis', '243-buyers.xlsx')
      const multi = path.join(out, 'audit', 'preview-multi-' + width + '.xlsx')
      const csv = path.join(out, 'audit', 'preview-pipe-' + width + '.csv')
      const goods = path.join(out, 'audit', 'preview-items-' + width + '.xlsx')
      const xls = require(require.resolve('write-excel-file/node', { paths: [out] }))
      const write = (file, rows) =>
        xls(
          rows.map((r) => r.map((value) => ({ value, type: typeof value === 'number' ? Number : String }))),
          { filePath: file },
        )
      await write(multi, [
        ['Наименование', 'Телефон', 'Скидка(%)'],
        ...Array.from({ length: 120 }, (_, i) => [
          'HB' + (i % 2 ? 232 : 224),
          '0000' + (i + 1),
          i % 2 ? 10 : 0,
        ]),
      ])
      await write(goods, [
        ['Наименование', 'Штрихкод', 'Количество'],
        ...Array.from({ length: 105 }, (_, i) => ['Фильтр ' + i, '00473' + i, 1]),
      ])
      fs.writeFileSync(csv, 'Наименование|Телефон|Скидка(%)\r\n"Сервис | ООО"|00111|7,5')
      const pick = async (action, file, wait) => {
        const [picker] = await Promise.all([page.waitForFileChooser(), hit(action)])
        await picker.accept([file])
        await page.waitForSelector(wait, { timeout: 10000 })
        await settle()
      }
      const check = async (k) => {
        await shot('preview-' + k)
        assert.ok(
          await page.evaluate(() =>
            [
              ...document.querySelectorAll(
                'main,main .body,dialog[open],dialog .stack,.xlSkip,.previewPages,.importPreference',
              ),
            ].every((e) => e.scrollWidth <= e.clientWidth + 1),
          ),
        )
      }
      const toggle = async () => {
        await page.$eval('[data-import-pref]', (x) => x.scrollIntoView({ block: 'center' }))
        if (width === 1280) {
          await page.focus('[data-import-pref]')
          await page.keyboard.press('Space')
        } else await page.tap('[data-import-pref]')
        await settle()
      }
      try {
        await use(sample)
        await hit('buyers')
        await hit('partyMenu')
        await pick('importPeople', multi, '[data-a=addressMore]')
        await check('long')
        assert.match(await text(), /Повторов в файле · 118/)
        assert.ok(
          await page.$eval('[data-a=addressApply]', (x) => x.getBoundingClientRect().bottom <= innerHeight),
        )
        await hit('addressMore')
        assert.match(await text(), /51–100 из 121/)
        await hit('addressMore')
        assert.match(await text(), /101–121 из 121/)
        assert.equal(await page.$eval('.xlGrid tbody tr:last-child th', (el) => el.innerText), '121')
        await hit('addressEarlier')
        await hit('addressColumn:1')
        await hit('shut')
        assert.match(await text(), /51–100 из 121/)
        await toggle()
        assert.ok((await data()).settings.quickExcel2)
        await hit('shut')
        await page.reload()
        await scene('home')
        await hit('buyers')
        await hit('partyMenu')
        await hit('importPeople')
        await check('choice')
        assert.ok(
          await page.$eval('[data-a=addressPick]', (x) => x.getBoundingClientRect().bottom <= innerHeight),
        )
        await hit('addressKey:name')
        await hit('addressBind:1')
        assert.match(await text(), /занят/)
        await hit('shut')
        await pick('addressPick', book, '[data-a=addressReview]')
        await check('quick')
        await hit('addressReview')
        await check('expanded')
        await hit('addressApply')
        assert.equal((await data()).parties.at(-1).discount, 10)
        await hit('partyMenu')
        await hit('importPeople')
        await pick('addressPick', book, '[data-a=addressReview]')
        assert.ok(await page.$eval('[data-a=addressApply]', (el) => el.disabled))
        await hit('shut')
        await scene('files')
        await hit('xlOpen:inc')
        await check('question')
        await hit('xlSetup')
        await check('config')
        await page.keyboard.press('Escape')
        await page.waitForSelector('[data-a=xlBrowse]', { timeout: 4000 })
        await pick('xlBrowse', goods, '[data-a=xlReview]')
        await check('goods')
        assert.deepEqual((await data()).docs, sample.docs)
        await hit('xlReview')
        await hit('xlMore')
        await hit('xlMore')
        assert.match(await text(), /101–106 из 106/)
        await toggle()
        assert.equal((await data()).settings.quickExcel2, false)
        await scene('home')
        await hit('buyers')
        await hit('partyMenu')
        await pick('importPeople', csv, '[data-a=addressApply]')
        await check('pipe')
        await hit('addressDelimiter:0')
        await page.waitForSelector('[data-a=addressApply]')
        assert.ok(await page.$eval('[data-a=addressApply]', (x) => x.disabled))
        await hit('addressDelimiter:3')
        await page.waitForSelector('[data-a=addressApply]')
        await hit('addressApply')
        const p = (await data()).parties.at(-1)
        assert.equal(p.name, 'Сервис | ООО')
        assert.equal(p.discount, 7.5)
        assert.equal(p.tel, '00111')
        await scene('files')
        await hit('xlOpen:goods')
        await pick('xlBrowse', csv, '[data-a="xlDelimiter:3"]')
        await hit('xlDelimiter:0')
        await page.waitForSelector('[data-a="xlDelimiter:3"]')
        await hit('xlDelimiter:3')
        await page.waitForSelector('.xlGrid')
        await check('pipeGoods')
        assert.deepEqual((await data()).docs, sample.docs)
        assert.deepEqual(errs, [])
        console.log(width, 'ok')
      } catch (e) {
        await shot('preview-failed')
        console.error(errs, (await text()).slice(-400))
        throw e
      }
      await context.close()
    }
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
