const p = require('puppeteer-core'),
  path = require('node:path'),
  url = require('node:url'),
  assert = require('node:assert/strict')
const out = path.resolve(process.argv[2])
;(async () => {
  const b = await p.launch({
    executablePath:
      process.env.CHROME_BIN ||
      'C:/Users/Maxpi/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe',
    headless: true,
    args: ['--disable-background-networking'],
  })
  try {
    const errors = []
    const page = await b.newPage()
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.log(e.message)
    })
    await page.setViewport({ width: 1376, height: 900 })
    page.setDefaultTimeout(90000)
    const audit=path.join(out,'audit')
    if(process.argv.includes('--render')){
      const layouts=JSON.parse(require('node:fs').readFileSync(path.join(audit,'layouts.json'),'utf8'))
      await page.setViewport({width:360,height:752,deviceScaleFactor:1.5})
      for (const key of Object.keys(layouts.screens)){
        await page.goto(url.pathToFileURL(path.join(audit,key+'.html')).href)
        await page.screenshot({path:path.join(audit,key+'.png')})
      }
      return
    }
    await page.setViewport({width:1150,height:912})
    await page.goto(url.pathToFileURL(path.join(out,'Сравнение.html')).href+'#kitSteps')
    for (const key of ['kitSteps','listValues','docRules','priceSource','receiptForm','quantityField','qrEdit','barEdit','photoEdit','logoEdit','optionColor','rateDesk','kitTree']){
      const index=['kitSteps','listValues','docRules','priceSource','receiptForm','quantityField','qrEdit','barEdit','photoEdit','logoEdit','optionColor','rateDesk','kitTree'].indexOf(key)+144
      await page.select('#pick',String(index))
      await page.waitForFunction(()=>document.querySelector('#shot').naturalWidth===540 && document.querySelector('iframe').contentDocument?.querySelector('main')?.innerText.length>4)
      await page.evaluate(()=>document.querySelector('iframe').contentDocument.fonts.ready)
      console.log(key,await page.evaluate(()=>document.querySelector('iframe').contentDocument.body.innerText.slice(-74)))
      await page.screenshot({path:path.join(audit,key+'-screen.png')})
    }
    assert.deepEqual(errors,[])
  }finally{await b.close()}
})()
