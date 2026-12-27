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
      let f = page.frames()[1]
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

      await scene('backup')
      await act('copySchedule')
      await f.select('dialog [name=days]', '3')
      await val('time', '18:03')
      await submit()
      assert.equal((await saved()).settings.copyEvery, 3)
      await act('snapshot')
      const row = '[data-a^="snapshotInfo:"]'
      await f.waitForSelector(row, { timeout: 8000 })
      const snap = await f.$eval(row, (e) => e.dataset.a.split(':')[1])
      await scene('priceset')
      await val('name', 'Временный')
      await submit()
      assert.equal((await saved()).rates.at(-1).name, 'Временный')
      await page.reload()
      f = page.frames()[1]
      await f.waitForSelector('[data-a="new:inc"]')
      await scene('backup')
      await f.waitForSelector(row)
      await shot('backup')
      await act('snapshotInfo:' + snap)
      await f.waitForSelector('dialog [data-a^="restore:"]')
      await shot('restore')
      await act('restore:' + snap)
      await f.waitForSelector('dialog [data-a^="restoreok:"]')
      await act('restoreok:' + snap)
      await f.waitForSelector('[data-a="new:inc"]')
      assert.equal((await saved()).rates?.length || 0, 0)
      await scene('backup')
      await f.waitForFunction(() => document.querySelectorAll('[data-a^="snapshotInfo:"]').length === 2)
      const before = await f.$eval(row, (e) => e.dataset.a.split(':')[1])
      assert.notEqual(before, snap)
      await act('snapshotInfo:' + before)
      await f.waitForSelector('dialog [data-a^="restore:"]')
      await act('restore:' + before)
      await f.waitForSelector('dialog [data-a^="restoreok:"]')
      await act('restoreok:' + before)
      await f.waitForSelector('[data-a="new:inc"]')
      assert.equal((await saved()).rates.at(-1).name, 'Временный')
      await f.evaluate(()=>{
        const state = JSON.parse(localStorage.getItem('hb-stock-model-v1'))
        state.settings.nextCopy=Date.now()-1
        localStorage.setItem('hb-stock-model-v1',JSON.stringify(state))
      })
      await page.reload()
      f = page.frames()[1]
      await f.waitForSelector('[data-a="new:inc"]')
      await f.waitForFunction(()=>JSON.parse(localStorage.getItem('hb-stock-model-v1')).settings.nextCopy>Date.now(),{timeout:10000})
      await scene('backup')
      await f.waitForFunction(()=>document.querySelectorAll('[data-a^="snapshotInfo:"]').length===4)
      await f.click(row)
      await f.waitForFunction(()=>document.querySelector('dialog')?.innerText.includes('По расписанию'))
      await scene('backup', 1)
      assert.equal(await f.$('[data-a=snapshot]'), null)
      await ctx.close()
      console.log('OK backup', width)
    }
    assert.deepEqual(errors, [])
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
