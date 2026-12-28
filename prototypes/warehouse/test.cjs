const p = require('puppeteer-core'),
  path = require('node:path'),
  url = require('node:url'),
  assert = require('node:assert/strict')
const out = path.resolve(process.argv[2])
;(async () => {
  let browser = await p.launch({
    executablePath:
      process.env.CHROME_BIN ||
      'C:/Users/Maxpi/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe',
    headless: true,
    args: ['--disable-background-networking', '--disable-crash-reporter'],
  })
  try {
    const page = await browser.newPage(),
      errors = []
    page.on('pageerror', (err) => {
      errors.push(err.message)
      if (errors.length < 4) console.log(err.message)
    })
    await page.setViewport({ width: 390, height: 844, hasTouch: true })
    await page.goto(url.pathToFileURL(path.join(out, 'Склад.html')).href)
    const f = page.frames()[1]
    await f.waitForSelector('.launchHome', { timeout: 3000 })
    const shot = async (n) => {
      await f.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: path.join(out, n + '.png') })
    }
    const scene = async (k, r = 0) => {
      await page.evaluate((i) => selectRole(i), r)
      if (k !== 'home') await page.select('#scenes', k)
    }
    const click = async (a) => {
      await f.$eval(`[data-a="${a}"]`, (b) => b.scrollIntoView({ block: 'center' }))
      return f.click(`[data-a="${a}"]`)
    }
    const read = () => f.evaluate(() => document.body.innerText)
    const reset = async () => {
      await page.click('#reset')
      await click('resetok')
    }
    await shot('mechanic')
    await f.tap('[data-a="scan"]')
    await f.tap('[data-a="example"]')
    await shot('pick')
    await click('plus')
    await click('add')
    await click('job')
    await click('jobset:0')
    await click('review')
    await shot('review')
    await click('issue')
    assert.match(await read(), /проведена/)
    await scene('part', 2)
    assert.match(await read(), /10 шт\./)
    await reset()
    await scene('home', 2)
    await shot('manager')
    await scene('catalog', 2)
    await shot('parts')
    await scene('draftdoc', 2)
    await shot('confirm')
    await scene('items', 2)
    await shot('chart')
    await scene('home', 1)
    await shot('admin')
    await page.setViewport({ width: 1440, height: 960, hasTouch: true })
    await page.click('#device')
    await scene('home', 2)
    await shot('desktop')
    await scene('inc', 2)
    await shot('incoming')
    let count = 0
    for (let width of process.env.FAST ? [] : [1440, 390, 320, 768, 1024]) {
      await page.setViewport({ width, height: width === 320 ? 640 : 860, hasTouch: true })
      for (let r of [0, 1, 2]) {
        await scene('home', r)
        const keys = await page.$$eval('#scenes option', (a) => a.map((x) => x.value).filter(Boolean))
        for (let k of keys) {
          await scene(k, r)
          const desc = await f.evaluate(() => [
            document.documentElement.scrollWidth,
            innerWidth,
            document.querySelector('dialog[open]')?.scrollWidth -
              document.querySelector('dialog')?.clientWidth,
            document.body.innerText.trim().length,
          ])
          if (desc[0] > desc[1] + 1 || desc[2] > 1 || desc[3] < 24)
            errors.push(['layout', width, r, k, ...desc])
          count++
        }
      }
    }

    console.log('scenes', count)
    assert.deepEqual(errors, [])
    const act = async (a) => {
      if (!(await f.$('[data-a="' + a + '"]'))) throw Error(a + ' absent ' + (await read()).slice(-180))
      if (await f.$('dialog[open] [data-a="' + a + '"]')) return f.click('dialog[open] [data-a="' + a + '"]')
      await click(a)
    }
    const submit = () => f.click('dialog[open] [type=submit]')
    const val = async (sel, v) => {
      await f.focus(sel)
      await page.keyboard.press('Home')
      await page.keyboard.down('Shift')
      await page.keyboard.press('End')
      await page.keyboard.up('Shift')
      await page.keyboard.type(String(v))
    }
    for (let width of process.env.EXCEL ? [] : [390, 1280]) {
      await page.setViewport({ width, height: width === 390 ? 844 : 930, hasTouch: true })
      await reset()
      await scene('home')
      await act('scan')
      await act('manual')
      await page.keyboard.type('CR7HSA')
      await page.keyboard.press('Enter')
      await val('#qty', 13)
      assert.ok(await f.$('dialog .primary:disabled'))
      await val('#qty', 1)
      await page.keyboard.press('Enter')
      await act('scan')
      await act('example')
      assert.match(await read(), /уже в наборе/)
      await act('add')
      await act('job')
      await act('jobset:0')
      await act('review')
      await act('issue')
      await scene('part', 2)
      assert.match(await read(), /10 шт\./)
      await scene('docs', 2)
      await act('doc:129')
      await act('undo')
      await val('dialog [name=why]', 'test')
      await submit()
      await scene('part', 2)
      assert.match(await read(), /12 шт\./)
      await scene('conflict')
      assert.ok(await f.$('[data-a=resolve]'))
      await act('resolve')
      await act('minus')
      await act('setqty')
      await act('clear')
      await act('clearok')
      await scene('offline')
      await act('issue')
      assert.match(await read(), /не проведена/)
      await act('online')
      await act('issue')
      assert.match(await read(), /проведена/)
      await reset()
      for (const k of ['inc', 'sale', 'move', 'count', 'back', 'vendor', 'loss']) {
        console.log('test', k, width)
        await scene(k, 2)
        if (await f.$('main [name=party]'))
          await f.select('main [name=party]', ['inc', 'vendor'].includes(k) ? '0' : '1')
        if (k === 'loss') await val('input[name=note]', 'test')
        await act('additems')
        await act('line:0')
        if (k === 'count') await val('[name=q]', 10)
        await submit()
        await act('editor')
        await act('verify')
        await act('post')
        assert.match(await read(), /Проведён/)
      }
      await scene('part', 2)
      assert.match(await read(), /9 шт\./)
      await scene('orders', 2)
      await act('doc:121')
      await act('convert')
      await act('verify')
      await act('post')
      assert.match(await read(), /Проведён/)
      await scene('debt', 2)
      await act('doc:127')
      await act('payment')
      await val('input[name=v]', 80)
      await submit()
      assert.match((await read()).replace(/\s/g, ''), /1000₽/)
      await scene('prices', 2)
      await act('addprice')
      await val('dialog [name=name]', 'Test')
      await submit()
      assert.match(await read(), /Test/)
      await scene('reports', 2)
      await act('chooseReport')
      await act('report:items')
      await act('chart')
      await act('chooseReport')
      await act('report:profits')
      await scene('labels', 2)
      await f.click('input[data-tog=label0]')
      await act('previewlabels')
      await page.keyboard.press('Escape')
      await scene('rights', 2)
      await f.click('[data-tog=cost]')
      await scene('inc', 1)
      assert.ok(await f.$('[data-a=verify]'))
      await scene('home', 0)
      assert.doesNotMatch(await read(), /₽|Приход/)
      console.log('operations ok', width)
    }
    assert.deepEqual(errors, [])

    await page.setViewport({ width: 1280, height: 940, hasTouch: true })
    await scene('files', 2)
    const fs = require('node:fs')
    const target = fs.mkdtempSync(path.join(process.env.TEMP || out, 'excel-'))
    const cdp = await page.createCDPSession()
    await cdp.send('Browser.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: target,
      eventsEnabled: true,
    })
    let completed = false
    cdp.on('Browser.downloadProgress', (x) => {
      if (x.state === 'completed') completed = true
      if (x.state !== 'inProgress') console.log(x.state, x.receivedBytes)
    })
    await act('export:template')
    for (let i = 0; i < 150 && !completed; i++)
      await new Promise((r) => setTimeout(r, 100))
    assert.ok(completed, 'Браузер не закончил скачивание шаблона')
    const template = fs.readdirSync(target).find((x) => x.endsWith('.xlsx'))
    assert.ok(template, 'Файл не получен ' + (await read()).slice(-180))
    await (await f.$('#xlsx')).uploadFile(path.join(target, template))
    await f.waitForSelector('[data-a=import]', { timeout: 10000 }).catch(async err => {
      console.error('После выбора шаблона', (await read()).slice(-450))
      throw err
    })
    await act('import')
    assert.match(await read(), /Гайка М6/)
    console.log('Excel OK')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
