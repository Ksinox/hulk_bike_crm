import {phoneText,destination,coded,qrSVG,drawQR} from './rental.js'
import {zipSync,strToU8} from 'three/examples/jsm/libs/fflate.module.js'
import {canvas} from './art.js'
import {slots,ids,visibleLayers} from './stickers.js'


// Приближение развёртки по длинам сечений сетки C++. Это не заводские лекала.
function flatten(part,geometry){
  const {position:p,uv}=geometry.attributes
  const x=new Float64Array(p.count),y=new Float64Array(p.count)
  const dist=(i,j)=>1000*Math.hypot(p.getX(i)-p.getX(j),p.getY(i)-p.getY(j),p.getZ(i)-p.getZ(j))
  if(part.startsWith('Mirror')){
    for(let i=0;i<p.count;i++){x[i]=uv.getX(i)*128;y[i]=uv.getY(i)*104}
  }else{
    let cols=1
    while(cols<p.count&&uv.getX(cols)>0)cols++
    const rows=p.count/cols
    if(!Number.isInteger(rows)||rows<2)throw Error('Неизвестная сетка '+part)
    const mid=Math.floor(cols/2),row=Math.floor(rows/2)*cols
    if(['Nose','Rear','Cowl'].includes(part)){
      for(let j=0;j<p.count;j+=cols){
        const center=j+mid
        const base=j?y[center-cols]+dist(center,center-cols):0
        for(let i=j+1;i<j+cols;i++)x[i]=x[i-1]+dist(i,i-1)
        const offset=x[center]
        for(let i=j;i<j+cols;i++){
          x[i]-=offset
          y[i]=base+(uv.getY(i)-uv.getY(center))*(part==='Nose'?590:0)
        }
      }
    }else{
      let length=0
      for(let col=0;col<cols;col++){
        const center=row+col
        if(col)length+=dist(center,center-1)
        for(let i=col+cols;i<p.count;i+=cols)y[i]=y[i-cols]+dist(i,i-cols)
        const offset=y[center]+1000*p.getY(center)
        for(let i=col;i<p.count;i+=cols){
          x[i]=length
          y[i]-=offset
        }
      }
    }
  }
  const left=Math.min(...x),top=Math.min(...y)
  return {x:x.map(n=>n-left),y:y.map(n=>n-top),w:Math.max(...x)-left,h:Math.max(...y)-top}
}
// Растеризация тех же треугольников, что у модели. Пропуски сетки остаются прозрачными.
export function panel(part,{geometry,texture},limit=2400){
  const {x,y,w,h}=flatten(part,geometry)
  const k=Math.min(6,Math.max(texture.width/w,texture.height/h),limit/Math.max(w,h))
  const width=Math.ceil(w*k),height=Math.ceil(h*k)
  const c=canvas(width,height),image=c.createImageData(width,height)
  const dst=new Uint32Array(image.data.buffer)
  const W=texture.width,H=texture.height
  const src=new Uint32Array(texture.getContext('2d').getImageData(0,0,W,H).data.buffer)
  const {uv}=geometry.attributes,index=geometry.index
  for(let i=0;i<index.count;i+=3){
    const a=index.getX(i),b=index.getX(i+1),d=index.getX(i+2)
    const ax=x[a]*k,ay=y[a]*k,bx=x[b]*k,by=y[b]*k,dx=x[d]*k,dy=y[d]*k
    const det=(bx-ax)*(dy-ay)-(dx-ax)*(by-ay)
    if(Math.abs(det)<1e-8)continue
    const U=uv.getX(a),V=uv.getY(a),ub=uv.getX(b)-U,vb=uv.getY(b)-V,ud=uv.getX(d)-U,vd=uv.getY(d)-V
    const right=Math.ceil(Math.max(ax,bx,dx)),bottom=Math.ceil(Math.max(ay,by,dy))
    for(let j=Math.floor(Math.min(ay,by,dy));j<bottom;j++){
      for(let l=Math.floor(Math.min(ax,bx,dx));l<right;l++){
        const m=((l+.5-ax)*(dy-ay)-(j+.5-ay)*(dx-ax))/det
        const n=((bx-ax)*(j+.5-ay)-(by-ay)*(l+.5-ax))/det
        if(m<-.00001||n<-.00001||m+n>1.00001)continue
        const u=Math.min(W-1,Math.max(0,Math.floor((U+m*ub+n*ud)*W)))
        const v=Math.min(H-1,Math.max(0,Math.floor((V+m*vb+n*vd)*H)))
        dst[j*width+l]=src[v*W+u]
      }
    }
  }
  c.putImageData(image,0,0)
  return {image:c.canvas,w,h,k}
}
const bytes=data=>Uint8Array.from(atob(data.split(',')[1]),ch=>ch.charCodeAt(0))
function physicalPNG(surface,k){
  const input=bytes(surface.toDataURL())
  const out=new Uint8Array(input.length+21)
  out.set(input.subarray(0,33))
  const v=new DataView(out.buffer,33)
  v.setUint32(0,9);v.setUint32(4,0x70485973)
  v.setUint32(8,Math.round(k*1000));v.setUint32(12,Math.round(k*1000));v.setUint8(16,1)
  let crc=-1
  for(let i=4;i<17;i++){
    crc^=v.getUint8(i)
    for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)
  }
  v.setUint32(17,~crc)
  out.set(input.subarray(33),54)
  return out
}
function proof(viewer,rows,state){
  const g=canvas(1654,2339)
  g.fillStyle='white';g.fillRect(0,0,1654,2339)
  function label(x,y,size,str,bold=false){
    g.fillStyle='#161a1c';g.font=(bold?'bold ':'')+size+'px Arial';g.fillText(str,x,y)
  }
  label(78,100,51,'HULK BIKE     /     YAMAHA JOG  CE50',true)
  label(78,165,32,'Карта оклейки    •    '+state.paint.toUpperCase()+'    •    Макет для согласования')
  viewer.proof().forEach((img,i)=>{
    const x=70+i%2*770,y=195+Math.floor(i/2)*550
    g.fillStyle='#f0f2f4';g.fillRect(x,y,744,532)
    g.drawImage(img,x+38,y,668,532)
    label(x+12,y+36,23,['Левый борт','Правый борт','Клюв','Сзади'][i],true)
  })
  label(78,1355,34,'Деталь',true);label(690,1355,34,'Компоновка',true);label(1270,1355,32,'Размер, ≈ мм',true)
  rows.forEach(({id,name,layout,w,h},i)=>{
    const y=1416+i*57
    label(78,y,28,id+'   /   '+name)
    g.save();g.beginPath();g.rect(690,y-32,546,44);g.clip();label(690,y,28,layout);g.restore()
    label(1270,y,28,Math.round(w)+' × '+Math.round(h))
  })
  if(rows.some(row=>row.layout.includes('QR')))label(78,2050,25,'Аренда    '+phoneText(state)+'   /   QR    '+destination(state).slice(0,57))
  label(78,2105,33,'Проверить размеры и форму по реальным деталям до печати.',true)
  label(78,2164,28,'PNG в RGB. Геометрия восстановлена по фотографиям. Подготовить вылеты и контур реза.')
  label(78,2212,28,'Сверить отверстия, крепления и оптику. Проверить разрешение исходников и сделать цветопробу.')
  const jpeg=bytes(g.canvas.toDataURL('image/jpeg',.94))
  const stream='q 595 0 0 842 0 0 cm /A Do Q'
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /A 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream',
    '<< /Type /XObject /Subtype /Image /Width 1654 /Height 2339 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>\nstream\n']
  let doc='%PDF-1.4\n',xref='xref\n0 6\n0000000000 65535 f \n'
  objects.forEach((value,i)=>{
    xref+=String(doc.length).padStart(10,'0')+' 00000 n \n'
    doc+=(i+1)+' 0 obj\n'+value+(i===4?'':'\nendobj\n')
  })
  const end='\nendstream\nendobj\n'
  const trailer=end+xref+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+(doc.length+jpeg.length+end.length)+'\n%%EOF'
  const result=new Uint8Array(doc.length+jpeg.length+trailer.length)
  result.set(strToU8(doc));result.set(jpeg,doc.length);result.set(strToU8(trailer),doc.length+jpeg.length)
  return result
}
export async function makePrint(state,viewer){
  const rows=[],files={}
  let hasQR=false
  const config=state
  files['Jog.json']=strToU8(JSON.stringify({jog:1,config}))
  for(const [id,surface] of Object.entries(viewer.surfaces(state))){
    const layers=ids.filter(k=>slots[k].part===id).flatMap(k=>visibleLayers(state,k))
    if(id==='Nose')layers.push(state.art.Nose)
    const active=layers.filter(v=>v&&!v.empty)
    if(!active.length)continue
    if(active.some(v=>coded(id,v.wrap)))hasQR=true
    const {image,w,h,k}=panel(id,surface)
    files['Panels/'+id+'.png']=physicalPNG(image,k)
    const ink=panel(id,{geometry:surface.geometry,texture:surface.ink})
    files['Graphics/'+id+'.png']=physicalPNG(ink.image,ink.k)
    files['UV/'+id+'.png']=bytes(surface.texture.toDataURL())
    const layout=[...new Set(active.map(a=>a.name))].join(' / ')
    rows.push({id,name:slots[id]?.name||'Клюв',layout,w,h,px:[image.width,image.height]})
    await new Promise(resolve=>setTimeout(resolve,0))
  }
  if(!rows.length)throw Error('Сначала выберите дизайн или оклейку детали.')
  if(hasQR){
    files['QR/Rent.svg']=strToU8(qrSVG(state))
    const code=canvas(1800,1800)
    drawQR(code,state,0,0,1800,1800)
    files['QR/Rent.png']=physicalPNG(code.canvas,20)
    files['QR/Contact.txt']=strToU8('HULK BIKE · '+phoneText(state)+'\r\n'+destination(state)+'\r\nQR-код 90 × 90 мм с белым полем в четыре модуля. Использовать квадратный оригинал отдельно, без растяжения и обрезки. До тиража проверить сканирование на реальном пластике.')
  }
  files['Proof.pdf']=proof(viewer,rows,state)
  files['Layout.json']=strToU8(JSON.stringify(rows,null,2))
  files['README.txt']=strToU8('HULK BIKE / Yamaha Jog SA36J\r\n\r\nКарта размещения — Proof.pdf. Panels — растровые эскизы по сетке 3D с примерным масштабом в PNG. В файлах виден и цвет основы. UV — исходные текстуры для 3D без коррекции формы. Graphics — рисунок без цвета пластика с прозрачными полями. Если есть папка QR, взять квадратный оригинал из неё, проверить на реальном пластике. Jog.json открывается в студии.\r\n\r\nЭто материалы для допечатной подготовки. Модель создана по фотографиям. Двойная кривизна, отверстия, закрытые кромки, зеркала и вырезы под оптику требуют сверки по фактическим лекалам. До выпуска тиража сделать пробную выкройку, согласовать размер, припуски, вылеты, контур резки и цветовой профиль. Масштаб PNG не гарантирует детализацию. Проверить резкость в натуральную величину.\r\n')
  return new Blob([zipSync(files,{level:0})],{type:'application/zip'})
}
