const assert = require('node:assert/strict')
const path = require('node:path')
const out = path.resolve(process.argv[2])
;(async () => {
  const b = await require('puppeteer-core').launch({ executablePath: process.env.CHROME_BIN, headless: true })
  try {
    for (const width of [390, 320, 1280]) {
      const ctx = await b.createBrowserContext(),
        p = await ctx.newPage(),
        errors = []
      p.on('pageerror', (err) => {
        errors.push(err.message)
        console.log(err.message)
      })
      await p.setViewport({ width, height: width === 320 ? 596 : 850, hasTouch: width < 500 })
      p.setDefaultTimeout(5000)
      await p.goto(require('url').pathToFileURL(path.join(out, 'Терминал.html')).href)
      const scene = (k, r = 2) => p.evaluate((k, r) => window.demo(k, r), k, r)
      const txt = () => p.evaluate(() => document.body.innerText.slice(-450))
      const hit = async (a) => {
        const sel = a.startsWith('!') ? a.slice(1) : '[data-a="' + a + '"]'
        try {
          await p.waitForSelector(sel, { visible: true })
          await p.$eval(sel, (b) => b.scrollIntoView({ block: 'center' }))
          await p[width < 500 ? 'tap' : 'click'](sel)
        } catch (e) {
          console.error(a, await txt())
          throw e
        }
      }
      const shot = async (n) => {
        await new Promise((r) => setTimeout(r, 150))
        await p.screenshot({ path: path.join(out, 'audit', 'goods-lookup-' + n + '-' + width + '.png') })
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))

      await scene('priceset')
      await p.type('dialog [name=name]', 'Опт')
      await hit('!dialog [type=submit]')
      const base = await saved()
      base.groups.push('Moto179', 'Parts179', 'Other179')
      base.folderInfo = {
        Moto179: { name: 'Moto165', parent: '' },
        Parts179: { name: 'Parts165', parent: 'Moto179' },
        Other179: { name: 'Закрытый склад', parent: '', stores: [1], all: false },
      }
      Object.assign(base.items[0], {
        name: 'NGK CR7HSA',
        sku: 'CR7HSA',
        alt: 'AA179',
        note: 'Медный электрод',
      })
      Object.assign(base.items[1], {
        name: 'CR7-Test',
        tags: 'Jog, Тест',
        note: base.items[0].code,
        field179: 'Оригинал',
      })
      Object.assign(base.items[2], { tags: 'Тест', cat: 'Parts179' })
      Object.assign(base.items[3], { cat: 'Other179', name: 'CR7-Secret', tags: 'Скрыто' })
      base.columns = [
        {
          scope: 'goods',
          id: 'field179',
          name: 'Марка детали',
          enabled: true,
          kind: 'Список значений',
          options: ['Оригинал', 'Аналог, белый'],
        },
      ]
      for (const field of Object.keys(base.settings))
        if (field.startsWith('lesson') || field.startsWith('coach')) delete base.settings[field]
      await p.evaluate((db) => localStorage.setItem('hb-stock-model-v1', JSON.stringify(db)), base)
      await p.reload()
      const wait = async () =>
        p.evaluate(() =>
          Promise.all(
            document
              .getAnimations()
              .filter((x) => x.effect.getTiming().iterations !== Infinity)
              .map((a) => a.finished.catch(() => {})),
          ),
        )
      const action = async (a) => {
        await hit(a)
        await wait()
      }
      const counts = () =>
        p.$$eval('#results [data-a^="part:"],#priceResults [data-a^="rate:"]', (els) =>
          els.map((x) => +x.dataset.a.split(':')[1]).sort(),
        )
      const search = async (q) => {
        await p.focus('#search')
        await p.$eval('#search', (e) => e.select())
        await p.keyboard.press('Backspace')
        if (q) await p.type('#search', q)
      }
      const filter = async (i) => {
        await action('filters')
        await action('lookupBy:' + i)
      }
      await scene('catalog')
      await action('findList')
      await action('filters')
      await shot('filters')
      await action('lookupBy:1')
      await search('CR7 Test')
      assert.deepEqual(await counts(), [1])
      await shot('words')
      await action('filters')
      await action('!dialog [data-lookup=exact]')
      await p.keyboard.press('Escape')
      await wait()
      assert.deepEqual(await counts(), [])
      await search('CR7')
      assert.deepEqual(await counts(), [0, 1])
      await shot('phrase')
      await filter(2)
      await search('CR7')
      assert.deepEqual(await counts(), [0])
      await filter(3)
      await search('aa179')
      assert.deepEqual(await counts(), [0])
      await filter(4)
      await search('электрод')
      assert.deepEqual(await counts(), [0])
      await filter(5)
      await action('lookupChoose')
      await shot('tags')
      assert(!(await p.$eval('dialog', (d) => d.textContent.includes('Скрыто'))))
      await p.evaluate(() => {
        window.SpeechRecognition = class {
          start() {
            this.onresult({ results: [[{ transcript: 'Jog' }]] })
          }
        }
      })
      await action('!dialog [data-a=mic]')
      assert.equal(await p.$eval('#lookupFilter', (e) => e.value), 'Jog')
      await action('!dialog .lookupRows button:not([hidden])')
      await shot('checked')
      await action('lookupApply')
      assert.deepEqual(await counts(), [1])
      await shot('matches')
      await action('part:1')
      await action('back')
      assert.deepEqual(await counts(), [1])
      await action('lookupClear')
      await filter(6)
      await action('lookupChoose')
      await action('lookupPick:0')
      assert.deepEqual(await counts(), [1])
      await filter(1)
      const idx = base.groups.indexOf('Moto179')
      await action('folderOpen:' + idx)
      await search('CR7')
      assert.deepEqual(await counts(), [0, 1])
      await action('filters')
      await action('!dialog [data-lookup=local]')
      await action('shut')
      assert.deepEqual(await counts(), [])
      await search('Parts')
      assert(await p.$('[data-a="folderOpen:' + (idx + 1) + '"]'))
      await shot('scope')
      await search('missing')
      await action('resetfilter')
      await action('filters')
      assert.equal(await p.$eval('[data-lookup=local]', (e) => e.checked), false)
      assert.equal(await p.$eval('[data-a="lookupBy:0"]', (e) => e.getAttribute('aria-pressed')), 'true')
      await action('shut')
      await scene('home')
      await action('new:sale')
      await action('additems')
      await filter(1)
      await search('CR7')
      assert.deepEqual(
        await p.$$eval('#results [data-a^="line:"]', (els) =>
          els.map((e) => Number(e.dataset.a.split(':')[1])).sort(),
        ),
        [0, 1],
      )
      await shot('choose')
      await scene('prices')
      await action('pricetab:1')
      await shot('rate')
      await action('rateEnter:' + idx)
      await action('rateEnter:' + (idx + 1))
      assert.deepEqual(await counts(), [2])
      await shot('subgroup')
      await action('back')
      await action('rateFolder:-1')
      await action('rateFlat')
      assert(!(await counts()).includes(3))
      await search('CR7')
      assert.deepEqual(await counts(), [0, 1])
      await shot('search')
      await action('rate:0')
      await p.$eval('dialog [name=value]', (e) => (e.value = 426))
      await action('!dialog button[type=submit]')
      assert.equal((await saved()).rates[0].values[0], 426)
      assert.equal((await saved()).items[0].sell, base.items[0].sell)
      assert.equal(await p.$eval('#search', (e) => e.value), 'CR7')
      await search('')
      await action('scan')
      await action('manual')
      await p.type('dialog [name=code]', base.items[0].code)
      await p.keyboard.press('Enter')
      await wait()
      assert.deepEqual(await counts(), [0])
      await shot('scanned')
      await p.evaluate(() => (window.print = () => {}))
      await action('print')
      assert.equal((await p.$$('.printonly tbody tr')).length, 1)
      assert.match(await p.$eval('.printonly', (x) => x.innerText), /426/)
      const folder = require('fs').mkdtempSync(path.join(out, 'lookup-'))
      const cdp = await p.createCDPSession()
      await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder })
      await action('export:price')
      for (
        let i = 0;
        i < 80 &&
        !require('fs')
          .readdirSync(folder)
          .some((x) => x.endsWith('.xlsx'));
        i++
      )
        await new Promise((r) => setTimeout(r, 90))
      const xls = require('fs')
        .readdirSync(folder)
        .find((x) => x.endsWith('.xlsx'))
      assert(xls)
      const read = require(require.resolve('read-excel-file/node', { paths: [out] }))
      const table = await (read.default || read)(path.join(folder, xls))
      assert.equal(table.length, 2)
      assert.equal(table[1][2], 426)
      await action('lookupClear')
      await search('abcdnotfound')
      assert(await p.$('[data-a="export:price"]:disabled'))
      await shot('empty')
      await action('lookupClear')
      await filter(5)
      await action('lookupChoose')
      await action('lookupPick:0')
      await action('lookupApply')
      assert.deepEqual(await counts(), [1])
      await p.keyboard.press('Escape')
      await wait()
      assert((await counts()).length > 1)
      await scene('prices', 0)
      assert(!(await p.$('[data-a="pricetab:1"]')))
      assert.deepEqual((await saved()).docs, base.docs)
      assert.deepEqual((await saved()).items, base.items)
      assert.deepEqual(errors, [])
      console.log(width, 'OK filters, scope, scan, price, print, Excel')
      await ctx.close()
    }
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
