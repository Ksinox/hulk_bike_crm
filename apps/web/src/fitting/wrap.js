import {panel} from './graphics.js'
import {coded} from './rental.js'
import {crown,region,slots} from './zones.js'
import {type} from './art.js'
import {drawSymbol} from './brand.js'

import {design} from './catalog.js'
export {design,titles,wraps} from './catalog.js'
const marks=['face','signature','stamp','word','label','lockup','number','crest','reverse','center','night','team']
// Базовые раскладки намеренно оставляют мелкий пластик свободным.
const groups=[
 {Number:0,Face:0,Stripe:0,Left:0,Right:0,Rear:0},
 {Face:1,Stripe:1,Left:1,Right:1,Mirror:9,Cowl:9,Rear:1},
 {Face:7,Stripe:6,Left:2,Right:2,Cowl:2,Rear:2},
 {Left:3,Right:3,Cowl:3,Stripe:3},
 {Number:4,Stripe:4,Left:4,Right:4,Rear:4},
 {Stripe:5,Left:5,Right:5,Cowl:5,Rear:5}
]
export function complete(index,removed=[]){
  const art={}
  for(const id of Object.keys(slots)){
    if(id==='Word')continue
    const group=id.replace(/^(Stripe|Mirror|Lower|Rail)[LR]$/,'$1')
    const n=groups[index]?groups[index][group]:index
    if(n!=null&&!removed.includes('wrap:'+id+':'+n))art[id]=design(n,id)
  }
  return art
}
export function faceKey(index){return marks[index]}
const ink='#0b0d10',white='#ffffff',lime='#a4ec00'
function poly(c,color,...points){
  c.beginPath()
  for(let n=0;n<points.length;n+=2)c.lineTo(points[n],points[n+1])
  c.closePath();c.fillStyle=color;c.fill()
}
export function clipZone(c,id){
  const {width:w,height:h}=c.canvas
  c.scale(w,h);c.clip(region(id));c.scale(1/w,1/h)
}
function number(c,i,state){
  const value=state.number||'47'
  const color=i===6?white:i===10?ink:lime,edge=i===10?white:ink
  if([0,4,6,9,10,11].includes(i)){
    if(i===4){
      poly(c,ink,94,127,1546,127,1400,819,820,963,240,819)
      poly(c,lime,212,59,1428,59,1356,107,284,107)
    }
    if(i===11){
      c.fillStyle=ink;c.beginPath();c.arc(820,500,482,0,Math.PI*2);c.fill()
      c.strokeStyle=lime;c.lineWidth=28;c.beginPath();c.arc(820,500,431,0,Math.PI*2);c.stroke()
    }
    if(i===6||i===9){
      poly(c,lime,12,70,423,70,318,165,117,146)
      poly(c,lime,1628,930,1217,930,1322,835,1523,854)
    }
    const size=i===11?418:i===4?565:694
    const width=Math.min(i===11?650:1350,size*value.length*.76)
    if(i===9)type(c,value,790,500+size*.5,width,size,ink,white,37)
    type(c,value,790,500+size*.5,width,size,color,edge,i===9?13:19)
  }else if(i===3){
    c.save();c.translate(0,225);drawSymbol(c,'word',state,1640,550);c.restore()
  }else drawSymbol(c,({1:'face',2:'number',5:'lockup',7:'label',8:'stamp'})[i],state,1640,1000)
}
function stripe(c,left,i,state,backgroundOnly){
  // Один длинный контур. С каждой стороны надпись читается без отражения.
  c.save()
  if(left){c.translate(1,0);c.scale(-1,1)}
  const tone=i===9?white:i===7||i===11?ink:lime
  const thin=i===3||i===4||i===5||i===10
  if(thin){
    const shift=i===4?.071:.021
    c.fillStyle=tone
    c.beginPath();c.moveTo(shift,.024)
    c.bezierCurveTo(shift+.078,.24,shift+.088,.634,.018,.87)
    c.quadraticCurveTo(shift+.057,.574,shift,.024)
    c.fill()
    if(i===5||i===10)poly(c,i===5?ink:lime,.094,.10,.118,.10,.141,.56,.103,.70)
  }else{
    const top=i===8?.29:.018,wide=i===6?.057:.145
    const sweep=(fill,offset)=>{
      c.fillStyle=fill;c.beginPath();c.moveTo(0,top)
      c.lineTo(wide-offset,top+.025)
      c.bezierCurveTo(.214-offset,.43,.195-offset,.685,0,.891)
      c.closePath();c.fill()
    }
    sweep(tone,0)
    if([1,6,9].includes(i)){sweep(ink,0);sweep(tone,.023)}
    if(i===7||i===11)poly(c,lime,.013,.708,.125,.655,.105,.692,.013,.728)
    if(i===2)poly(c,ink,.015,.096,.135,.063,.138,.093,.015,.114)
  }
  c.restore()
  if(!backgroundOnly&&(i===2||i===7)){
    c.save()
    c.translate(left?.911:.089,.381);c.rotate(left?-Math.PI/2:Math.PI/2)
    c.scale(.482/4900,.091/1000)
    type(c,'HULK BIKE',0,348,4500,696,i===7?white:ink)
    c.restore()
  }
}
export function paintWrap(c,id,item,paint,config={}){
  const state={...config,paint,accent:lime,number:config.number||'47'},i=item.wrap
  if(coded(id,i))item=design(i,id)
  const [x,y,w,h]=slots[id].rect,W=c.canvas.width,H=c.canvas.height
  const cx=x+w/2,cy=y+h/2
  c.save();clipZone(c,id)
  c.scale(W,H)
  c.translate(cx+item.x*w/100,cy+item.y*h/100)
  c.scale(1/W,1/H);c.rotate(item.angle*Math.PI/180);c.scale(W*item.size/100,H*item.size/100);c.translate(-cx,-cy)
  if(id==='Number'){
    c.translate(x,y);c.scale(w/1640,h/1000);number(c,i,state)
  }else if(id.startsWith('Stripe'))stripe(c,id==='StripeL',i,state,item.backgroundOnly)
  else if(id==='Face'){
    c.translate(.254,.473);c.scale(.492/780,.375/1000)
    drawSymbol(c,marks[i],state,780,1000)
  }else panel(c,id,i,state,item.backgroundOnly)
  c.restore()
}
export function preview(c,id,item,paint='#f5f6f7',config={}){
  const W=c.canvas.width,H=c.canvas.height
  c.clearRect(0,0,W,H)
  const tmp=document.createElement('canvas'),s=tmp.getContext('2d')
  const stripe=id.startsWith('Stripe')
  tmp.width=800;tmp.height=slots[id].part==='Nose'?1400:360
  const [x,y,w,h]=id==='Number'?[.18,0,.64,crown]:stripe?[id==='StripeL'?.75:0,0,.25,.91]:
    id==='Face'?[.20,.41,.6,.51]:id==='Word'?slots.Word.rect:id==='Cowl'?[0,0,1,.485]:[0,0,1,1]
  paintWrap(s,id,item,paint,config)
  const ratio=stripe?.176:id==='Face'?.73:id==='Number'?2.03:id==='Rear'?.45:id==='Cowl'?2.48:id==='Left'||id==='Right'?4.25:id.startsWith('Rail')?10.4:id.startsWith('Lower')?9:slots[id].ratio
  const k=Math.min(W/ratio,H)
  c.drawImage(tmp,x*tmp.width,y*tmp.height,w*tmp.width,h*tmp.height,(W-k*ratio)/2,(H-k)/2,k*ratio,k)
}
// Готовый макет пользователя или генератора занимает поверхность от края до края.
export function customSurface(c,id,item){
  const stripe=id.startsWith('Stripe')
  const box=id==='Number'?[.176,0,.648,crown]:stripe?[id==='StripeL'?.75:0,0,.25,.9]:
    id==='Face'?[.11,crown,.78,1-crown]:id==='Word'?slots[id].rect:[0,0,1,1]
  c.save()
  const W=c.canvas.width,H=c.canvas.height,[x,y,w,h]=box
  c.scale(W,H);c.clip(region(id))
  c.translate(x+w*(.5+item.x/100),y+h*(.5+item.y/100))
  c.scale(1/W,1/H);c.rotate(item.angle*Math.PI/180)
  c.scale(item.size/100,item.size/100)
  c.drawImage(item.img,-w*W/2,-h*H/2,w*W,h*H)
  c.restore()
}
