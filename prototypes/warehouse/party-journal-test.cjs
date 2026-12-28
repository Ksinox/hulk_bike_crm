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
            contactAction: (...args) => window.sent.push(args),
            exportFile: (name, data, type, share) => (window.last = { name, data, type, share }),
            batchFiles: (items, w, share) => (window.batch = { items: JSON.parse(items), w, share }),
          }
        })
      }
      const sample = structuredClone(initial)
      sample.parties[1] = {
        ...sample.parties[1],
        name: 'HB224',
        tel: '8 (999) 000-00-01',
        email: 'qa@example.invalid',
      }
      const sale = sample.docs.find((d) => d.k === 'sale')
      const op = (id, k, total, paid, props = {}) => ({
        ...sale,
        id,
        k,
        party: 1,
        total,
        paid,
        time: '12:' + id,
        lines: [{ ...sale.lines[0], q: 1, price: total }],
        ...props,
      })
      sample.docs = [
        op(11, 'sale', 1200, 450),
        op(12, 'back', 300, 140),
        op(13, 'quote', 8700, 0),
        op(14, 'sale', 850, 0, { cancel: true }),
        op(15, 'sale', 2000, 1100, { wh: 1 }),
        op(16, 'sale', 1500, 600, { removed: true }),
        op(17, 'inc', 5500, 700, { party: 0 }),
        op(18, 'vendor', 1000, 200, { party: 0 }),
        op(19, 'sale', 200, 40, { party: 2 }),
      ]
      await use(sample)
      const clean = async () =>
        await page.evaluate(() =>
          [
            ...document.querySelectorAll(
              'main,.launchHead,dialog[open],.partyBalance,.partyDocName,.line, #partyEdit,.contactChannels:popover-open',
            ),
          ]
            .filter((x) => x.scrollWidth > x.clientWidth + 1)
            .map((x) => x.className),
        )
      const check = async (name) => {
        await shot('party-' + name)
        assert.deepEqual(await clean(), [], name)
      }
      const ledger = () =>
        page.$$eval('.partyBalance b', (els) => els.map((el) => el.innerText.replace(/[^\d,-]/g, '')))
      const submit = async () => {
        await page.click('button[form=partyEdit]')
        await settle()
      }
      const put = async (name, value) =>
        page.$eval(
          '#partyEdit [name=' + name + ']',
          (x, v) => {
            x.value = v
            x.dispatchEvent(new Event('input', { bubbles: true }))
          },
          value,
        )
      await hit('buyers')
      await hit('changeContact:1')
      await check('editor')
      await hit('contactChannels')
      await check('WA')
      await hit('contactLink:business')
      await hit('contactChannels')
      await hit('contactLink:wa')
      await hit('contactLink:tel')
      await hit('contactLink:sms')
      await hit('contactLink:mailto')
      assert.deepEqual(await page.evaluate(() => window.sent), [
        ['business', '79990000001'],
        ['wa', '79990000001'],
        ['tel', '89990000001'],
        ['sms', '89990000001'],
        ['mailto', 'qa@example.invalid'],
      ])
      await put('tel', '123#')
      await hit('contactChannels')
      await hit('contactLink:wa')
      assert.match(await text(), /Проверьте номер/)
      assert.equal(await page.evaluate(() => window.sent.length), 5)
      await put('tel', '+7 999 000 00 01')
      await put('name', 'Несохранённое')
      await page.focus('[data-a=partyHistory]')
      await page.keyboard.press('Enter')
      await settle()
      await check('history')
      assert.deepEqual(await ledger(), ['900', '310', '590'])
      await hit('partyDocMenu')
      await check('orders')
      await hit('partyOrders')
      assert.equal(await page.$('[data-a="doc:13"]'), null)
      assert.deepEqual(await ledger(), ['900', '310', '590'])
      await hit('doc:11')
      await hit('back')
      await hit('locations')
      await hit('wh:-1')
      assert.deepEqual(await ledger(), ['2900', '1410', '1490'])
      await hit('locations')
      await hit('wh:0')
      await hit('partyExcel')
      await check('actions')
      await hit('partyPreviewFile')
      await check('preview')
      await hit('partySave')
      await page.waitForFunction(() => window.last !== undefined)
      const exported = await page.evaluate(() => window.last)
      assert.equal(exported.name, 'Документы контрагента.xlsx')
      assert.equal(exported.share, false)
      fs.writeFileSync(
        path.join(out, 'audit', 'party-export-' + width + '.xlsx'),
        Buffer.from(exported.data, 'base64'),
      )
      const read = require(require.resolve('read-excel-file/node', { paths: [out] }))
      const [header, ...items] = await read(Buffer.from(exported.data, 'base64'))
      assert.deepEqual(header, [
        'Тип',
        'Состояние',
        'Контрагент',
        '№',
        'Дата',
        'Примечание',
        'Склад',
        'Кол-во',
        'Статус',
        'Сумма',
        'Оплачен',
      ])
      for (const line of items) {
        assert.ok(line[4] instanceof Date && Number.isFinite(line[4].getTime()))
        assert.deepEqual(line.slice(5, 7), [null, 'Основной склад'])
      }
      assert.deepEqual(
        items.map((row) => [...row.slice(0, 4), ...row.slice(7)]),
        [
          ['Расход', 'Отменён', 'HB224', '000014', -1, 'Документы', 850, 0],
          ['Возврат от покупателя', 'Частично оплачен', 'HB224', '000012', 1, 'Документы', 300, 140],
          ['Расход', 'Частично оплачен', 'HB224', '000011', -1, 'Документы', 1200, 450],
        ],
      )
      await hit('partyExcel')
      await hit('partyShare')
      await page.waitForFunction(() => window.batch !== undefined)
      assert.equal(await page.evaluate(() => window.batch.share && window.batch.items[0].name), exported.name)
      await hit('back')
      assert.equal(await page.$eval('#partyEdit [name=name]', (e) => e.value), 'Несохранённое')
      assert.equal((await data()).parties[1].name, 'HB224')
      await submit()
      assert.equal((await data()).parties[1].name, 'Несохранённое')
      assert.equal((await data()).parties.length, initial.parties.length)
      await hit('partyActions:1')
      await check('quick')
      await hit('partyHistory:1')
      assert.deepEqual(await ledger(), ['900', '310', '590'])
      await hit('back')
      await hit('create:people')
      await hit('partyHistory')
      assert.deepEqual(await ledger(), ['0', '0', '0'])
      await check('empty')
      await hit('back')
      await hit('shut')
      await scene('home')
      await hit('suppliers')
      await hit('changeContact:0')
      await hit('partyHistory')
      assert.deepEqual(await ledger(), ['4500', '500', '4000'])
      assert.match(await text(), /Мы должны/)
      await check('vendor')
      await use(sample, 1)
      await hit('suppliers')
      await hit('changeContact:0')
      await hit('partyHistory')
      assert.equal(await page.$('.partyBalance,[data-a=partyExcel]'), null)
      assert.doesNotMatch(await text(), /₽/)
      await use(sample, 0)
      assert.equal(await page.$('[data-a=buyers],[data-a=suppliers]'), null)
      assert.deepEqual(errs, [])
      console.log(width, 'журнал, возвраты, заказ, ветка, черновик, связь, Excel, права OK')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
