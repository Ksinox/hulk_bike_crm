import {type,polygon} from './art.js'
import {mascot} from './mascot.js'

export const names=['Лайм','Инверсия','Типографика','Печать','На краю','Дуэт','Классика','Портрет','Подпись','Чистый кузов']
export const catalog={
  face:'Маскот',team:'С маскотом',word:'Hulk Bike',stamp:'Печать',signature:'Подпись',
  reverse:'Акцент',number:'Номер',lockup:'В две строки',label:'Лайм',night:'Инверсия'
}
// Верх клюва, маскот, полосы, кожух, зеркала, борта, надпись, пороги, брызговик, вставки.
// Пробелы оставляют часть пластика чистой.
export const layouts=[
  ['number','face',null,'word',null,'label',null,'word','face',null],
  ['word','face',null,'face','face','night',null,'label','word',null],
  [null,'word',null,'word',null,'word',null,null,'stamp','face'],
  ['stamp','face',null,null,'stamp','stamp',null,'word','stamp',null],
  ['face',null,'signature',null,null,'reverse',null,'signature','face',null],
  [null,'team',null,'word','face','lockup',null,null,'team','signature'],
  ['number','face',null,'word',null,'team',null,'signature','team',null],
  ['word','face',null,null,'face','face',null,null,'face','word'],
  [null,'signature',null,'signature',null,'signature',null,'word',null,null]
]
const ink='#0b0e11',white='#ffffff'
// Одинаковые пропорции лица на вертикальных и горизонтальных наклейках.
export function drawSymbol(c,key,state,w,h,variant=0){
  const a=state.accent,n=state.number||'47'
  c.save()
  if(h>w*3){
    c.translate(w,0);c.rotate(Math.PI/2);[w,h]=[h,w]
  }
  const ratio=w/h,wide=ratio>1.75
  const head=(cx,cy,width,height)=>{
    const k=Math.min(w*width/580,h*height/810)
    mascot(c,cx*w,cy*h,k*580,k*810,a)
  }
  const text=(s,x,y,dx,dy,color=white,edge=ink,stroke=14)=>
    type(c,s,x*w,(y+.49*dy)*h,w*dx,h*dy,color,edge,stroke)
  function logotype(x,y,width,height,first=white,second=a,edge=ink,stroke=17){
    const len=Math.min(width,height*6.4/ratio)
    const ht=Math.min(height,width*ratio*.229)
    text('HULK',x-len*.228,y,len*.463,ht,first,edge,stroke)
    text('BIKE',x+len*.261,y,len*.39,ht,second,edge,stroke)
  }
  function stacked(x,y,width,height,first=white,second=a,edge=ink){
    text('HULK',x+.014*width,y-.23*height,width*.91,height*.412,first,edge,18)
    text('BIKE',x-.053*width,y+.26*height,width*.80,height*.402,second,edge,18)
  }
  const panel=(x,y,width,height,fill,edge)=>{
    c.save();c.translate(x*w,y*h);c.scale(w*width,h*height)
    polygon(c,edge,0,.98,.078,0,1,0,.922,1)
    polygon(c,fill,.029,.932,.097,.068,.971,.068,.903,.932)
    c.restore()
  }
  const tilt=(variant%5-2)*.018
  if(variant){
    c.translate(w*.5,h*.5)
    c.transform(.952,tilt/ratio,0,.95,0,0)
    c.translate(-w*.5,-h*.5)
  }
  if(key==='center'){
    if(wide){
      text('HULK',.20,.50,.331,.505,white,ink,18)
      text('BIKE',.805,.50,.312,.505,a,ink,18)
      head(.505,.5,.242,.935)
    }else{
      text('HULK',.5,.161,.768,.185,white,ink,18)
      text('BIKE',.5,.844,.698,.184,a,ink,18)
      head(.5,.501,.96,.536)
    }
  }else if(key==='crest'){
    const d=Math.min(w,h)
    c.save();c.translate(w/2,h/2);c.scale(d,d)
    polygon(c,ink,-.46,-.384,0,-.483,.46,-.384,.385,.24,0,.487,-.385,.24)
    polygon(c,a,-.415,-.351,0,-.439,.415,-.351,.347,.204,0,.445,-.347,.204)
    c.restore()
    head(.5,.5-.073*d/h,.59*d/w,.632*d/h)
    logotype(.5,.5+.202*d/h,.801*d/w,.155*d/h,white,a,ink,25)
  }else if(key==='inline'){
    panel(.01,.27,.98,.46,ink,a)
    logotype(.5,.5,.813,.317,white,a,ink,0)
  }else if(key==='duo'&&wide){
    head(.121,.5,.225,.82);head(.879,.5,.225,.82)
    logotype(.5,.5,.54,.678,white,a,ink,18)
  }else if(key==='face'){
    head(.5,.5,.98,.982)
  }else if(key==='number'){
    const height=Math.min(.59,ratio*.62/n.length*1.6)
    const len=Math.min(.82,height*n.length*.635/ratio)
    text(n,.486,.439,len,height,a,ink,21)
    logotype(.50,.44+height*.72,.80,Math.min(.156,height*.35),white,a,ink,21)
  }else if(key==='word'){
    if(wide)logotype(.5,.5,.96,.78)
    else stacked(.5,.5,.90,Math.min(.8,.87*ratio))
  }else if(key==='stamp'){
    const d=Math.min(w,h)*.972
    c.save();c.translate(w/2,h/2)
    for(const [color,r] of [[white,.5],[ink,.477],[a,.43],[ink,.402]]){
      c.fillStyle=color;c.beginPath();c.arc(0,0,d*r,0,Math.PI*2);c.fill()
    }
    c.restore()
    head(.5,.5-.058*d/h,.47*d/w,.64*d/h)
    logotype(.5,.5+.245*d/h,.812*d/w,.148*d/h,white,a,ink,22)
  }else if(key==='lockup'&&!wide){
    panel(.021,.158,.958,.684,ink,a)
    stacked(.5,.50,.735,.536)
  }else if(wide){
    const reverse=key==='reverse',plate=key==='label'||key==='night'
    if(plate){
      const light=key==='label'
      panel(.01,.147,.98,.706,light?a:ink,light?ink:white)
      logotype(.5,.5,.808,.53,light?ink:white,light?ink:a,ink,0)
    }else if(key==='lockup'){
      stacked(.5,.5,Math.min(.89,2.4/ratio),.864)
    }else{
      const share=Math.min(.323,.76/ratio)
      const x=reverse?.972-share*.5:.028+share*.5
      const center=reverse?.48-share*.5:.52+share*.5
      const len=.905-share
      if(key==='team')panel(.028,.075,.95,.85,ink,a)
      head(x,.495,share,.96)
      if(key==='signature'||ratio>3.5)logotype(center,.5,len,.69)
      else stacked(center,.5,len*.94,.738)
    }
  }else{
    const light=key==='label',plate=light||key==='night'
    const above=key==='reverse',stack=key==='lockup'||key==='team'
    if(plate)panel(.01,.596,.98,.327,light?a:ink,light?ink:white)
    const cap=Math.min(.742,1.22*ratio)
    head(.5,above?.615:stack?.329:.38,.844,stack?cap*.86:cap)
    if(stack)stacked(.5,.774,.91,.35)
    else logotype(.5,plate?.759:above?.188:.824,plate?.817:.954,.214,light?ink:white,light?ink:a,ink,plate?0:19)
  }
  c.restore()
}
