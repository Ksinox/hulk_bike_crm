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

      async function tap(selector) {
        const el = await page.$(selector)
        assert.ok(el, selector)
        await el.evaluate((x) => x.scrollIntoView({ block: 'center', behavior: 'instant' }))
        if (width < 500) await el.tap()
        else {
          await el.focus()
          await page.keyboard.press(selector.startsWith('[name=') ? 'Space' : 'Enter')
        }
        await settle()
      }
      async function audit(id) {
        const bad = await page.evaluate(() =>
          [
            document.documentElement,
            ...document.querySelectorAll(
              'dialog[open],main .body, .kitNode,.ratePick, .fieldOrder, .ratePath',
            ),
          ]
            .filter((e) => e.scrollWidth - e.clientWidth > 2)
            .map((e) => [e.className, e.scrollWidth, e.clientWidth]),
        )
        assert.deepEqual(bad, [], id + JSON.stringify(bad))
        await shot('seven-' + id)
      }
      await scene('kitSteps')
      await audit('kitSteps')
      await hit('kitTree')
      await audit('kitTree')
      await tap('[data-branch]')
      assert.equal(await page.$eval('[data-branch]', (x) => x.nextElementSibling.hidden), true)
      await tap('[data-branch]')
      assert.equal(await page.$eval('[data-branch]', (x) => x.nextElementSibling.hidden), false)
      await scene('ownDocField')
      await page.type('dialog [name=name]', 'Серия')
      await audit('docRules')
      await tap('.moreDocKinds')
      await tap('[name=doc_kit]')
      await submit()
      const field = (await data()).columns.at(-1)
      assert.deepEqual(field.docs, ['inc', 'sale', 'kit'])
      await hit('column:' + field.id)
      await hit('askArchive:' + field.id)
      await hit('archiveField:' + field.id)
      assert.equal((await data()).columns.at(-1).archived, true)
      await hit('archivedFields:docs')
      await hit('restoreField:' + field.id)
      assert.equal((await data()).columns.at(-1).archived, false)
      await scene('fieldTemplates')
      await audit('templates')
      await tap('[name=show_expiry]')
      assert.equal((await data()).settings.show_expiry, false)
      await hit('presetField:1')
      await submit()
      assert.deepEqual((await data()).columns.at(-1).options, ['S', 'M', 'L', 'XL'])
      await hit('presetField:2')
      await submit()
      assert.equal((await data()).columns.at(-1).name, 'Бренд')
      await hit('presetField:0')
      assert.equal(await page.$eval('[name=name]', (e) => e.value), 'Цвет')
      await hit('shut')
      await scene('optionColor')
      await audit('optionColor')
      await tap('[data-swatch="#DF6334"]')
      await audit('listValues')
      await submit()
      assert.equal((await data()).columns.at(-1).options.length, 3)
      await scene('priceset')
      await page.type('dialog [name=name]', 'Опт')
      await page.$eval('[name=cut]', (el) => {
        el.value = '10'
        el.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await submit()
      await hit('addprice')
      await page.type('dialog [name=name]', 'Мастерская')
      await tap('[data-source="-1"]')
      assert.equal(await page.$eval('[name=cut]', (x) => x.disabled), true)
      await tap('[data-source="1"]')
      await audit('priceSource')
      await submit()
      const { rates } = await data()
      assert.equal(rates[0].values[0], 333)
      assert.deepEqual(rates[0].values, rates[1].values)
      await audit('rateDesk')
      await hit('rateGroup')
      const pick = await page.$('dialog [data-a^="rateFolder:"]:not([data-a="rateFolder:-1"])')
      await pick.click()
      await settle()
      await audit('rateSub')
      await hit('rateFolder:-1')
      assert.deepEqual(errs, [])
      console.log(width, 'OK tree, columns, archive, recovery, copy, rates, group')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
