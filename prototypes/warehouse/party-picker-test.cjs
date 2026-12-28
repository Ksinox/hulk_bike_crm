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
            pickContact: () => {},
            contactAction: (...args) => window.sent.push(args),
            exportFile: (name, data, type, share) => (window.last = { name, data, type, share }),
            batchFiles: (items, w, share) => (window.batch = { items: JSON.parse(items), w, share }),
          }
        })
      }
      const sample = structuredClone(initial)
      sample.parties[1] = { ...sample.parties[1], name: 'HB224', discount: 0 }
      sample.parties.push({ name: 'Скрытый', kind: 'Покупатель', hidden: true, discount: 50 })
      sample.parties.push({ name: 'Поставщик только для прихода', kind: 'Поставщик', discount: 0 })
      sample.settings.foldHeaders = false
      await use(sample)
      const val = (sel) => page.$eval(sel, (e) => e.value)
      const put = async (sel, s) => {
        await page.$eval(
          sel,
          (e, v) => {
            e.value = v
            e.dispatchEvent(new Event('input', { bubbles: true }))
          },
          s,
        )
        await settle()
      }
      const check = async (k) => {
        await shot('chooser-' + k)
        const spill = await page.evaluate(() =>
          [
            ...document.querySelectorAll(
              'main,.docPerson,.pickName,.pickValue,.launchHead,dialog[open],.contactLine,.docLayout,.footline',
            ),
          ]
            .filter((e) => e.scrollWidth - e.clientWidth > 1)
            .map((e) => e.className),
        )
        assert.deepEqual(spill, [], k)
      }
      const key = async (k) => {
        await page.keyboard.press(k)
        await settle()
      }
      const price = async () =>
        +(await page.$eval('#docAmount', (e) => e.textContent.replace(/[^0-9,]/g, '').replace(',', '.')))
      const submit = async () => {
        await page.click('[form=partyEdit]')
        await settle()
      }
      try {
        await hit('new:sale')
        await check('new')
        await put('main [name=note]', 'Оставить в документе')
        await hit('pickParty')
        await check('list')
        assert.doesNotMatch(await text(), /Скрытый|Поставщик только/)
        await page.type('#search', '224')
        await check('filter')
        await hit('reverseParty')
        assert.equal(await val('#search'), '224')
        await hit('partyActions:1')
        await check('menu')
        await hit('partyHistory:1')
        await hit('back')
        assert.equal(await val('#search'), '224')
        await hit('partyMenu')
        await check('options')
        await hit('shut')
        await hit('create:people')
        await put('#partyEdit [name=name]', 'hb224')
        await submit()
        assert.match(await text(), /с таким названием/)
        await put('#partyEdit [name=name]', 'HB232')
        assert.equal(await page.$('#duplicateParty'), null)
        await put('#partyEdit [name=discount]', '10')
        await check('filled')
        await submit()
        const index = (await data()).parties.findIndex((x) => x.name === 'HB232')
        assert.ok(index > 1)
        assert.equal(await val('main [name=party]'), String(index))
        assert.equal(await val('main [name=discount]'), '10')
        assert.equal(await val('main [name=note]'), 'Оставить в документе')
        await check('chosen')
        await hit('additems')
        await hit('line:0')
        await page.click('dialog [type=submit]')
        await settle()
        const selection = await page.$eval('main [data-a=editor]', el => getComputedStyle(el).userSelect)
        assert.equal(selection, 'none')
        await hit('editor')
        const before = await price()
        assert.ok(before > 0)
        await check('with-item')
        await hit('pickParty')
        await hit('partyActions:1')
        await hit('partyHistory:1')
        const first = await page.$eval('[data-a^="doc:"]', el => el.dataset.a)
        await hit(first)
        await hit('back')
        await hit('back')
        await hit('chooseParty:1')
        assert.equal(await val('main [name=discount]'), '0')
        assert.equal(Math.round((await price()) * 90) / 100, before)
        await hit('unpickParty')
        await check('remove')
        await hit('shut')
        assert.equal(await val('main [name=party]'), '1')
        await hit('unpickParty')
        await hit('clearParty')
        assert.equal(await val('main [name=party]'), '-1')
        await hit('verify')
        assert.equal(
          await page.$eval('main [data-a=pickParty]', (e) => e.getAttribute('aria-invalid')),
          'true',
        )
        await key('Enter')
        await page.focus('#search')
        await page.keyboard.type('232')
        await page.focus('[data-a="chooseParty:' + index + '"]')
        await key('Enter')
        assert.equal(await price(), before)
        await hit('payall')
        await hit('verify')
        await hit('post')
        const posted = (await data()).docs[0]
        assert.equal(posted.party, index)
        assert.equal(posted.discount, 10)
        assert.equal(posted.total, before)
        assert.equal(posted.paid, before)
        assert.equal(posted.note, 'Оставить в документе')
        await scene('home')
        await hit('new:inc')
        await hit('pickParty')
        await check('vendors')
        assert.doesNotMatch(await text(), /HB232|HB224/)
        await hit('partyMenu')
        await hit('importContact')
        await page.evaluate(() => window.stockContact('Vendor232', '+79990001122'))
        assert.equal(await val('#partyEdit [name=name]'), 'Vendor232')
        assert.equal(await page.$('#partyEdit [name=discount]'), null)
        await submit()
        await check('inc')
        assert.match(await text(), /Vendor232/)
        await hit('pickParty')
        await hit('back')
        assert.match(await text(), /Vendor232/)
        await scene('home', 0)
        assert.equal(await page.$('[data-a="new:sale"]'), null)
        assert.deepEqual(errs, [])
        console.log(
          width,
          'выбор, фильтр, вложенный журнал, контакт, скидка, пересчёт, подтверждение, запись OK',
        )
      } catch (err) {
        await shot('chooser-failed')
        console.log(errs, (await text()).slice(-400))
        throw err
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
