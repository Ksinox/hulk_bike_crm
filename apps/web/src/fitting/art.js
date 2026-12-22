export const palette={'Белый':'#f7f8fa','Графит':'#262931','Серебро':'#abb3bc','Синий':'#2251c8','Красный':'#952038','Лайм':'#a2ed18'}
export function canvas(w,h){
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  return c.getContext('2d',{willReadFrequently:true})
}
export function polygon(c,color,...points){
  c.fillStyle=color;c.beginPath()
  for(let i=0;i<points.length;i+=2)c.lineTo(points[i],points[i+1])
  c.closePath();c.fill()
}
export function type(c,txt,x,y,w,h,fill,outline,stroke=0){
  c.save();c.translate(x,y);c.font='italic 1000 130px Arial'
  c.scale(w/c.measureText(txt).width,h/94)
  c.textAlign='center';c.lineJoin='round'
  if(stroke){c.lineWidth=stroke;c.strokeStyle=outline;c.strokeText(txt,0,0)}
  c.fillStyle=fill;c.fillText(txt,0,0);c.restore()
}
const black='#111318',white='#ffffff'
export function gauge(){
  const c=canvas(1024,640)
  c.fillStyle='#252830';c.fillRect(0,0,1024,640)
  c.strokeStyle='#4b4d51';c.lineWidth=4
  for(let i=0;i<60;i++){
    c.beginPath();c.moveTo(0,i*12);c.lineTo(1024,i*12);c.stroke()
  }
  function line(x,y,a,l,r,color,width){
    c.beginPath();c.moveTo(x+l*Math.cos(a),y+l*Math.sin(a))
    c.lineTo(x+r*Math.cos(a),y+r*Math.sin(a))
    c.strokeStyle=color;c.lineWidth=width;c.stroke()
  }
  function dial(x,y,r,steps,start,end,needle){
    c.strokeStyle='white';c.lineWidth=8
    for(const rad of [r,r-16]){
      c.beginPath();c.arc(x,y,rad,start,end);c.stroke()
    }
    for(let i=0;i<=steps;i++){
      const a=start+(end-start)*i/steps
      line(x,y,a,r-12,r-(i%2?34:49),'white',i%2?5:10)
      if(i%2===0&&steps===12)type(c,String(5*i),x+(r-76)*Math.cos(a),y+(r-76)*Math.sin(a)+((i===0||i===12)?47:13),i?53:24,32,white)
    }
    c.fillStyle='#16171a';c.beginPath();c.arc(x,y,31,0,2*Math.PI);c.fill()
    line(x,y,needle,-15,r-35,'#fd7a12',13)
  }
  dial(354,390,241,12,Math.PI,Math.PI*2,Math.PI+.02)
  dial(762,390,136,8,Math.PI*1.14,Math.PI*1.9,Math.PI*1.64)
  type(c,'km/h',368,326,97,26,white)
  type(c,'E',680,376,24,29,'#ff3141');type(c,'F',850,376,24,29,white)
  for(const [x,text,color] of [[599,'SPEED','#e62431'],[713,'T','#ed2521'],[819,'FI','#d68829']]){
    c.fillStyle=color;c.beginPath();c.roundRect(x-48,152,99,51,24);c.fill()
    type(c,text,x,187,text==='SPEED'?76:26,18,white)
  }
  c.fillStyle=black;c.fillRect(278,451,194,44)
  type(c,'0 0 0 0 0',374,486,160,29,white)
  return c.canvas
}
