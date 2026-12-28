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
    await page.goto(url.pathToFileURL(path.join(out, 'Сравнение.html')).href)
    const wait = async () => {
      await page.waitForFunction(
        () =>
          document.querySelector('#shot').naturalWidth === 540 &&
          document.querySelector('iframe').contentDocument?.querySelector('main')?.innerText.length > 4,
        { timeout: 7500 },
      )
    }
    const screen = (name) =>
      page.screenshot({ path: path.join(out, 'compare', name + '.png'), fullPage: true })
    await wait()
    await screen('wide')
    await page.keyboard.press('ArrowRight')
    await wait()
    assert.equal(await page.$eval('#pick', (el) => el.value), '1')
    await page.keyboard.press('ArrowLeft')
    await wait()
    const n = await page.$$eval('#pick option', (els) => els.length)
    for (const width of [1376, 390]) {
      if (width === 390) {
        await page.setViewport({ width, height: 844, hasTouch: true, isMobile: true })
        await page.tap('#right')
      }
      for (let i = 0; i < n; i++) {
        await page.select('#pick', String(i))
        await wait()
        const state = await page.evaluate(() => {
          const f = document.querySelector('iframe').contentDocument
          return {
            text: (f.querySelector('dialog[open]') || f.querySelector('main')).innerText + (f.querySelector('[data-guide]')?.innerText || ''),
            overflow: Math.max(
              f.documentElement.scrollWidth - f.documentElement.clientWidth,
              document.documentElement.scrollWidth - document.documentElement.clientWidth,
            ),
          }
        })
        if (width === 1376) console.log(i + 1, state.text.replace(/\s+/g, ' ').slice(0, 66))
        const sample = await page.evaluate(() => document.querySelector('iframe').dataset.comparison)
        const find = {
          statusDefault:'Статус нового документа',
          payList:'Осталось оплатить',
          payNew:'Записать оплату',
          payFix:'Причина изменения',
          docPeriod:'Период',
          docOnly:'Приход',
          docPending:'TEST-164',
          incJournal:"Приходные",
          vendorJournal:"Возврат поставщику",
          newVendorJournal:"Свойства документа",
          saleJournal:"Расходные",
          buyerJournal:"Возврат покупателя",
          newBuyerJournal:"Свойства документа",
          multiCheck:"Выбрано: 2",
          multiSheet:"Отдельный файл",
          multiPrint:"Выберите шаблон",
          multiAction:"Открыть",
          multiDelete:"TEST-164",
          kitTogether:"Сборка одним документом",
          kitResult:"Состав сборки",
          partyQuick:'Документы контрагента',
          partyEdit:'Данные покупателя',
          partyPhone:'WhatsApp Business',
          partyEmpty:'Нет документов',
          partyHistory:'Возврат покупателя',
          partyOrders:'Скрыть заказы',
          partyExcel:'Выберите действие',
          partyNet:'590',
          pickSale:'Выберите покупателя',
          contactSwipe:"HB224",
          contactHidden:"Vendor232",
          contactDelete:"Удалить",
          contactGuard:"Нельзя удалить",
          contactExport:"Экспорт в Excel",
          contactLetter:"Столбец Excel",
          contactSave:"Выберите действие",
          contactImport:"Предпросмотр файла",
          contactAssign:"Столбец A",
          contactDuplicate:"Уже есть",
          guideGesture:"Быстрые действия",
          guidePeople:"Дополнительные функции",
          importSkip:"Больше не показывать",
          importBuyerMap:"Столбцы файла",
          importSupplierMap:"Столбцы файла",
          importAsk:"Настроить столбцы",
          importPrefs:"Сначала выбрать столбцы",
          pickList:'HB224',
          pickQuick:'Документы контрагента',
          pickTools:'Импорт из контактов',
          pickNew:'Добавить покупателя',
          pickBuyer:'HB232',
          pickClear:'Убрать покупателя из документа',
          pickChange:'HB232',
          pickInc:'Выберите поставщика',
          pickVendor:'Vendor232',
          pickDuplicate:'с таким названием',
          priceBuyer:"Прайс-лист",
          priceStoreEdit:"Изменить склад",
          priceClose:"Закрыть без сохранения?",
          storeSwipe:"Основной склад",
          storeGuard:"Склад нельзя удалить",
          qtyControl:'Знаков после запятой',
          qtyAllow:'Разрешить отрицательный остаток',
          qtyZero:'CR7-Test',
          qtyNegative:'-1 шт.',
          qtyBlocked:'Недостаточно товара',
          qtyPrecision:'1,2345678901',
          qtyFraction:'CR7-Test',
          qtyStock:'0,1234567891',
          intro0: 'Что есть на складе',
          intro1: 'Как меняется остаток',
          intro2: 'Цены и прибыль',
          intro3: 'Печать и копии',
          findWhere: 'Точное совпадение',
          findTags: 'Выберите метки',
          findTagged: 'CR7-Test',
          findWords: 'CR7-Test',
          findExact: 'Ничего не найдено',
          findLocal: 'Ничего не найдено',
          findFolders: 'Parts165',
        }
        if (sample === 'partyHistory' || sample === 'partyNet') {
          const journal = await page.$eval('iframe', el => {
            const frame = el.contentDocument
            return {
              ids: Array.from(frame.querySelectorAll('[data-a^="doc:"]'), e => e.dataset.a),
              totals: Array.from(frame.querySelectorAll('.partyBalance b'), el => el.textContent.replace(/[^0-9]/g, '')),
            }
          })
          const net = sample === 'partyNet'
          assert.deepEqual(journal.ids, net ? ['doc:212', 'doc:211', 'doc:210'] : ['doc:211', 'doc:210'])
          assert.deepEqual(journal.totals, net ? ['900', '310', '590'] : ['0', '0', '0'])
        }
        if (find[sample] && !state.text.includes(find[sample]))
          errors.push(sample + ' ' + state.text.slice(0, 90))
        if (state.overflow > 1) errors.push('overflow ' + width + ' ' + i)
        if (i === 7 || i === 10) await screen('page' + i + '-' + width)
        if (i === 7 && !state.text.includes('2 шт')) errors.push('qty')
        if (sample === 'multiDelete') {
          const frame = page.frames().find((item) => item.parentFrame() === page.mainFrame())
          await frame.type('[name=why]', 'Проверка отмены')
          // В макете телефон масштабируется через transform. Нажимаем по видимому центру кнопки.
          const { x, y } = await page.$eval('iframe', (screen) => {
            const box = screen.getBoundingClientRect()
            const button = screen.contentDocument.querySelector('dialog[open] [type=submit]').getBoundingClientRect()
            return {
              x: box.left + (button.x + button.width / 2) * box.width / screen.offsetWidth,
              y: box.top + (button.y + button.height / 2) * box.height / screen.offsetHeight,
            }
          })
          if (width === 390) await page.touchscreen.tap(x, y)
          else await page.mouse.click(x, y)
          await frame.waitForFunction(() => !document.querySelector('dialog[open]'), { timeout: 5000 })
          assert.doesNotMatch(await frame.evaluate(() => document.body.innerText), /TEST-164|000127/)
        }
        if (i === 10 && !state.text.includes('10 шт')) errors.push('balance ' + state.text.slice(0, 100))
        if (i === 10 && (!/\+12 шт/.test(state.text) || !/-2 шт/.test(state.text)))
          errors.push('movements ' + state.text)
      }
    }
    await page.setViewport({ width: 320, height: 680, hasTouch: true, isMobile: true })
    await page.tap('#left')
    await page.tap('#next')
    await wait()
    await screen('small')
    assert.equal(await page.$eval('#pick', (el) => el.value), '0')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.deepEqual(errors, [])
    console.log('OK', n)
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
