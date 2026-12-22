// Макеты в координатах детали. Отражаем только контур, надписи всегда читаются по ходу взгляда.
import {drawSymbol} from './brand.js'
import {type} from './art.js'
import {slots} from './zones.js'
import {rentalPanel} from './rental.js'

const lime='#a4ec00',ink='#0b0d10',white='#ffffff'
const path=(c,color,d)=>{c.fillStyle=color;c.fill(new Path2D(d))}
function mirror(c,flip,draw){
  c.save()
  if(flip){c.translate(1000,0);c.scale(-1,1)}
  draw()
  c.restore()
}
function pair(c,paint){
  mirror(c,false,paint)
  mirror(c,true,paint)
}
function emblem(c,state,key,x,y,w,h,aspect){
  c.save()
  c.translate(x-w/2,y-h/2);c.scale(1/aspect,1)
  drawSymbol(c,key,state,w*aspect,h)
  c.restore()
}
function contrast(s){
  const rgb=parseInt(s.paint.slice(1),16)
  return (rgb>>16)*.299+((rgb>>8)&255)*.587+(rgb&255)*.114>168?'light':'edge'
}
function word(c,x,y,width,h,mode='edge'){
  const outline=mode==='edge'?23:mode==='light'?13:0
  type(c,'HULK',x-width*.241,y+h*.49,width*.465,h,mode==='black'||mode==='light'?ink:white,ink,outline)
  type(c,'BIKE',x+width*.25,y+h*.49,width*.399,h,mode==='black'?ink:lime,ink,outline)
}
function fleet(c,state,x,y,w,h,fill,edge){
  type(c,state.number||'47',x-6,y+h*.49,Math.min(w,h*(state.number||'47').length*.59),h,fill,edge,edge?15:0)
}

// Узкая дуга между приборным щитком и рассеивателем. Боковые росчерки повторяют скулы кожуха.
function visor(c,i,s,bg){
  const finish=contrast(s)
  const blades=(color,d)=>pair(c,()=>path(c,color,d))
  if(i===0){
    blades(lime,'M122 187 Q233 360 412 398 Q253 404 169 339Z')
    if(!bg)emblem(c,s,'face',500,240,158,253,1.34)
  }else if(i===1){
    blades(ink,'M87 49 Q193 256 361 382 Q241 373 154 296 Z')
    blades(lime,'M106 173 Q175 301 290 383 L185 348Z')
    if(!bg)emblem(c,s,'face',500,239,236,288,1.34)
  }else if(i===2){
    blades(lime,'M52 0 H186 L296 306 Q185 264 100 155Z')
    blades(ink,'M107 202 L240 315 269 385Z')
    if(!bg)fleet(c,s,500,237,332,184,lime,ink)
  }else if(i===3){
    if(!bg)word(c,500,248,492,112,finish)
  }else if(i===4){
    blades(lime,'M95 96 Q139 263 249 365 L177 343 Q122 270 95 96Z')
    blades(ink,'M138 93 L251 302 203 251Z')
    if(!bg)word(c,500,254,455,111,finish)
  }else if(i===5){
    path(c,lime,'M148 87 Q500 184 852 87 L765 346 Q500 430 235 346Z')
    path(c,ink,'M148 68 Q500 167 852 68 L761 331 Q500 409 239 331Z')
    if(!bg)word(c,500,246,446,109,'plain')
  }else if(i===6){
    blades(lime,'M191 278 L357 213 323 295Z')
    if(!bg)fleet(c,s,500,247,282,181,white,ink)
  }else if(i===7){
    path(c,lime,'M183 137 Q500 188 817 137 L752 331 Q500 398 248 331Z')
    if(!bg)word(c,500,253,429,109,'black')
  }else if(i===8){
    blades(lime,'M103 96 L273 252 348 379 209 306Z')
    if(!bg)emblem(c,s,'stamp',500,236,224,274,1.34)
  }else if(i===9){
    blades(ink,'M74 34 L227 289 216 185 360 391 161 292Z')
    blades(lime,'M99 24 L201 153 212 221Z')
  }else if(i===10){
    path(c,ink,'M116 88 C310 138 690 138 884 88 L771 335 Q500 435 229 335Z')
    if(!bg)emblem(c,s,'crest',500,240,190,224,1.34)
  }else{
    blades(lime,'M105 200 Q250 403 485 416 Q317 413 155 331Z')
    if(!bg)emblem(c,s,'word',500,234,254,235,1.34)
  }
}
function shell(c,left,i,s,bg){
  mirror(c,left,()=>{
    if(i===1||i===6||i===10)path(c,lime,'M86 285 Q117 679 658 851 Q138 881 86 285Z')
    if(i===2||i===7)path(c,lime,'M127 329 Q374 66 719 197 Q437 153 127 329Z')
    if(i===4||i===9){
      path(c,lime,'M137 431 Q260 103 712 187 L389 315 477 213Z')
      path(c,i===4?white:lime,'M196 704 Q672 815 848 438 Q752 816 196 704Z')
    }
    if(i===8)path(c,white,'M153 315 Q422 118 808 300 L271 251Z')
  })
  if(bg)return
  if(i===4)fleet(c,s,500,470,367,218,white)
  else if(i===6)fleet(c,s,500,454,437,300,lime)
  else if(i===3||i===8)word(c,500,i===3?500:526,659,166,'plain')
  else if(i!==9)emblem(c,s,['face','face','stamp','','','word','','crest','','','signature','number'][i],500,i===1?459:i===7?532:502,583,i===7||i===1?499:605,1.29)
}

