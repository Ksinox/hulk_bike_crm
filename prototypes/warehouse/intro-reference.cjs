// Для локального отчёта. Используем только векторы и подписи из разобранного APK 385.
// Разметка отчёта не выдаётся за снимки эмулятора и не входит в приложение.
const path = require('node:path')
const out = path.resolve(process.argv[2])
const extract = String.raw`
from pathlib import Path
import xml.etree.ElementTree as ET, sys, json
root=Path(sys.argv[1])/'decoded-ui/res/drawable'
def vector(k):
 t=ET.parse(root/('onboarding_'+k+'.xml')).getroot()
 def get(v,n,d=''):
  return escape(v.get('{http://schemas.android.com/apk/res/android}'+n,d),quote=True)
 def col(x):return x[0]+x[3:]+x[1:3] if x.startswith('#') and len(x)==9 else x if x.startswith('#') else 'none'
 svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+get(t,'viewportWidth')+' '+get(t,'viewportHeight')+'" width="395">'
 for node in t.iter('path'):
  svg+='<path d="'+get(node,'pathData')+'" fill="'+col(get(node,'fillColor'))+'" fill-opacity="'+get(node,'fillAlpha','1')+'" stroke="'+col(get(node,'strokeColor'))+'" stroke-width="'+get(node,'strokeWidth','0')+'" stroke-linecap="round" stroke-linejoin="round"/>'
 return svg+'</svg>'
pages=[]
from html import escape
strings={v.get('name'):escape(v.text.strip('"')) for v in ET.parse(root.parent/'values-ru/strings.xml').getroot() if v.get('name','').startswith('onboarding_')}
for i,k in enumerate(['items','operations','prices','features']):
 key='onboarding_'+('features' if i==3 else 'slide'+str(i+1))
 s='<meta charset=utf-8><style>body{display:grid;place-items:center;align-content:center;gap:26px;margin:0;height:100vh;background:#00796b;color:white;text-align:center;padding:0 40px;font:24px/1.36 system-ui} b{font-size:32px;line-height:1.13;white-space:pre-line} small{font-size:18px;color:#d4fcf8}</style><small>Ресурсы APK · '+str(i+1)+' / 4</small>'+vector(k)+'<b>'+strings[key+'_title']+'</b><div>'+strings[key+'_description']+'</div>'
 pages.append(s)
print(json.dumps(pages))
`
const slides = JSON.parse(
  require('node:child_process').execFileSync('python', ['-', path.join(out, 'analysis')], {
    input: extract,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  }),
)
;(async () => {
  const b = await require('puppeteer-core').launch({ executablePath: process.env.CHROME_BIN })
  try {
    const w = await b.newPage()
    await w.setJavaScriptEnabled(false)
    await w.setViewport({ width: 540, height: 1128 })
    for (const [i, s] of slides.entries()) {
      await w.setContent(s)
      await w.screenshot({ path: path.join(out, 'audit', 'overview-xml' + i + '.png') })
    }
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
