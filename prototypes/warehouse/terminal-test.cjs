const assert = require('node:assert/strict')
const path = require('node:path')
const url = require('node:url')
const out = path.resolve(process.argv[2])
;(async () => {
  const b = await require('puppeteer-core').launch({
    executablePath: process.env.CHROME_BIN,
    headless: true,
    args: ['--disable-background-networking'],
  })
  try {
    const errors = []
    for (const width of [390, 1280, 320]) {
      const ctx = await b.createBrowserContext()
      const page = await ctx.newPage()
      page.on('pageerror', (err) => errors.push(err.message))
      const mobile = width < 500
      await page.setViewport({ width, height: width === 320 ? 640 : 860, hasTouch: mobile })
      await page.goto(
        url.pathToFileURL(path.join(out, 'Склад.html')).href + '#role=2&screen=home&view=desktop',
      )
      const f = page.frames()[1]
      await f.waitForSelector('[data-a="new:inc"]')
      const shot = async (name) => {
        await f.evaluate(() =>
          Promise.all(
            document
              .getAnimations()
              .filter((a) => a.effect.getTiming().iterations !== Infinity)
              .map((a) => a.finished.catch(() => {})),
          ),
        )
        await page.screenshot({ path: path.join(out, 'nested', 'hb-' + name + '-' + width + '.png') })
      }
      const act = async (k) => {
        const sel = ((await f.$('dialog[open]')) ? 'dialog ' : 'main ') + '[data-a="' + k + '"]'
        assert.ok(await f.$(sel), k + ' absent: ' + (await txt()).slice(-180))
        await f.$eval(sel, (b) => b.scrollIntoView({ block: 'center' }))
        if (mobile) await f.tap(sel)
        else await f.click(sel)
      }
      const scene = (k, r = 2) => f.evaluate((k, r) => window.demo(k, r), k, r)
      const txt = () => f.evaluate(() => document.body.innerText)
      const val = (name, v) => f.$eval('dialog [name="' + name + '"]', (i, s) => (i.value = s), v)
      const submit = () => f.click('dialog [type=submit]')

      const saved = () => f.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))
      const post = async () => {
        await act('verify')
        await act('post')
        assert.match(await txt(), /Проведён/)
      }
      const setQty = async (q) => {
        await f.$eval(
          'dialog [name=q]',
          (el, q) => {
            el.value = q
            el.dispatchEvent(new Event('input', { bubbles: true }))
          },
          q,
        )
      }
      await f.focus('[data-a="locations"]')
      await page.keyboard.press('Enter')
      await act('wh:-1')
      await act('catalog')
      assert.match(await txt(), /16 шт\./)
      await shot('goods')
      await act('part:0')
      assert.ok(await f.$('main [data-form=product]'))
      await act('back')
      await act('findList')
      await page.keyboard.type('CR7')
      assert.equal((await f.$$('.gesture')).length, 1)
      await act('findList')
      await act('sortList')
      await act('sortField:qty:-1')
      const source = await (await f.$('[data-a="priority:qty"]')).boundingBox()
      const dest = await (await f.$('[data-a="priority:name"]')).boundingBox()
      if (mobile) {
        await page.touchscreen.touchStart(source.x + 20, source.y + 20)
        await page.touchscreen.touchMove(dest.x + 20, dest.y + 20)
        await page.touchscreen.touchEnd()
      } else {
        await page.mouse.move(source.x + 20, source.y + 20)
        await page.mouse.down()
        await page.mouse.move(dest.x + 20, dest.y + 20, { steps: 5 })
        await page.mouse.up()
      }
      assert.equal(await f.$eval('.sortField', (el) => el.dataset.key), 'qty')
      await f.focus('[data-a="priority:qty"]')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('ArrowUp')
      await page.keyboard.press('ArrowUp')
      assert.equal(await f.$eval('.sortField', (el) => el.dataset.key), 'qty')
      await shot('sortPriority')
      await act('acceptSort')
      assert.equal(await f.$eval('.gesture', (el) => el.dataset.item), '5')
      await act('terminalMenu')
      await shot('actionsMenu')
      await act('listPrefs')
      await shot('views')
      await f.click('dialog .sizeChoice label:nth-child(3)')
      await submit()
      assert.ok(await f.$('.size2 .gridmode'))
      await act('cloneMode')
      await act('duplicateItem:0')
      assert.equal(await f.$eval('main [name=sku]', (x) => x.value), '')
      await act('back')
      await act('folderAdd')
      await f.type('main [name=name]', 'Тестовая группа')
      await act('folderCode')
      await act('folderGenerate:12')
      await act('folderSave')
      assert.match(await txt(), /Тестовая группа/)
      await scene('home')
      await act('locations')
      await act('wh:-1')
      await act('new:sale')
      await act('targetWh:1')
      await shot('sale')
      await act('additems')
      await act('line:0')
      await setQty(5)
      assert.ok(await f.$('dialog [type=submit]:disabled'))
      await act('moneyCalc')
      await f.click('[data-key="1"]')
      await f.click('[data-key="+"]')
      await f.click('[data-key="1"]')
      await act('useAmount')
      assert.equal(await f.$eval('dialog [name=q]', (el) => el.value), '2')
      await submit()
      await act('editor')
      const beforeDiscard = await saved()
      await act('back')
      await act('discardChanges')
      assert.ok(await f.$('[data-route=docs]'))
      assert.deepEqual(await saved(), beforeDiscard)
      await scene('home')
      await act('locations')
      await act('wh:-1')
      await act('new:sale')
      await act('targetWh:1')
      await act('additems')
      await act('line:0')
      await setQty(2)
      await submit()
      await act('editor')
      await act('verify')
      assert.equal(await f.$eval('main [name=party]', (el) => el.value), '-1')
      await f.select('main [name=party]', '1')
      await act('payall')
      await post()
      assert.deepEqual((await saved()).items[0].stock, [12, 2])
      await scene('home')
      await act('locations')
      await act('wh:0')
      await act('locations')
      await act('wh:-1')
      await act('docs')
      await shot('docsAll')
      for (const fraction of [0, 0.6, 1, 0, 1]) {
        await f.$eval(
          '.terminal .body',
          async (list, fraction) => {
            list.scrollTop = list.scrollHeight * fraction
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            let bottom = -Infinity
            for (const day of list.querySelectorAll('.docDay')) {
              const heading = day.querySelector('.dayBand')
              if (heading.getBoundingClientRect().top + 0.1 < bottom)
                throw Error('Дата перекрывает предыдущую запись')
              bottom = heading.getBoundingClientRect().bottom
              for (const line of day.querySelectorAll('.docEntry button')) {
                const box = line.getBoundingClientRect()
                if (
                  box.top + 0.1 < bottom ||
                  !line.querySelector('small').innerText.startsWith(heading.innerText)
                )
                  throw Error('Документ пересекается с датой или попал в чужой день')
                bottom = box.bottom
              }
            }
          },
          fraction,
        )
      }
      await shot('docsBottom')
      assert.match(await txt(), /Расход №000123/)
      await act('doc:123')
      assert.match(await txt(), /Расход №000123/)
      await act('back')
      await f.$eval('.terminal .body', (list) => (list.scrollTop = 0))
      await act('doc:129')
      await act('return')
      await act('returnAll')
      await act('back')
      await act('line:0')
      await setQty(1)
      await submit()
      await post()
      const after = await saved()
      assert.deepEqual(after.items[0].stock, [12, 3])
      assert.equal(after.docs[0].origin, 129)
      assert.equal(after.docs[0].wh, 1)
      await scene('home')
      await act('locations')
      await act('wh:-1')
      await act('docs')
      await act('operations')
      await act('new:move')
      await act('targetWh:0')
      await act('additems')
      await act('line:0')
      await submit()
      await act('editor')
      await post()
      assert.deepEqual((await saved()).items[0].stock, [11, 4])
      await scene('journalAll')
      assert.equal((await f.$$('[data-a="doc:131"]')).length, 1)
      await act('terminalMenu')
      await act('selectDocs')
      await act('markDoc:129')
      await act('markDoc:130')
      assert.match(await txt(), /Выбрано: 2/)
      await act('selectDocs')
      await act('findList')
      await page.keyboard.type('129')
      assert.ok(await f.$('[data-a="doc:129"]'))
      await scene('home')
      await act('reports')
      await act('favoriteReport:docList')
      assert.ok(await f.$('.reportPick:first-child [data-a="openReport:docList"]'))
      await shot('reportsList')
      await act('openReport:cash')
      await f.click('[value=custom]')
      await val('from', '2026-03-02')
      await val('until', '2026-01-02')
      await submit()
      assert.match(await txt(), /Проверьте начало/)
      await f.click('[value=all]')
      await submit()
      assert.ok(await f.$('.ledgerHead'))
      await shot('cash')
      await act('back')
      for (const key of [
        'transactions',
        'movementAll',
        'buyItems',
        'buyersDebt',
        'supplierDebt',
        'docList',
        'daily',
        'profits',
        'mechanic',
        'need',
      ]) {
        await act('openReport:' + key)
        if (await f.$('dialog[open] [data-form="reportRange"]')) await submit()
        if (key === 'profits') {
          assert.ok(await f.$('dialog[open] [data-form="plYear"]'))
          await submit()
        }
        assert.ok(await f.$('[data-route=reports]'), key)
        await act('back')
      }
      await scene('components')
      await act('edit')
      await f.$eval('main [data-form="product"]', (el) => {
        el.elements.name.value = 'Комплект ТО · Yamaha Jog'
        el.elements.sku.value = 'KIT-JOG'
        el.elements.code.value = '4627102267533'
        el.requestSubmit()
      })
      const kitId = (await saved()).items.at(-1).id
      await act('partop')
      await act('composition:' + kitId)
      await act('kitPick')
      await act('kitLine:0')
      await val('q', 2)
      await submit()
      await act('kitPick')
      await act('kitLine:4')
      await submit()
      await shot('kit')
      await act('kitBuild')
      const kitQty = async (value) =>
        f.$eval(
          'dialog [name=q]',
          (input, value) => {
            input.value = value
            input.dispatchEvent(new Event('input', { bubbles: true }))
          },
          value,
        )
      await kitQty(10)
      assert.match(await txt(), /Не хватает/)
      assert.ok(await f.$('dialog [type=submit]:disabled'))
      await shot('kitShort')
      await kitQty(2)
      await submit()
      await page.keyboard.press('Escape')
      await f.waitForSelector('dialog [data-form=kitCount]')
      assert.equal(await f.$eval('dialog [name=q]', (el) => el.value), '2')
      await kitQty(1)
      await submit()
      await act('kitConfirm')
      const assembled = await saved()
      assert.equal(assembled.docs[0].k, 'kit')
      assert.deepEqual(assembled.items[0].stock, [9, 4])
      assert.deepEqual(assembled.items[kitId].stock, [1, 0])
      assert.equal(assembled.items[4].stock[0], 2)
      await act('undo')
      await val('why', 'Ошибка комплектации')
      await submit()
      assert.deepEqual((await saved()).items[0].stock, [11, 4])
      assert.deepEqual((await saved()).items[kitId].stock, [0, 0])
      await scene('home')
      await act('suppliers')
      await act('partyActions:0')
      await act('hideContact:0')
      assert.ok(await f.$('[data-person="0"].hiddenParty'))
      await act('partyMenu')
      await act('showHidden')
      await act('partyActions:0')
      await act('hideContact:0')
      await act('showHidden')
      assert.match(await txt(), /МотоПартс/)
      await scene('home', 0)
      await act('locations')
      assert.ok(!(await f.$('[data-a="wh:-1"]')))
      await act('shut')
      await act('catalog')
      assert.ok(!(await f.$('[data-a="edit"]')))
      await page.setViewport({ width: mobile ? 375 : 1100, height: 768, hasTouch: mobile })
      assert.equal(await f.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      await ctx.close()
      console.log('OK terminal', width)
    }
    assert.deepEqual(errors, [])
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
