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
      const read = require(require.resolve('read-excel-file/node', { paths: [out] }))
      const upload = async (f) => {
        await hit('partyMenu')
        const [picker] = await Promise.all([page.waitForFileChooser({ timeout: 5000 }), hit('importPeople')])
        await picker.accept([f])
        await page.waitForSelector('[data-a=addressApply]', { timeout: 8000 })
        await settle()
      }
      const check = async (k) => {
        await shot('contacts-' + k)
        assert.ok(
          await page.evaluate(() =>
            [...document.querySelectorAll('dialog[open],dialog .stack,dialog .xlSkip,dialog .line')].every(
              (e) => e.scrollWidth <= e.clientWidth + 1,
            ),
          ),
        )
      }
      const startExport = async () => {
        await hit('partyMenu')
        await hit('exportPeople')
      }
      const source = (kind) => path.join(out, 'analysis', '243-' + kind + '.xlsx')
      const blocked = () => page.$eval('[data-a=addressApply]', (e) => e.disabled)
      try {
        await use(sample)
        await hit('buyers')
        await upload(source('buyers'))
        await check('import')
        await hit('addressColumn:0')
        await check('assign')
        await hit('addressChoose:email')
        assert.match(await text(), /уже используется/)
        await hit('addressChoose:off')
        assert.ok(await blocked())
        await hit('addressColumn:0')
        await hit('addressChoose:name')
        await hit('addressPlus')
        assert.match(await text(), /Добавить · 1/)
        await hit('addressMinus')
        assert.match(await text(), /Добавить · 2/)
        await hit('addressApply')
        const saved = await data()
        assert.equal(saved.parties.length, sample.parties.length + 2)
        assert.equal(saved.parties.at(-1).name, 'HB232')
        assert.equal(saved.parties.at(-1).discount, 10)
        await upload(source('buyers'))
        assert.ok(await blocked())
        await check('duplicate')
        await hit('shut')
        await startExport()
        await check('columns')
        await hit('addressKey:tel')
        await check('letter')
        await hit('addressBind:1')
        assert.match(await text(), /уже занят/)
        await hit('addressBind:9')
        await hit('addressOptions')
        await hit('addressPreview')
        await check('preview')
        await hit('addressSave')
        await page.waitForFunction(() => !!window.last)
        const file = path.join(out, 'audit', 'contacts-export-' + width + '.xlsx')
        fs.writeFileSync(file, Buffer.from(await page.evaluate(() => window.last.data), 'base64'))
        const rows = await read(file)
        assert.equal(rows[0][9], 'Телефон')
        assert.equal(rows.find((r) => r[0] === 'HB232')[7], 10)
        await use(sample)
        await hit('buyers')
        await upload(file)
        await hit('addressApply')
        assert.equal((await data()).parties.find((p) => p.name === 'HB232').discount, 10)
        await scene('home')
        await hit('suppliers')
        await upload(source('suppliers'))
        await check('vendor')
        assert.ok(!(await blocked()))
        await hit('addressApply')
        assert.equal((await data()).parties.at(-1).kind, 'Поставщик')
        await startExport()
        assert.doesNotMatch(await text(), /Скидка\(%\)/)
        await hit('addressOptions')
        await hit('addressShare')
        await page.waitForFunction(() => !!window.batch)
        assert.ok(await page.evaluate(() => window.batch.share))
        const write = require(require.resolve('write-excel-file/node', { paths: [out] }))
        const extra = path.join(out, 'audit', 'contacts-export-legacy-' + width + '.xlsx')
        await write(
          [
            [
              ['Название', 'Тип', 'Телефон', 'Скидка(%)'],
              ['HB-M', 'Покупатель', '00123', '8,5'],
              ['hb-m', 'Покупатель', '002', '5'],
              ['HB-Bad', 'Покупатель', '', '101'],
              ['HB-O', 'Поставщик', '', ''],
            ],
            [
              ['Имя', 'Номер'],
              ['Новый', '005'],
            ],
          ].map((t) => t.map((r) => r.map((value) => ({ value, type: String })))),
          { sheets: ['Старый', 'Другой'], filePath: extra },
        )
        await scene('home')
        await hit('buyers')
        await upload(extra)
        assert.match(await text(), /Ошибок · 1/)
        assert.match(await text(), /Другой тип · 1/)
        await hit('addressSheet:1')
        await page.waitForSelector('[data-a=addressApply]')
        await hit('addressSheet:0')
        await page.waitForSelector('[data-a=addressApply]')
        await page.evaluate(() => {
          window.oldSetItem = Storage.prototype.setItem
          Storage.prototype.setItem = () => {
            throw new Error('test quota')
          }
        })
        await hit('addressApply')
        assert.match(await text(), /Не удалось сохранить записи/)
        assert.ok(!(await data()).parties.some((p) => p.name === 'HB-M'))
        await page.evaluate(() => (Storage.prototype.setItem = window.oldSetItem))
        await hit('addressApply')
        const legacy = (await data()).parties.at(-1)
        assert.equal(legacy.name, 'HB-M')
        assert.equal(legacy.tel, '00123')
        assert.equal(legacy.discount, 8.5)
        await use(sample, 1)
        await hit('buyers')
        await hit('partyMenu')
        if (!sample.settings.canFiles) assert.equal(await page.$('[data-a=importPeople]'), null)
        assert.deepEqual(errs, [])
        console.log(width, 'ok')
      } catch (e) {
        await shot('contacts-x-failed')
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
