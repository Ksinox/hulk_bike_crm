import qrCode from 'qrcode-generator'
import {mascot} from './mascot.js'

// Публичный контакт аренды с лендинга Халк Байк.
export const defaults={phone:'79958995829',url:''}
export function normalizePhone(input){
  const digits=String(input).replace(/[\s()+-]/g,'').replace(/^8(?=\d{10}$)/,'7')
  if(!/^7\d{10}$/.test(digits))throw Error('Введите номер из 11 цифр с +7 или 8.')
  return digits
}
export function normalizeURL(input){
  const text=String(input||'').trim()
  if(!text)return ''
  let url
  try{url=new URL(text)}catch{}
  if(!url||url.protocol!=='https:'||url.username||url.password||url.href.length>116)
    throw Error('Введите короткую ссылку https до 116 символов или оставьте поле пустым.')
  return url.href
}
export function phoneText(state){
  return normalizePhone(state.phone||defaults.phone).replace(/^7(\d{3})(\d{3})(\d{2})(\d{2})$/,'+7 $1 $2-$3-$4')
}
export const destination=state=>normalizeURL(state.url)||'https://wa.me/'+normalizePhone(state.phone||defaults.phone)
export const coded=(id,i)=>id==='Rear'?[0,5,7].includes(i):['Left','Right'].includes(id)&&[1,8].includes(i)
const ink='#0b0d10',white='#ffffff',lime='#a4ec00'
let cached
function matrix(state){
  const url=destination(state)
  if(cached?.url===url)return cached
  const qr=qrCode(0,'M')
  qr.addData(url,'Byte');qr.make()
  const n=qr.getModuleCount(),side=n+8
  let path=''
  for(let y=0;y<n;y++){
    for(let x=0;x<n;x++)if(qr.isDark(y,x))path+='M'+(x+4)+' '+(y+4)+'h1v1h-1z'
  }
  return cached={url,side,path,shape:new Path2D(path)}
}
export function qrSVG(state){
  const {side,path}=matrix(state)
  return '<svg xmlns="http://www.w3.org/2000/svg" width="90mm" height="90mm" viewBox="0 0 '+side+' '+side+'" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path fill="black" d="'+path+'"/></svg>'
}
export function drawQR(c,state,x,y,w,h){
  const {side,shape}=matrix(state)
  c.save();c.translate(x,y);c.scale(w/side,h/side)
  c.fillStyle=white;c.fillRect(0,0,side,side)
  c.fillStyle='#000';c.fill(shape);c.restore()
}
function label(c,value,x,y,w,h,color,italic=false){
  c.save()
  c.font=(italic?'italic ':'')+'900 100px Arial'
  c.textAlign='center';c.fillStyle=color
  c.translate(x,y+h/2);c.scale(w/c.measureText(value).width,h/73);c.fillText(value,0,0)
  c.restore()
}
function word(c,x,y,width,h){
  label(c,'HULK',x-width*.23,y,width*.48,h,white,true)
  label(c,'BIKE',x+width*.275,y,width*.421,h,lime,true)
}
function slab(c,color,...points){
  c.fillStyle=color;c.beginPath()
  for(let k=0;k<points.length;k+=2)c.lineTo(points[k],points[k+1])
  c.closePath();c.fill()
}
export function rentalPanel(c,id,i,state){
  const phone=phoneText(state)
  if(id==='Rear'&&coded(id,i)){
    // Задний щиток сужается книзу. Код ниже отражателя, отдельно от крепления.
    slab(c,ink,.084,.269,.916,.269,.901,.824,.5,.928,.099,.824)
    slab(c,lime,.099,.824,.5,.895,.901,.824,.50,.932)
    label(c,i===7?'СВЯЗАТЬСЯ':i===5?'В АРЕНДУ':'АРЕНДА',.5,.331,.65,.063,lime)
    drawQR(c,state,.171,.389,.658,.267)
    label(c,phone,.50,.718,.743,.046,white)
    word(c,.5,.802,.606,.049)
    return true
  }
  if(id==='Rear'&&[1,2,4,8].includes(i)){
    slab(c,ink,.075,.29,.925,.29,.885,.814,.5,.911,.115,.814)
    slab(c,lime,.115,.814,.5,.886,.885,.814,.5,.913)
    word(c,.5,.37,.69,.067)
    label(c,i===4?'АРЕНДА':i===8?'JOG '+state.number:i===2?state.number:'№ '+state.number,.5,.559,i===2?.51:.637,i===4?.09:i===2?.17:.139,i===8?white:lime)
    label(c,phone,.5,.748,.746,.055,white)
    return true
  }
  if((id.startsWith('Lower')||id.startsWith('Rail'))&&[2,4].includes(i)){
    const rail=id.startsWith('Rail'),left=id.endsWith('L')
    const cx=rail?(left?.47:.53):(left?.285:.715)
    if(i===2)label(c,'АРЕНДА',cx,.30,rail?.113:.188,.204,lime)
    label(c,phone,cx,i===2?.634:.50,rail?.254:.385,i===2?.266:.36,white)
    return true
  }
  if(!['Left','Right'].includes(id)||![0,1,4,8].includes(i))return false
  const left=id==='Left'
  c.save()
  if(!left){c.translate(1,0);c.scale(-1,1)}
  c.scale(.001,.001)
  c.fillStyle=lime
  c.fill(new Path2D(i===0?
    'M36 958 Q65 207 215 136 L832 41 644 338 320 470 89 928Z':
    'M60 897 Q109 178 201 104 L829 35 655 186 316 271Z'))
  c.fillStyle=ink
  c.fill(new Path2D('M49 947 Q85 288 161 188 Q392 134 733 98 Q683 406 676 857 Q419 949 49 947Z'))
  c.fillStyle=lime
  c.fill(new Path2D('M304 951 Q630 930 712 688 L683 895Z'))
  c.restore()
  if(i===0){
    mascot(c,left?.192:.808,.555,.132,.638,lime)
    const x=left?.463:.537
    word(c,x,.362,.322,.195)
    label(c,'АРЕНДА',x,.553,.163,.102,lime)
    label(c,phone,x,.742,.352,.131,white)
  }else if(i===4){
    word(c,left?.389:.611,.307,.277,.17)
    label(c,'АРЕНДА СКУТЕРОВ',left?.389:.611,.503,.375,.138,lime)
    label(c,phone,left?.389:.611,.737,.488,.192,white)
  }else{
    const x=left?.314:.686
    if(i===1)word(c,x,.332,.274,.155)
    label(c,i===1?'АРЕНДА':'АРЕНДА СКУТЕРОВ',x,i===1?.522:.368,i===1?.22:.334,i===1?.146:.119,lime)
    label(c,phone,x,i===1?.73:.60,.34,.141,white)
    if(i===8)label(c,'HULK BIKE',x,.775,.163,.096,lime,true)
    // Наклон борта в сетке C++ компенсирован локальным сдвигом рядов.
    c.save()
    c.translate(left?.594:.406,.495)
    c.transform(1,left?.82:-.82,0,1,0,0)
    drawQR(c,state,-.072,-.291,.144,.582)
    c.restore()
  }
  return true
}
