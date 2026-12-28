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
      sample.parties.push(
        { name: 'HB243', kind: 'Покупатель', discount: 0 },
        { name: 'HB244', kind: 'Покупатель', discount: 10 },
      )
      const i = sample.parties.length - 2
      const swipe = async (idx) => {
        const el = await page.$('[data-person="' + idx + '"] .face .line')
        const { x, y, width: w, height: h } = await el.boundingBox()
        if (width < 500) {
          await page.touchscreen.touchStart(x + w - 30, y + h / 2)
          for (const d of [38, 83, 115, 130]) {
            await page.touchscreen.touchMove(x + w - 30 - d, y + h / 2)
            await new Promise((resolve) => setTimeout(resolve, 35))
          }
          await page.touchscreen.touchEnd()
        } else {
          await page.mouse.move(x + w - 30, y + h / 2)
          await page.mouse.down()
          await page.mouse.move(x + 18, y + h / 2, { steps: 4 })
          await page.mouse.up()
        }
        await settle()
        await new Promise((resolve) => setTimeout(resolve, 260))
        assert.ok(await page.$('[data-person="' + idx + '"].open .behind:not([inert])'))
        assert.ok(
          await page.$eval('.open .behind', (el) => el.getBoundingClientRect().right <= innerWidth + 1),
        )
      }
      try {
        await use(sample)
        await hit('buyers')
        await swipe(i)
        await shot('contacts-actions')
        await hit('hideContact:' + i)
        assert.ok((await data()).parties[i].hidden)
        await shot('contacts-hidden')
        await scene('home')
        await hit('new:sale')
        await hit('pickParty')
        assert.equal(await page.$('[data-person="' + i + '"]'), null)
        await swipe(i + 1)
        await hit('editPerson:' + (i + 1))
        await page.$eval('dialog input[name=name]', (e) => (e.value = 'HB243+'))
        await page.click('[form=partyEdit]')
        await settle()
        assert.equal((await data()).parties[i + 1].name, 'HB243+')
        await hit('chooseParty:' + (i + 1))
        await hit('pickParty')
        await swipe(i + 1)
        await hit('removeContact:' + (i + 1))
        assert.ok(!(await page.$('[data-a="deleteContact:' + (i + 1) + '"]')))
        await hit('shut')
        const linked = structuredClone(sample)
        linked.docs.push({
          ...linked.docs[0],
          k: 'sale',
          party: i + 1,
          id: 1523,
          lines: [],
          at: '2026-12-28',
          paid: 0,
        })
        await use(linked)
        await hit('buyers')
        const focus = () => page.focus('[data-person="' + i + '"] .face .line')
        await focus()
        await page.keyboard.press('ArrowLeft')
        assert.ok(await page.$('.partySwipe.open'))
        await page.keyboard.press('ArrowRight')
        assert.ok(!(await page.$('.partySwipe.open')))
        await page.keyboard.press('Delete')
        await settle()
        await shot('contacts-remove')
        await hit('shut')
        assert.equal((await data()).parties.length, linked.parties.length)
        await swipe(i)
        await hit('removeContact:' + i)
        await hit('deleteContact:' + i)
        const saved = await data()
        assert.equal(saved.docs.at(-1).party, i)
        assert.equal(saved.parties[i].name, 'HB244')
        await swipe(i)
        await hit('removeContact:' + i)
        await shot('contacts-guard')
        assert.match(await text(), /связанные документы/)
        assert.ok(!(await page.$('[data-a="deleteContact:' + i + '"]')))
        await hit('hideContact:' + i)
        assert.ok((await data()).parties[i].hidden)
        await swipe(i)
        await hit('hideContact:' + i)
        assert.ok(!(await data()).parties[i].hidden)
        assert.deepEqual(errs, [])
        console.log(width, 'ok')
      } catch (e) {
        await shot('contacts-failed')
        console.error(errs, (await text()).slice(-350))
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
