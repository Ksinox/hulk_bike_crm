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

      await scene('kitSteps')
      await shot('pre-kit')
      await hit('kitNext')
      await hit('kitParent')
      await hit('kitDeficit')
      await hit('kitNext')
      await submit()
      await shot('pre-confirm')
      await hit('kitConfirm')
      const child = (await data()).docs[0]
      assert.deepEqual(
        child.lines.map((l) => l.q),
        [2, 4],
      )
      assert.equal(await page.$eval('dialog [name=q]', (x) => x.value), '2')
      await shot('pre-complete')
      await submit()
      await hit('kitConfirm')
      const after = await data()
      const [parent, other] = after.docs
      assert.equal(other.id, child.id)
      assert.equal(parent.lines[1].p, child.lines[0].p)
      assert.equal(parent.lines[1].basis, child.lines[0].basis)
      assert.equal(after.items[parent.lines[1].p].stock[0], 0)
      assert.equal(after.items[parent.lines[0].p].stock[0], 2)
      assert.deepEqual(parent.prepared, [child.id])
      await shot('pre-done')
      const action = 'expandKit:' + parent.id + '-1'
      await hit(action)
      const branch = '#parts-' + parent.id + '-1'
      const detail = await page.$eval(branch, (el) => el.innerText.replaceAll(String.fromCharCode(160), ' '))
      assert.match(detail, /4 шт/)
      assert.match(detail, /880 ₽/)
      assert.match(detail, /× 220 ₽/)
      assert.equal(parent.lines[0].basis,124000)
      assert.equal(child.lines[0].basis,88000)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      await shot('pre-tree')
      await page.focus('[data-a="' + action + '"]')
      await page.keyboard.press('Enter')
      assert(await page.$eval(branch, (el) => el.hidden))
      assert.deepEqual((await data()).docs, after.docs)
      assert.deepEqual((await data()).items, after.items)
      await hit(action)
      await hit('kitLinked:' + child.id)
      assert.match(await text(), /Подготовка|Итоговая сборка/)
      await shot('pre-child')
      await hit('kitLinked:' + parent.id)
      assert(!(await page.$eval(branch, (el) => el.hidden)))
      await hit('kitLinked:' + child.id)
      await hit('back')
      assert.ok(await page.$('[data-a="kitLinked:' + child.id + '"]'))
      await hit('undo')
      await page.type('dialog [name=why]', 'QA')
      await submit()
      const undo = await data()
      assert.equal(undo.items[parent.lines[1].p].stock[0], 2)
      assert.equal(undo.items[parent.lines[0].p].stock[0], 0)
      await hit(action)
      await hit('kitLinked:' + child.id)
      assert.match(await text(), /Отменена/)
      await hit('undo')
      await page.type('dialog [name=why]', 'QA child')
      await submit()
      const reverted = await data()
      assert.equal(reverted.items[parent.lines[1].p].stock[0], 0)
      assert.equal(reverted.items[parent.lines[0].p].stock[0], 0)
      assert.equal(
        reverted.items[child.lines[1].p].stock[0],
        child.lines[1].before ?? after.items[child.lines[1].p].stock[0] + 4,
      )
      assert.deepEqual(errs, [])
      console.log(width, 'Два выпуска, возврат к комплекту, себестоимость и отмена OK')
      await context.close()
    }
  } finally {
    await browser.close()
  }
})()
