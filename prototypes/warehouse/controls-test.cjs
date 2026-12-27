// Проверка кнопок в изолированных учебных примерах. Не вызывает системные операции.
const fs = require('node:fs'),
  path = require('node:path')
const out = path.resolve(process.argv[2])
;(async () => {
  const b = await require('puppeteer-core').launch({
    executablePath: process.env.CHROME_BIN,
    headless: true,
    args: ['--disable-background-networking'],
    protocolTimeout: 600000,
  })
  try {
    const page = await b.newPage(),
      errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.setViewport({ width: 1366, height: 900 })
    await page.goto(require('node:url').pathToFileURL(path.join(out, 'Сравнение.html')).href, {
      timeout: 60000,
    })
    const report = await page.evaluate(async () => {
      const results = [],
        seen = new Set()
      async function loadShot(i) {
        const select = document.querySelector('#pick')
        select.selectedIndex = i
        select.dispatchEvent(new Event('change'))
        const fr = document.querySelector('iframe')
        if (!fr.contentWindow?.demo)
          await new Promise((ok, err) => {
            const timer = setTimeout(() => err(Error('Загрузка шага ' + i)), 20000)
            fr.addEventListener(
              'load',
              () => {
                clearTimeout(timer)
                ok()
              },
              { once: true },
            )
          })
        const doc = fr.contentDocument
        if (!doc.querySelector('main')?.innerText.trim()) throw Error('Пустой пример ' + i)
        return doc
      }
      const visible = (d) =>
        [
          ...(d.querySelector('dialog[open]') || d.querySelector('main')).querySelectorAll(
            'button,input,select,textarea,[role=button]',
          ),
        ].filter((el) => el.getClientRects().length && el.type !== 'hidden')
      const signature = (d) =>
        [
          d.querySelector('main').innerText,
          d.querySelector('dialog')?.innerText,
          d.querySelector('dialog')?.open,
          d.querySelector('#toast')?.innerText,
          d.activeElement?.outerHTML.slice(0, 90),
          Array.from(d.querySelectorAll('input,select,textarea'), (x) => [x.value, x.checked].join(':')).join(
            '|',
          ),
          Array.from(
            d.querySelectorAll('button.on,[aria-pressed=true],button.selected'),
            (x) => x.dataset.a,
          ).join('|'),
        ].join('|')
      for (let i = 0; i < document.querySelector('#pick').length; i++) {
        let d = await loadShot(i)
        const meta = {
          name: document.querySelector('#pick').selectedOptions[0].textContent,
          key: location.hash,
          controls: [],
        }
        results.push(meta)
        let reload = false
        const els = visible(d)
        for (let j = 0; j < els.length; j++) {
          const el = els[j]
          const action =
            el.getAttribute('data-a') ||
            el.dataset.tog ||
            el.name ||
            el.form?.dataset.form ||
            el.id ||
            el.type
          const caption = (
            el.getAttribute('aria-label') ||
            el.innerText ||
            el.title ||
            el.labels?.[0]?.innerText ||
            el.placeholder ||
            ''
          )
            .trim()
            .replace(/\s+/g, ' ')
            .slice(0, 72)
          const test = { action, caption }
          meta.controls.push(test)
          const unique = (el.dataset.a || el.form?.dataset.form || caption).replace(/:\d+$/, ':#')
          if (el.disabled) {
            test.state = 'disabled'
            continue
          }
          if (el.tagName !== 'BUTTON') {
            test.state = 'field'
            continue
          }
          if (
            !unique ||
            /^(print|export|template|camera|readProduct|photo|share|mic|upload|saveLines|download|import|previewlabels|snapshot|backup|file)/i.test(
              action,
            )
          ) {
            test.state = 'separate'
            continue
          }
          if (seen.has(unique)) {
            test.state = 'repeat'
            continue
          }
          if (reload) d = await loadShot(i)
          const current = visible(d)[j]
          if (!current || el.dataset.a !== current.dataset.a) {
            test.state = 'dynamic'
            continue
          }
          reload = true
          seen.add(unique)
          d.defaultView.addEventListener('error', (e) => (test.error = e.message))
          const before = signature(d)
          current.click()
          await new Promise((r) => setTimeout(r, 25))
          test.state = signature(d) === before ? 'review' : 'changed'
        }
      }
      return results
    })
    const flat = report.flatMap((e) => e.controls)
    if (flat.length < report.length) throw Error('Не видны кнопки примеров')
    fs.writeFileSync(path.join(out, 'audit', 'controls.json'), JSON.stringify({ report, errors }, null, 2))
    console.log(
      'scenes',
      report.length,
      'controls',
      flat.length,
      'types',
      flat.reduce((r, x) => ((r[x.state] = (r[x.state] || 0) + 1), r), {}),
    )
    console.log(
      'review',
      flat
        .filter((x) => x.state === 'review')
        .map((x) => x.action)
        .join(', '),
    )
    console.log('errors', errors.slice(0, 8))
    if (errors.length) process.exitCode = 1
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