// Рабочий участок между шайбами порога и узкая полоса под седлом.
function trim(c,id,i,s,bg){
  const [x,y,w,h]=slots[id].rect
  const rail=id.startsWith('Rail'),line=id==='Word'
  const center=1000*(x+w/2)
  c.save()
  c.translate(center,1000*(y+h/2))
  c.scale(w,h)
  c.translate(-500,-500)
  const tip=(color,d)=>pair(c,()=>path(c,color,d))
  if(i===0){
    tip(lime,'M5 460 L157 266 128 557Z')
    if(!bg)word(c,500,500,613,516)
  }else if(i===4){
    path(c,lime,'M15 805 L689 796 936 680 749 886Z')
    if(!bg)word(c,500,398,706,516)
  }else if(i===1){
    tip(lime,'M7 302 L394 398 343 586Z')
    if(!bg)emblem(c,s,'face',500,496,204,968,rail?5.4:4.24)
  }else if(i===2||i===10){
    path(c,i===2?ink:lime,'M17 169 Q500 239 983 169 L888 848 Q500 988 112 848Z')
    if(!bg)word(c,500,529,617,435,i===2?'plain':'black')
  }else if(i===3){
    if(!bg)word(c,500,506,885,645)
  }else if(i===5||i===8){
    mirror(c,id.endsWith('R')!==(i===8),()=>{
      path(c,lime,'M0 727 L91 188 944 176 704 261 117 285Z')
      path(c,lime,'M916 349 L983 271 899 812 646 814 878 703Z')
    })
    if(!bg)word(c,500,528,609,414,line?'edge':'plain')
  }else if(i===6){
    tip(lime,'M1 732 L346 218 283 619Z')
    if(!bg)fleet(c,s,500,510,232,542,white,ink)
  }else if(i===7){
    path(c,lime,'M14 722 L180 173 946 222 851 807 377 807Z')
    if(!bg)word(c,500,510,558,434,'black')
  }else if(i===9){
    if(!bg)emblem(c,s,'center',500,500,946,966,rail?5.4:4.24)
  }else{
    path(c,lime,'M12 798 Q612 755 990 153 L871 629 448 760 597 596Z')
    if(line&&!bg)word(c,424,420,577,436)
  }
  c.restore()
}

function flank(c,left,i,s,bg){
  const at=x=>left?x:1000-x
  mirror(c,!left,()=>{
    if(i===2){
      path(c,lime,'M37 887 Q125 231 371 136 L813 28 711 192 473 318 194 952Z')
      path(c,ink,'M56 950 Q209 211 742 182 L586 792 245 934Z')
    }else if(i===3){
      path(c,lime,'M92 902 Q451 824 718 546 L617 728 Q482 869 92 902Z')
    }else if(i===5||i===11){
      path(c,lime,'M74 877 C160 140 455 134 783 56 L598 276 591 202 322 462 416 302Z')
      path(c,ink,'M93 943 Q278 355 706 208 L604 811 Q402 946 93 943Z')
    }else if(i===6){
      path(c,lime,'M205 910 L399 134 456 125 275 904Z M303 905 L479 122 497 120 332 902Z')
    }else if(i===7){
      path(c,ink,'M138 130 L734 77 592 889 64 918Z')
      path(c,lime,'M101 596 L57 926 247 936 130 855Z M716 95 L632 623 847 37Z')
    }else if(i===9){
      path(c,lime,'M65 937 Q431 977 694 367 Q558 975 65 937Z')
    }else if(i===10){
      path(c,ink,'M51 931 L161 420 Q296 142 756 77 L585 847Z')
    }
  })
  if(bg)return
  if(i===2){
    emblem(c,s,'face',at(238),578,152,661,4.2)
    word(c,at(474),494,277,204,'plain')
  }else if(i===3)word(c,at(376),478,499,289,contrast(s))
  else if(i===5)word(c,at(432),616,318,176,'edge')
  else if(i===6)fleet(c,s,at(526),470,189,466,white,ink)
  else if(i===7)word(c,at(394),489,463,251,'plain')
  else if(i===9)emblem(c,s,'center',at(357),445,503,571,4.2)
  else if(i===10)emblem(c,s,'word',at(412),550,221,558,4.2)
  else if(i===11)emblem(c,s,'face',at(419),577,155,632,4.2)
}
export function panel(c,id,i,s,bg){
  if(!bg&&rentalPanel(c,id,i,s))return
  c.save()
  c.scale(.001,.001)
  if(id==='Cowl')visor(c,i,s,bg)
  else if(id==='Left'||id==='Right')flank(c,id==='Left',i,s,bg)
  else if(id.startsWith('Mirror'))shell(c,id==='MirrorL',i,s,bg)
  else if(id==='Rear'){
    if(i===10||i===11)path(c,lime,'M113 378 L178 768 500 887 822 768 887 378 776 737 500 830 224 737Z')
    if(!bg)emblem(c,s,({3:'word',6:'number',9:'center',10:'face',11:'crest'})[i],500,i>=10?554:584,687,i>=10?451:536,.44)
  }else trim(c,id,i,s,bg)
  c.restore()
}
