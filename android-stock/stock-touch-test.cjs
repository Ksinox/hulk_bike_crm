// Node 22, Playwright, local QA API on 45439 and terminal on 55438.
// Only use an isolated QA database with the default home tiles.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')

async function test() {
  assert(process.env.LOCAL_QA_PW, 'Set LOCAL_QA_PW for the local test director')
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.QA_CHROMIUM || undefined,
  })
  try {
    const page = await browser.newPage({ isMobile: true, hasTouch: true })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.setDefaultTimeout(8000)
    await page.goto('http://localhost:55438/stock-terminal/index.html')
    await page.locator('[data-a^=user]').filter({ hasText: 'director' }).first().tap()
    await page.locator('input[type=password]').fill(process.env.LOCAL_QA_PW)
    await page.locator('form button[type=submit]').tap()
    await page.locator('[data-a=desk]').first().tap()
    const frame = page.frameLocator('.deskPane iframe')
    const tap = key => frame.locator('[data-a="' + key + '"]:visible').first().tap()
    const check = words => frame.getByText(words, { exact: true }).first().waitFor()
    const session = await page.context().newCDPSession(page)
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 760 })
      await tap('guide')
      await tap('lessonIntro')
      await check('Что есть на складе')
      const swipe = async direction => {
        const rect = await frame.locator('.introBody').boundingBox()
        const y = rect.y + rect.height / 2
        for (let i = 0; i <= 8; ++i) {
          const x = width * (0.5 + direction * (i - 4) / 16)
          await session.send('Input.dispatchTouchEvent', {
            type: i ? 'touchMove' : 'touchStart', touchPoints: [{ x, y }],
          })
          await page.waitForTimeout(35)
        }
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      }
      await swipe(-1)
      await check('Как меняется остаток')
      await swipe(1)
      await check('Что есть на складе')
      for (const name of ['Как меняется остаток', 'Цены и прибыль', 'Печатные формы', 'Новый расход']) {
        await tap('lessonIntroNext')
        await check(name)
        assert(await frame.locator('html').evaluate(e => e.scrollWidth <= e.clientWidth + 1))
      }
      console.log('PASS touch', width)
    }
    await tap('setup')
    await tap('lesson')
    await tap('lessonNext')
    await check('В CRM количество указывается целыми единицами.')
    await tap('lessonNext')
    await check('Как показывать товары?')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
test().catch(e => { console.error(e.message.slice(0, 260)); process.exitCode = 1 })
