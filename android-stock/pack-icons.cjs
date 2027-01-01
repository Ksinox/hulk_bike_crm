// Reuse the exact launcher glyphs from the prototype. Only the resulting PNGs
// are consumed by Android ImageViews, including before the first network call.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const sharp=require('sharp')
const [src,target]=process.argv.slice(2)
const context=vm.createContext({})
for(const file of ['icons.js','screens.js'])vm.runInContext(fs.readFileSync(path.join(src,file),'utf8'),context)
const source=vm.runInContext('({ launchSymbol, I })',context)
const board={catalog:'Boxes',docs:'History',reports:'ChartNoAxesCombined',create:'Plus',
  'new:inc':'Plus','new:sale':'Minus',scan:'ScanBarcode',return:'RotateCcw',basket:'ShoppingBasket'}
const tools={drawer:'Menu',profile:'UserRound',down:'ChevronDown',desk:'Boxes',
  'new:move':'ArrowUpRight',update:'RefreshCw',testProfile:'UserRound',
  close:'X',retry:'RotateCcw',manual:'Keyboard',ok:'Check',right:'ChevronRight',user:'UserRound'}
async function render(key,svg,color){
  const source=svg.replace(/ (width|height)="[0-9]+"/g,'')
    .replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" ')
    .replaceAll('currentColor',color).replaceAll('var(--blue)','#2057e5')
  await sharp(Buffer.from(source)).png().toFile(path.join(target,key.replace(':','_')+'.png'))
}
;(async()=>{
  fs.mkdirSync(target,{recursive:true})
  for(const [key,icon] of Object.entries(board))await render(key,source.launchSymbol(key,icon),'#fff')
  for(const [key,icon] of Object.entries(tools))await render(key,source.I(icon),'#fff')
})().catch(err=>{console.error(err);process.exitCode=1})
