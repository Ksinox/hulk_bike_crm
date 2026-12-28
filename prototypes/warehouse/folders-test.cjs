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
      p.setDefaultTimeout(7500)
      await p.setViewport({ width, height: width === 320 ? 596 : 850, hasTouch: width < 500 })
      await p.goto(require('url').pathToFileURL(path.join(out, 'Терминал.html')).href)
      const scene = (k, r = 2) => p.evaluate((k, r) => window.demo(k, r), k, r)
      const hit = async (a) => {
        const selector = a.startsWith('!') ? a.slice(1) : '[data-a="' + a + '"]'
        try {
          await p.waitForSelector(selector, { visible: true })
          await p.$eval(selector, (el) => el.scrollIntoView({ block: 'center' }))
          await p[width < 500 ? 'tap' : 'click'](selector)
        } catch (err) {
          console.error(a, await p.evaluate(() => document.body.innerText.slice(-250)))
          throw err
        }
      }
      const shot = async (n) => {
        await new Promise((r) => setTimeout(r, 140))
        await p.screenshot({ path: path.join(out, 'audit', 'folder-' + n + '-' + width + '.png') })
        assert.equal(
          await p.evaluate(() =>
            [document.documentElement, ...document.querySelectorAll('dialog[open],.pad')].every(
              (el) => el.clientWidth >= el.scrollWidth - 1,
            ),
          ),
          true,
          n,
        )
      }
      const db = () => p.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))

      await scene('catalog')
      const add = async (name) => {
        await hit('folderAdd')
        await p.type('main [name=name]', name)
      }
      const text = () => p.$eval('main', (e) => e.innerText)
      const action = async (i, k) => {
        await hit('folderActions:' + i)
        await hit('!dialog [data-a="folder' + k + ':' + i + '"]')
      }
      await add('Moto165')
      await shot('new')
      await hit('!.folderForm [name=all]')
      await hit('folderSave')
      assert.match(await text(), /хотя бы один склад/)
      await shot('warning')
      await hit('!.folderForm [name=wh0]')
      await hit('folderPalette')
      await shot('palette')
      await hit('folderTint:1')
      await hit('folderCode')
      await hit('folderGenerate:12')
      await hit('folderSave')
      const parent = (await db()).groups.indexOf('Moto165')
      assert(parent >= 0)
      const start = await db()
      assert.deepEqual(start.folderInfo.Moto165.stores, [0])
      assert.match(start.folderInfo.Moto165.code, /^\d{12}$/)
      await shot('catalog')
      await hit('folderOpen:' + parent)
      await add('Moto165')
      assert(!(await p.$('.folderStores')))
      await hit('folderSave')
      assert.match(await text(), /уже есть/)
      await p.$eval('main [name=name]', (e) => (e.value = 'Parts165'))
      await hit('folderSave')
      const child = (await db()).groups.indexOf('Parts165')
      assert.equal((await db()).folderInfo.Parts165.parent, 'Moto165')
      await shot('child')
      await p.keyboard.press('Escape')
      await action(parent, 'Remove')
      assert.match(await p.$eval('dialog', (e) => e.innerText), /вложенные группы/)
      await hit('shut')
      await action(parent, 'Move')
      assert(!(await p.$('[data-a="folderTarget:' + parent + ':' + child + '"]')))
      await hit('shut')
      if (width < 500) {
        const row = await p.$('[data-a="part:0"]')
        await row.scrollIntoView()
        const { x, y } = await row.boundingBox()
        await p.touchscreen.touchStart(x + 80, y + 22)
        await p.waitForSelector('dialog[open] .holdActions')
        await p.touchscreen.touchEnd()
        await new Promise((resolve) => setTimeout(resolve, 240))
        assert.ok(await p.$('dialog[open] .holdActions'), 'Отпускание после удержания не выбирает действие')
      } else await hit('actions:0')
      await hit('!dialog [data-a="regroup:0"]')
      await p.waitForSelector('dialog [name=cat]')
      await p.select('dialog [name=cat]', 'Parts165')
      await hit('!dialog [type=submit]')
      assert.equal((await db()).items[0].cat, 'Parts165')
      assert(!(await p.$('[data-a="part:0"]')))
      await hit('findList')
      await p.type('#search', start.items[0].name)
      assert(await p.$('[data-a="part:0"]'))
      assert(!(await p.$('#folders .gesture')))
      await p.keyboard.press('Escape')
      await hit('folderOpen:' + parent)
      await hit('folderOpen:' + child)
      await shot('inside')
      assert(await p.$('[data-a="part:0"]'))
      await hit('edit')
      assert.equal(await p.$eval('main [name=cat]', (e) => e.value), 'Parts165')
      await scene('catalog')
      await hit('folderOpen:' + parent)
      await action(child, 'Move')
      await hit('folderTarget:' + child + ':-1')
      await shot('move')
      await hit('folderCommitMove:' + child + ':-1')
      const state = await db()
      assert.equal(state.folderInfo.Parts165.parent, '')
      assert.deepEqual(state.folderInfo.Parts165.stores, [0])
      assert.deepEqual(state.docs, start.docs)
      assert.deepEqual(
        state.items,
        start.items.map((p, i) => (i ? p : { ...p, cat: 'Parts165' })),
      )
      await p.keyboard.press('Escape')
      await action(child, 'Remove')
      assert.match(await p.$eval('dialog', (e) => e.innerText), /перенесите товары/)
      await hit('shut')
      await action(parent, 'Remove')
      await hit('folderDelete:' + parent)
      assert(!(await db()).groups.includes('Moto165'))
      await scene('catalog', 0)
      assert(!(await p.$('[data-a=folderAdd]')))
      assert(!(await p.$('[data-a^="folderActions:"]')))
      await p.focus('[data-a="folderOpen:' + parent + '"]')
      await p.keyboard.press('Enter')
      assert(await p.$('[data-a="part:0"]'))
      await p.keyboard.press('Escape')
      assert(await p.$('#folders .line'))
      assert.deepEqual(errors, [])
      console.log(width, 'OK')
      await ctx.close()
    }
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
