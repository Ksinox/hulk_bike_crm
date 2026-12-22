import {coded} from './rental.js'
import {paintWrap,preview,customSurface,faceKey,clipZone} from './wrap.js'
import {polygon} from './art.js'
import {catalog,drawSymbol,layouts} from './brand.js'
export {catalog,drawSymbol,names} from './brand.js'

import {slots,noseArea} from './zones.js'
export {slots}
export const ids=Object.keys(slots)
export const surfaces=[...new Set(ids.map(id=>slots[id].part))]
export const kit=[
 ['number',['Number']],['face',['Face']],['stripe',['StripeL','StripeR']],
 ['cowl',['Cowl']],['mirror',['MirrorL','MirrorR']],['side',['Left','Right']],
 ['word',['Word','LowerL','LowerR']],['rail',['RailL','RailR']],['rear',['Rear']]
]
export function piece(style,id){
  const row=id.startsWith('Lower')?9:kit.findIndex(([,keys])=>keys.includes(id))
  const key=layouts[style]?.[row]
  return key?{...sticker(key),fromStyle:style}:null
}
export const sticker=key=>({key,name:catalog[key],size:100,x:0,y:0,angle:0})
export function content(state,id){
  if(state.art[id])return state.art[id]
  if(state.art.Nose&&slots[id]?.part==='Nose')return null
  return piece(state.style,id)
}
export function identify(part,uv){
  if(part!=='Nose')return surfaces.includes(part)?part:null
  return noseArea(uv.x,uv.y)
}
export function dimension(id){
  const r=slots[id].ratio
  return r>=1?[1536,Math.round(1536/r)]:[Math.round(1536*r),1536]
}
function rect(c,id,item,state,full=false){
  const {ratio,rect}=slots[id]
  const [x,y,w,h]=full?[0,0,1,1]:rect
  const W=c.canvas.width,H=c.canvas.height
  c.save()
  if(!full&&slots[id].part==='Nose')clipZone(c,id)
  c.translate(x*W,y*H);c.scale(w*W/ratio,h*H)
  // Ограничитель — сама поверхность. Увеличение может выйти за исходную рамку.
  c.translate(ratio*(.5+item.x/100),.5+item.y/100)
  c.rotate(item.angle*Math.PI/180)
  const scale=item.size/100
  c.scale(scale,scale)
  if(item.img){
    const k=Math.min(ratio/item.img.width,1/item.img.height)
    const dx=k*item.img.width,dy=k*item.img.height
    c.drawImage(item.img,-dx/2,-dy/2,dx,dy)
  }else if(item.key){
    c.translate(-ratio/2,-.5);c.scale(.001,.001)
    drawSymbol(c,item.key,state,ratio*1000,1000)
  }
  c.restore()
}
const colors=(state,item)=>item.palette?{...state,...item.palette}:state
export function thumbnail(c,state,id,item){
  const {width:w,height:h}=c.canvas
  c.clearRect(0,0,w,h)
  if(!item||item.empty)return
  if(item.wrap!=null)return preview(c,id,item,state.paint,state)
  const cfg=colors(state,item)
  const ratio=slots[id].ratio,k=Math.min(w/ratio,h)
  c.save();c.translate((w-k*ratio)/2,(h-k)/2);c.scale(k*ratio/w,k/h)
  rect(c,id,{...item,size:100,x:0,y:0,angle:0},cfg,true)
  c.restore()
}
// В одной зоне наклейка заменяет знак макета. Сохраняем подложку и возможность возврата.
export function visibleLayers(state,id){
  const front=content(state,id),under=state.under?.[id]
  if(under?.wrap!=null){
    if(id==='Number'||id==='Face'||coded(id,under.wrap))return [front]
    return [{...under,backgroundOnly:true},front]
  }
  if(under?.key&&!(id==='Cowl'&&[0,1].includes(under.fromStyle)))return [front]
  return [under,front]
}
export function drawSurface(c,state,part,project){
  const base=['Nose','Cowl','Left','Right'].includes(part)
  const {width:w,height:h}=c.canvas
  if(state.transparent)c.clearRect(0,0,w,h)
  else{c.fillStyle=base?state.paint:'#232423';c.fillRect(0,0,w,h)}
  if(state.plain)return
  const order=part==='Nose'?['StripeR','StripeL','Number','Face','Word']:ids.filter(id=>slots[id].part===part)
  for(const id of order)for(const item of visibleLayers(state,id)){
    if(!item||item.empty)continue
    if(item.surface&&item.img){customSurface(c,id,item);continue}
    if(item.wrap!=null&&!(id==='Face'&&project)){paintWrap(c,id,item,state.paint,state);continue}
    const cfg=colors(state,item)
    if(id==='Cowl'&&[0,1].includes(item.fromStyle)){
      polygon(c,cfg.accent,0,0,.255*w,0,.058*w,.514*h)
      polygon(c,cfg.accent,w,0,.745*w,0,.942*w,.514*h)
      if(item===state.under?.[id])continue
    }
    if(id==='Face'&&project){
      const position=6
      const text=content(state,'Word')
      const graphic=item.wrap!=null?{...item,key:faceKey(item.wrap)}:item
      project(c,position,item,layer=>rect(layer,id,{...graphic,size:100,x:0,y:0,angle:0},cfg,true),text&&!text.empty)
    }else rect(c,id,item,cfg)
  }
}
