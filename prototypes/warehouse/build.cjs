const fs = require('node:fs'),
  path = require('node:path')
const out = path.resolve(process.argv[2] || 'Халк байк CRM/outputs/warehouse-lab')
const nodeModules = path.join(out, 'node_modules')
const pkg = (n) => require(require.resolve(n, { paths: [out] }))
const base = (f) => fs.readFileSync(f).toString('base64')
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8')
let font = ''
for (let f of ['inter', 'manrope'])
  for (let s of ['latin', 'cyrillic'])
    font +=
      '@font-face{font-family:' +
      f +
      ';font-weight:100 900;src:url(data:font/woff2;base64,' +
      base(path.join(nodeModules, '@fontsource-variable', f, 'files', f + '-' + s + '-wght-normal.woff2')) +
      ') format("woff2");unicode-range:' +
      (s === 'latin'
        ? 'U+0000-024F,U+2000-209F,U+20BD,U+20AC,U+2100-214F,U+2190-23FF'
        : 'U+0400-052F,U+2116') +
      '}'
const logo = 'data:image/png;base64,' + base('apps/web/src/assets/hulk-logo.png')
const lib = pkg('lucide')
const icons = {}
for (const name of read('icons.txt').trim().split(/\s+/)) {
  const icon = lib[name]
  if (!icon) throw Error(name)
  icons[name] = icon[2]
    .map(
      ([el, a]) =>
        '<' +
        el +
        ' ' +
        Object.entries(a)
          .map(([k, v]) => k + '="' + v + '"')
          .join(' ') +
        '/>',
    )
    .join('')
}
const js = pkg('esbuild').buildSync({
  stdin: {
    contents:
      read('app.js') +
      '\n' +
      read('goods-search.js') + '\n' + read('folders.js') + '\n' + read('kit-combined.js') + '\n' + read('kit-receipt.js') + '\n' + read('currency.js') + '\n' + read('appearance.js') + '\n' + read('pictures.js') + '\n' +
      read('reader.js') + '\n' + read('external-reader.js') + '\n' +
      read('editor-tools.js') + '\n' + read('inventory-check.js') + '\n' + read('return-picker.js') + '\n' + read('returns.js') + '\n' + read('document-payments.js') + '\n' + read('archive.js') + '\n' + read('backup.js') + '\n' +
      read('warehouse-directory.js') + '\n' + read('rate-binding.js') + '\n' + read('extra.js') +
      '\n' +
      read('warehouse-ui.js') +
      '\n' +
      read('nested.js') +
      '\n' +
      read('document-output.js') + '\n' + read('document-batch.js') + '\n' + read('terminal.js') +
      '\n' +
      read('reorder.js') + '\n' + read('profit.js') + '\n' + read('costing.js') + '\n' + read('party-picker.js') + '\n' + read('party-journal.js') + '\n' + read('party-exchange.js') + '\n' + read('party-actions.js') + '\n' + read('directory.js') +
      '\n' +
      read('workshop.js') +
      '\n' +
      read('columns.js') +
      '\n' +
      read('printing.js') + '\n' + read('device.js') +
      '\n' + read('excel-images.js') + '\n' + read('file-preview.js') + '\n' + read('exchange.js') + '\n' + read('quantity.js')+'\n'+read('intro.js') + '\n' + read('onboarding.js') + '\nbootStock()',
    resolveDir: __dirname,
    sourcefile: 'warehouse.js',
  },
  bundle: true,
  write: false,
  platform: 'browser',
  minify: true,
  nodePaths: [nodeModules, path.join(out, 'decoder/node_modules')],
  legalComments: 'inline',
}).outputFiles[0].text
const license = fs.readFileSync(path.join(out,'decoder/node_modules/@zxing/library/LICENSE'),'utf8')
const zipLicense = fs.readFileSync(path.join(nodeModules,'fflate/LICENSE'),'utf8')
const src =
  '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>' +
  font +
  require('./appearance.cjs')(read('style.css') +
  read('terminal.css') + read('external-reader.css') +
  read('workshop.css') + read('goods-search.css') +
  read('printing.css') +read('profit.css') + read('device.css')+read('party-picker.css')+read('party-actions.css')+read('party-journal.css')+read('onboarding.css')+read('intro.css')+read('quantity.css') + read('document-payments.css') + read('exchange.css'))+read('appearance.css')+
  '</style><body><main></main><dialog></dialog><div id="toast" role="status"></div><script>window.logo=' +
  JSON.stringify(logo) +
  ';window.IC=' +
  JSON.stringify(icons) +
  ';' +
  '/*! ZXing JS 0.21.3 • https://github.com/zxing-js/library\n'+(license+'\nfflate\n'+zipLicense).replaceAll('*/','* /')+'*/\n'+
  js.replaceAll('</script', '<\\/script') +
  '</script></body></html>'
fs.writeFileSync(path.join(out, 'Терминал.html'), src)
const wrap = read('review.html')
  .replace('/*FONTS*/', font)
  .replace('LOGO_URL', logo)
  .replace('APP64', Buffer.from(src).toString('base64'))
fs.writeFileSync(path.join(out, 'Склад.html'), wrap)
console.log('Готово', wrap.length)
