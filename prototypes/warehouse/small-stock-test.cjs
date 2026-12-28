const assert = require('node:assert/strict')
const path = require('node:path')
const out = path.resolve(process.argv[2])
;(async () => {
  const b = await require('puppeteer-core').launch({ executablePath: process.env.CHROME_BIN, headless: true })
  try {
    const p = await b.newPage()
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.setViewport({ width: 240, height: 428, hasTouch: true })
    await p.goto(require('node:url').pathToFileURL(path.join(out, 'Терминал.html')).href + '#lesson')
    const snap = async (name) => {
      await new Promise((resolve) => setTimeout(resolve, 240))
      await p.screenshot({ path: path.join(out, 'audit', 'compact-' + name + '.png') })
    }
    for (let i = 1; i <= 5; i++) {
      await snap('step' + i)
      assert(
        await p.evaluate(() =>
          ['.lessonScroll', '.lesson footer'].every((s) => {
            const el = document.querySelector(s)
            return el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth
          }),
        ),
        'шаг ' + i,
      )
      await p.tap('.lessonNext')
    }
    await p.waitForSelector('.lessonCoach')
    await snap('guide')
    await p.keyboard.press('Escape')
    for (const [width, height] of [
      [240, 428],
      [280, 492],
      [320, 520],
      [360, 640],
      [390, 840],
      [1280, 716],
    ]) {
      await p.setViewport({ width, height, hasTouch: true })
      await snap('home' + width)
      const board = await p.evaluate(() =>
        [...document.querySelectorAll('.launch')].map((e) => {
          const { height, width, bottom, right } = e.getBoundingClientRect()
          return [height, width, bottom, right]
        }),
      )
      assert.equal(board.length, 12)
      assert(
        board.every(([h, w, b, r]) => h >= 44 && w >= 44 && b <= height && r <= width),
        JSON.stringify(board),
      )
      assert.deepEqual(errors, [])
      console.log(width, height, 'OK')
    }
  } finally {
    await b.close()
  }
})()
