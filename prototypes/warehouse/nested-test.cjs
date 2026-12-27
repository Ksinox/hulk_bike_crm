const assert = require('node:assert/strict')
const path = require('node:path')
const url = require('node:url')
const fs = require('node:fs')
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
        await f.$eval(sel, (b) => b.scrollIntoView({ block: 'center' }))
        if (mobile) await f.tap(sel)
        else await f.click(sel)
      }
      const scene = (k, r = 2) => f.evaluate((k, r) => window.demo(k, r), k, r)
      const txt = () => f.evaluate(() => document.body.innerText)
      const val = (name, v) => f.$eval('dialog [name="' + name + '"]', (i, s) => (i.value = s), v)
      const submit = () => f.click('dialog [type=submit]')
      const rect = () =>
        f.$$eval('.launch', (items) =>
          items.map((b) => {
            const r = b.getBoundingClientRect()
            return [b.dataset.a, r.width, r.height, r.y, r.bottom]
          }),
        )
      const layout = await rect()
      assert.deepEqual(
        layout.map((a) => a[0]),
        [
          'catalog',
          'docs',
          'reports',
          'expenses',
          'new:inc',
          'new:sale',
          'scan',
          'support',
          'suppliers',
          'buyers',
          'setup',
          'guide',
        ],
      )
      assert.ok(layout.every((a) => a[2] >= 44 && a[4] <= 860))
      await shot('home')
      await f.focus('[data-a="drawer"]')
      await page.keyboard.press('Enter')
      await f.waitForSelector('.drawerBody')
      await shot('menu')
      await page.keyboard.press('Escape')
      await f.waitForSelector('dialog:not([open])')
      for (const [k] of layout) {
        await scene('home')
        await act(k)
        assert.ok((await f.$('dialog[open]')) || !(await f.$('.launchHome')), k)
      }
      await scene('home')
      await act('buyers')
      await act('create:people')
      assert.equal(await f.$eval('dialog [name=kind]', (b) => b.value), 'Покупатель')
      await val('name', 'Тест-45')
      await val('tax', '560080')
      await submit()
      assert.match(await txt(), /Тест-45/)
      await scene('home')
      await act('setup')
      await shot('setup')
      await act('lowSettings')
      await act('lowInterval')
      await val('hours', '25')
      await submit()
      assert.ok(await f.$eval('dialog [name=hours]', (e) => e.validity.rangeOverflow))
      await val('hours', '1.5')
      await submit()
      assert.match(await txt(), /целое число/)
      await val('hours', '6')
      await submit()
      assert.match(await txt(), /6 ч/)
      await act('minPalette')
      await act('minColor:1')
      await shot('min')
      await scene('catalog')
      await act('edit')
      await f.type('main input[name=name]', 'NGK Test')
      await act('chooseTags')
      await act('addTag')
      await val('name', 'Jog')
      await act('tagColor')
      await act('newColor:3')
      await submit()
      await shot('tags')
      await act('applyTags')
      assert.equal(await f.$eval('main input[name=tags]', (e) => e.value), 'Jog')
      assert.equal(await f.$eval('main input[name=name]', (e) => e.value), 'NGK Test')
      await act('chooseTags')
      await act('addTag')
      await val('name', 'jog')
      await submit()
      assert.match(await txt(), /уже есть/)
      await scene('incomingdoc')
      await act('docTools')
      await act('cloneDoc')
      assert.equal(await f.$eval('main input[name=paid]', (e) => +e.value), 0)
      assert.equal(await f.$eval('main input[name=ref]', (e) => e.value), '')
      await shot('clone')
      await scene('unitCreate')
      await val('unit', 'упак.')
      await submit()
      await act('defaultUnit:5')
      await scene('edit')
      assert.equal(await f.$eval('main select[name=unit]', (e) => e.value), 'упак.')
      await act('gen')
      assert.match(await f.$eval('main [name=code]', (e) => e.value), /^\d{12}$/)
      await scene('codeOptions')
      await f.select('select[name=codeLength]', '16')
      await submit()
      await scene('edit')
      await act('gen')
      assert.match(await f.$eval('main [name=code]', (e) => e.value), /^[A-Z0-9]{16}$/)
      await scene('items')
      await act('period:year')
      await act('reportGroup')
      await act('group:Расходники')
      assert.match(await txt(), /Расходники/)
      await scene('storeForm')
      await val('name', 'Запасной')
      await submit()
      assert.match(await txt(), /Запасной/)
      await act('storeForm:0')
      await f.click('dialog input[name=hidden]')
      await submit()
      assert.match(await txt(), /смените текущий/)
      await scene('newExpense')
      await val('name', 'Доставка по городу')
      await act('shut')
      await act('resumeBill')
      assert.equal(await f.$eval('dialog input[name=name]', (x) => x.value), 'Доставка по городу')
      const pick = await f.$('#billPhoto')
      await pick.uploadFile(
        path.join(out, 'nested', 'hb-home-' + width + '.png'),
        path.join(out, 'nested', 'hb-menu-' + width + '.png'),
      )
      await f.waitForSelector('#billFiles .billFile:nth-child(2)', { timeout: 5000 })
      await act('removeBill:0')
      await shot('expenseEditor')
      await act('newKind')
      await f.type('#kindName', 'Перевозка')
      await act('saveKind')
      await act('moneyCalc')
      for (const key of ['2', '5', '×', '4', '=']) await f.click('[data-key="' + key + '"]')
      await shot('calc')
      await act('useAmount')
      assert.equal(await f.$eval('dialog input[name=amount]', (el) => el.value), '100')
      assert.equal(await f.$eval('dialog select[name=cat]', (el) => el.value), 'Перевозка')
      await submit()
      assert.match(await txt(), /Доставка по городу/)
      await act('expenseView:0')
      assert.match(await txt(), /100 ₽/)
      assert.equal(await f.$$eval('.billFile', (els) => els.length), 1)
      await scene('exportLines')
      // Не принимаем прошлую выгрузку за новый файл, пока браузер ещё скачивает его.
      const download = fs.mkdtempSync(path.join(out, 'nested', 'export-' + width + '-'))
      const session = await page.createCDPSession()
      await session.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: download })
      for (const ext of ['csv', 'xlsx']) {
        await scene('exportLines')
        await act('saveLines:' + ext)
        await f.waitForSelector('dialog:not([open])')
        for (let j = 0; j < 40 && !fs.readdirSync(download).some((s) => s.endsWith('.' + ext)); j++)
          await new Promise((r) => setTimeout(r, 80))
        const name = fs.readdirSync(download).find((s) => s.endsWith('.' + ext))
        assert.ok(name, ext)
        const data = fs.readFileSync(path.join(download, name))
        assert.ok(
          ext === 'csv' ? data.toString().includes('Приход №000127') : data.toString('ascii', 0, 2) === 'PK',
        )
      }
      await scene('home', 0)
      assert.deepEqual(
        (await rect()).map((a) => a[0]),
        ['catalog', 'history', 'scan', 'basket'],
      )
      await act('drawer')
      assert.ok(!(await f.$('dialog [data-a=suppliers]')))
      await scene('home', 1)
      assert.ok(!(await f.$('[data-a="new:inc"]')))
      await ctx.close()
      console.log('ok', width)
    }
    assert.deepEqual(errors, [])
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
