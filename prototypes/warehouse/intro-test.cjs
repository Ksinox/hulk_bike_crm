const assert = require('node:assert/strict'),
  path = require('node:path')
const out = path.resolve(process.argv[2])
;(async () => {
  const b = await require('puppeteer-core').launch({ executablePath: process.env.CHROME_BIN })
  try {
    const page = await b.newPage(),
      errors = []
    page.on('pageerror', (err) => {
      errors.push(err.message)
      console.log(err.message)
    })
    const size = (width, height) => page.setViewport({ width, height, hasTouch: true })
    await size(390, 830)
    await page.goto(require('node:url').pathToFileURL(path.join(out, 'Терминал.html')).href + '#intro')
    const tap = async (sel) => {
      await page.tap('[data-a="' + sel + '"]')
      await new Promise((r) => setTimeout(r, 110))
    }
    const title = () => page.$eval('.introCopy h1', (e) => e.textContent)
    const saved = () => page.evaluate(() => localStorage.getItem('hb-stock-model-v1'))
    const initial = await saved()
    for (const [w, h] of [
      [390, 830],
      [320, 585],
      [1280, 790],
      [740, 360],
      [240, 428],
    ]) {
      await size(w, h)
      await page.evaluate(() => window.demo('intro0', 2))
      for (let i = 0; i < 4; i++) {
        await page.evaluate(() => document.fonts.ready)
        await page.screenshot({ path: path.join(out, 'audit', 'overview-' + w + '-' + i + '.png') })
        const dims = await page.evaluate(() => {
          const t = document.querySelector('.introBody')
          return [
            document.documentElement.scrollWidth - innerWidth,
            t.scrollWidth - t.clientWidth,
            t.scrollHeight - t.clientHeight,
            ...[...document.querySelectorAll('.exRow,.exCard,.introCopy')]
              .map((e) => e.scrollWidth - e.clientWidth)
              .filter((n) => n > 1),
          ]
        })
        console.log(w, i, await title(), dims)
        assert.equal(dims[0], 0)
        assert.equal(dims[1], 0)
        assert.equal(dims[2], 0)
        assert.equal(dims.length, 3)
        if (i < 3) await page.keyboard.press('ArrowRight')
      }
      await page.keyboard.press('ArrowRight')
      assert.match(await title(), /Печать/)
      await page.keyboard.press('Escape')
      assert.match(await title(), /Цены/)
      await page.keyboard.press('ArrowLeft')
      assert.match(await title(), /остаток/)
      await page.evaluate(() => window.warehouseBack())
      assert.match(await title(), /Что есть/)
      await page.keyboard.press('Tab')
      await page.keyboard.press('Enter')
      assert.match(await title(), /остаток/)
      await page.focus('[data-a=lessonIntroExit]')
      await page.keyboard.press('Enter')
      assert(!(await page.$('.stockIntro')))
      assert.equal(await saved(), initial)
    }
    await size(390, 830)
    await page.evaluate(() => window.demo('home', 2))
    await tap('guide')
    await tap('lessonIntro')
    const cdp = await page.createCDPSession()
    async function swipe(x, end) {
      for (let i = 0; i <= 6; i++)
        await cdp.send('Input.dispatchTouchEvent', {
          type: i ? 'touchMove' : 'touchStart',
          touchPoints: [{ x: Math.round(x + ((end - x) * i) / 6), y: 260 }],
        })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    await swipe(325, 40)
    assert.match(await title(), /остаток/)
    await swipe(40, 325)
    assert.match(await title(), /Что есть/)
    for (let i = 0; i < 4; i++) {
      await tap('lessonIntroNext')
      if (i < 3)
        assert.equal(
          await page.$eval('.introCopy h1', (e) => e.getAttribute('aria-label').slice(0, 5)),
          'Шаг ' + (i + 2),
        )
    }
    assert(!(await page.$('.stockIntro')))
    assert.equal(await saved(), initial)
    await page.evaluate(() => window.demo('intro0', 1))
    assert(await title())
    await tap('lessonIntroExit')
    await page.evaluate(() => window.demo('home', 0))
    await page.evaluate(() => document.querySelector('[data-a="guide"]')?.click())
    assert(!(await page.$('[data-a="lessonIntro"]')))
    assert.deepEqual(errors, [])
    console.log('OK')
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
