const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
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
        const sel = '[data-a="' + a + '"]'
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
        await p.screenshot({ path: path.join(out, 'audit', 'archive-' + n + '-' + width + '.png') })
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('hb-stock-model-v1')))
      await scene('part')
      await hit('edit:0')
      await (
        await p.$('#image')
      ).uploadFile(path.resolve(__dirname, '../../apps/web/src/assets/hulk-logo.png'))
      await hit('applyPicture')
      await hit('savePart')
      await scene('backup')
      await hit('arcCheck')
      if (!(await p.$('dialog[open]'))) throw Error(await txt())
      await hit('shut')
      const target = fs.mkdtempSync(path.join(process.env.TEMP, 'stock-archive-'))
      await (
        await p.createCDPSession()
      ).send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: target })
      const get = async (a, ext) => {
        await hit(a)
        for (let i = 0; i < 60; i++) {
          const n = fs.readdirSync(target).find((n) => n.endsWith(ext))
          if (n) return path.join(target, n)
          await new Promise((r) => setTimeout(r, 120))
        }
        throw Error(a + (await txt()))
      }
      const json = await get('arcSave', '.json'),
        zip = await get('arcPhotos', '.zip')
      const copy = JSON.parse(fs.readFileSync(json))
      const choose = async (a, file) => {
        const picker = p.waitForFileChooser()
        await hit(a)
        await (await picker).accept([file])
      }
      await scene('part')
      await hit('edit:0')
      await hit('picGRemove')
      await hit('picGDeleted')
      await hit('savePart')
      assert.equal((await saved()).items[0].photo, '')
      await scene('backup')
      await shot('list')
      const image = async () => {
        await choose('arcReadPhotos', zip)
        await p.waitForSelector('dialog[open] [data-a=arcApply]')
      }
      await image()
      await shot('images')
      await hit('shut')
      assert.equal((await saved()).items[0].photo, '')
      await image()
      await hit('arcApply')
      await p.waitForSelector('.launchHome')
      assert.ok((await saved()).items[0].photo === copy.data.items[0].photo)
      assert.deepEqual((await saved()).docs, copy.data.docs)
      await scene('backup')
      const bad = path.join(target, 'bad.json')
      const before = await saved()
      const broken = structuredClone(copy)
      broken.data.docs[0].lines[0].p = 55555
      fs.writeFileSync(bad, JSON.stringify(broken))
      await choose('arcLoad', bad)
      await p.waitForFunction(() => document.body.innerText.includes('Ошибка в строке'))
      assert.deepEqual(await saved(), before)
      const cycle = structuredClone(copy)
      cycle.data.groups.push('Moto165','Parts165')
      cycle.data.folderInfo = Object.fromEntries(['Moto165','Parts165'].map((name,i)=>[name,{
        name, code:'', stores:[], parent:i?'Moto165':'Parts165', all:false
      }]))
      fs.writeFileSync(bad, JSON.stringify(cycle))
      await choose('arcLoad',bad)
      await p.waitForFunction(()=>document.body.innerText.includes('вложенность групп'))
      assert.deepEqual(await saved(), before)
      await choose('arcLoad', json)
      await p.waitForSelector('dialog[open] [data-a=arcApply]')
      await shot('confirm')
      await hit('arcApply')
      await p.waitForSelector('.launchHome')
      assert.deepEqual((await saved()).items, copy.data.items)
      assert.deepEqual((await saved()).docs, copy.data.docs)
      await scene('backup')
      await p.waitForFunction(() => document.querySelectorAll('[data-a^="snapshotInfo:"]').length === 2)
      await scene('backup', 1)
      assert.equal(await p.$('#arcInput'), null)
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
