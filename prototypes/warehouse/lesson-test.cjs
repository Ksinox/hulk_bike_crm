const assert = require('node:assert/strict'),
  path = require('node:path'),
  { pathToFileURL } = require('node:url')
const out = path.resolve(process.argv[2])
;(async () => {
  const b = await require('puppeteer-core').launch({ executablePath: process.env.CHROME_BIN, headless: true })
  try {
    for (const width of [320, 390, 1280]) {
      const ctx = await b.createBrowserContext(),
        p = await ctx.newPage(),
        errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      p.setDefaultTimeout(4000)
      await p.setViewport({ width, height: width === 320 ? 568 : 830, hasTouch: width < 500 })
      const url = pathToFileURL(path.join(out, 'Терминал.html')).href
      await p.evaluateOnNewDocument(() => {
        if (window.top === window && location.pathname.endsWith('.html') && location.search === '?android')
          window.WarehousePreview = {}
      })
      await p.goto(url + '?android')
      await p.waitForSelector('.lesson')
      assert.equal(await p.evaluate(() => window.warehouseBack()), false)
      await p.keyboard.press('ArrowRight')
      assert.equal(await p.evaluate(() => window.warehouseBack()), true)
      assert.equal(await p.evaluate(() => window.warehouseBack()), false)
      await p.goto(url + '#lesson')
      const hit = async (s) => {
        await p.waitForSelector(s, { visible: true })
        await p[width < 500 ? 'tap' : 'click'](s)
      }
      const action = (a) => hit('[data-a="' + a + '"]')
      const next = () => action('lessonNext')
      const check = async (k) => {
        await p.waitForSelector('.lesson')
        await new Promise((r) => setTimeout(r, 220))
        assert.deepEqual(errors, [])
        assert(
          await p.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth &&
              document.querySelector('.lessonNext').getBoundingClientRect().bottom <= innerHeight,
          ),
        )
        await p.screenshot({ path: path.join(out, 'audit', 'lesson-' + width + '-' + k + '.png') })
      }
      await check(1)
      await p.keyboard.press('ArrowRight')
      await check(2)
      await hit('[data-field=note]')
      await p.select('#lessonDigits', '2')
      await next()
      await check(3)
      await action('lessonLayout:1')
      await check('small')
      await p.select('#lessonSize', '3')
      await check('large')
      await p.select('#lessonSize', '2')
      await check('cards')
      await action('lessonBack')
      assert.equal(await p.$eval('[data-field=note]', (t) => t.checked), false)
      await next()
      await next()
      await check(4)
      await next()
      await check(5)
      await p.evaluate(() =>
        Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true }),
      )
      await action('lessonTry')
      assert.match(await p.$eval('#lessonTest', (el) => el.innerText), /недоступна/)
      await p.select('#lessonScanner', 'Внешний сканер')
      await action('lessonTry')
      await p.type('#lessonTest input', 'ABC-12')
      await p.keyboard.press('Enter')
      assert.match(await p.$eval('#lessonTest', (el) => el.innerText), /ABC-12/)
      await next()
      const guide = async (t) => {
        await p.waitForSelector('.lessonCoach')
        assert.match(await p.$eval('.lessonCoach', (el) => el.innerText), t)
        await p.keyboard.press('Escape')
      }
      await guide(/Начните/)
      const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))
      const v = await state()
      assert.equal(v.settings.mode, 'Внешний сканер')
      assert.equal(v.settings.qtyDigits, 2)
      assert.equal(v.settings.catalog2mode, 2)
      assert.equal(v.settings.show_note, false)
      assert.equal(v.log.length, 0)
      await action('catalog')
      await guide(/Добавьте/)
      await action('edit')
      assert(await p.$eval('main [name=note]', (e) => !e.offsetWidth))
      await p.type('main [name=name]', 'Тест мастера')
      await action('savePart')
      assert.equal((await state()).settings.stockGuide, 'folderAdd')
      await guide(/Создайте/)
      await p.evaluate(() => window.demo('home', 2))
      const documentGuide = async (key) => {
        const sel = '.lessonCoach[data-guide="' + key + '"]'
        await p.waitForSelector(sel)
        assert.equal((await p.$$('.lessonCoach')).length, 1)
        await p.screenshot({ path: path.join(out, 'audit', 'guide-' + key + '-' + width + '.png') })
        assert(
          await p.$eval(sel + ' span', (el) => {
            const r = el.getBoundingClientRect()
            return r.top > 0 && r.bottom < innerHeight && r.left > 0 && r.right < innerWidth
          }),
        )
        if (width === 320) await p.tap(sel)
        else if (width === 1280) await p.keyboard.press('Escape')
        else await p.evaluate(() => window.warehouseBack())
        assert.equal(await p.$('.lessonCoach'), null)
      }
      await action('catalog')
      await documentGuide('terminalMenu')
      await action('terminalMenu')
      assert(await p.$('dialog [data-a=listPrefs]'))
      await p.keyboard.press('Escape')
      await p.evaluate(() => window.demo('catalog', 2))
      assert.equal(await p.$('.lessonCoach'), null)
      await p.evaluate(() => window.demo('home', 2))
      await action('docs')
      await documentGuide('operations')
      await action('operations')
      await action('new:inc')
      await documentGuide('properties')
      await action('additems')
      await documentGuide('filters')
      await action('editor')
      assert.equal(await p.$('.lessonCoach'), null)
      await p.evaluate(() => window.demo('orders', 2))
      await documentGuide('neworder')
      await action('doc:121')
      await documentGuide('convert')
      await action('convert')
      assert.equal(await p.$('.lessonCoach'), null)
      assert.deepEqual((await state()).settings.docGuides, [])
      await p.evaluate(() => window.demo('home', 2))
      await action('setup')
      await action('lesson')
      await p.keyboard.press('Escape')
      assert(!(await p.$('.lesson')))
      await p.goto(url + '?android')
      await p.waitForSelector('.launchHome')
      assert.equal(await p.$('.lesson'), null)
      await p.goto(pathToFileURL(path.join(out, 'Склад.html')).href + '#role=2&screen=lesson')
      await p.waitForFunction(
        () => !!document.querySelector('iframe').contentDocument.querySelector('.lesson'),
      )
      assert.deepEqual(errors, [])
      await p.goto(pathToFileURL(path.join(out, 'Обучение.html')).href)
      await p.waitForSelector('#live')
      const live = await (await p.$('#live')).contentFrame()
      await live.waitForSelector('.lessonNext')
      await live.click('.lessonNext')
      await p.waitForFunction(() => document.querySelector('#ref').dataset.slide === '2')
      await live.click('.lessonNext')
      await live.click('[data-a="lessonLayout:1"]')
      await live.select('#lessonSize', '3')
      await p.waitForFunction(() => document.querySelector('#ref').dataset.slide === 'large')
      await p.click('#repeat')
      await p.waitForFunction(() => document.querySelector('#ref').dataset.slide === '1')
      console.log(width, 'OK')
      await ctx.close()
    }
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
