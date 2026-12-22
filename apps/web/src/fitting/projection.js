import {noseArea} from './zones.js'
import {canvas} from './art.js'

// Запекаем проекцию на сетку из C++ в обычную текстуру. В GLB остаётся та же графика.
// Координаты проектора фиксированы относительно скутера, даже когда камера вращается.
export function noseProjector(mesh,width,height,view){
  const [,pitch,,,cy,cz]=view
  const {position:p,uv}=mesh.attributes
  const s=Math.sin(pitch),c=Math.cos(pitch)
  const verts=Array.from({length:p.count},(_,i)=>{
    const dy=p.getY(i)-cy,dz=p.getZ(i)-cz
    // Дистанция стандартного ракурса «Клюв». Единицы на плоскости — миллиметры.
    const scale=1000/(1-(s*dy+c*dz)/1.84)
    return [uv.getX(i)*width-.5,uv.getY(i)*height-.5,p.getX(i)*scale,(dz*s-dy*c)*scale]
  })
  const index=mesh.index.array
  function mapping(top,bottom,w,h){
    const map=new Int32Array(width*height).fill(-1)
    let first=height,last=0
    const scale=h/(bottom-top)
    for(let i=0;i<index.length;i+=3){
      const a=verts[index[i]],b=verts[index[i+1]],d=verts[index[i+2]]
      if(Math.max(a[3],b[3],d[3])<top||Math.min(a[3],b[3],d[3])>bottom)continue
      const bx=b[0]-a[0],by=b[1]-a[1],dx=d[0]-a[0],dy=d[1]-a[1],det=bx*dy-by*dx
      if(Math.abs(det)<1e-8)continue
      const x0=Math.ceil(Math.min(a[0],b[0],d[0])),x1=Math.floor(Math.max(a[0],b[0],d[0]))
      const y0=Math.ceil(Math.min(a[1],b[1],d[1])),y1=Math.floor(Math.max(a[1],b[1],d[1]))
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
        const u=((x-a[0])*dy-(y-a[1])*dx)/det
        const v=((y-a[1])*bx-(x-a[0])*by)/det
        if(u< -1e-6||v< -1e-6||u+v>1.000001)continue
        if(noseArea((x+.5)/width,(y+.5)/height)!=='Face')continue
        const X=Math.floor(w/2+scale*(a[2]+u*(b[2]-a[2])+v*(d[2]-a[2])))
        const Y=Math.floor(scale*(a[3]-top+u*(b[3]-a[3])+v*(d[3]-a[3])))
        if(X<0||Y<0||X>=w||Y>=h)continue
        first=Math.min(y,first);last=Math.max(y,last)
        map[y*width+x]=4*(Y*w+X)
      }
    }
    return {map:map.slice(first*width,(last+1)*width),first,rows:last-first+1}
  }

  // Нижняя огибающая проекции клюва. Для каждой полуширины находим,
  // насколько низко может опуститься край наклейки с запасом под шов.
  const limit=new Float32Array(180).fill(-Infinity)
  for(const [u,v,x,y] of verts){
    if(noseArea((u+.5)/width,(v+.5)/height)!=='Face')continue
    const i=Math.floor(Math.abs(x))
    if(i<limit.length)limit[i]=Math.max(limit[i],y-6)
  }
  for(let i=limit.length-2;i>=0;i--)limit[i]=Math.max(limit[i],limit[i+1])
  const ceiling=x=>limit[Math.ceil(Math.abs(x))+4]??-Infinity
  const w=1400,h=2400
  let lookup
  const layer=canvas(w,h)
  function project(ctx,style,item,paint,withWord){
    const [top,bottom]=({3:[46,218],4:[-1,161],5:[-1,158]})[style]||[45,245]
    const start=withWord&&style!==4&&style!==5?39:2
    const end=style===4||style===5?bottom:254
    const unit=.77*(bottom-top)
    // Поворачиваем до измерения. Поле вмещает диагональ исходника 780 × 1000.
    const stamp=canvas(780,1000),rot=canvas(1300,1300)
    paint(stamp)
    rot.translate(650,650);rot.rotate(item.angle*Math.PI/180)
    rot.drawImage(stamp.canvas,-390,-500)
    const pixels=rot.getImageData(0,0,1300,1300).data
    const edges=[]
    for(let i=0;i<1300;i++){
      const row=i*5200+3
      let l=0,r=1299
      while(l<=r&&pixels[row+4*l]<4)l++
      if(l>r)continue
      while(r>l&&pixels[row+4*r]<4)r--
      edges.push([l-650,r-649,i-649])
    }
    if(!edges.length)return
    const x0=item.x*.0078*unit,y0=(top+bottom)/2+item.y*.01*unit
    function fit(size){
      const k=size*unit/100000
      const low=start-(edges[0][2]-1)*k
      let high=end-edges.at(-1)[2]*k
      if(high<low)return
      let left=-150,right=150
      for(const [l,r,y] of edges){
        let half=149
        while(half>=0&&ceiling(half)<low+y*k)half--
        if(half<0)return
        left=Math.max(left,-half-l*k);right=Math.min(right,half-r*k)
        if(left>right)return
      }
      const x=Math.min(right,Math.max(left,x0))
      for(const [l,r,y] of edges)high=Math.min(high,ceiling(x+l*k)-y*k,ceiling(x+r*k)-y*k)
      if(high>=low)return {x,y:Math.max(low,Math.min(high,y0)),k}
    }
    let max=5,hi=301
    while(max+1<hi){
      const mid=(max+hi)>>1
      if(fit(mid))max=mid
      else hi=mid
    }
    const size=Math.min(item.size,max),{x,y,k}=fit(size)
    project.bounds={max,size,x:Math.round(x/(unit*.0078)),y:Math.round((y-(top+bottom)/2)*100/unit)}
    layer.clearRect(0,0,w,h)
    layer.drawImage(rot.canvas,w/2+4*(x-650*k),1200+4*(y-650*k),5200*k,5200*k)
    const src=layer.getImageData(0,0,w,h).data
    const {map,first,rows}=lookup??=mapping(-300,300,w,h)
    const dst=ctx.getImageData(0,first,width,rows),out=dst.data
    for(let i=0;i<map.length;i++){
      const j=map[i]
      if(j<0||!src[j+3])continue
      const a=src[j+3]/255
      const behind=out[i*4+3]/255*(1-a),alpha=a+behind
      for(let k=0;k<3;k++)out[i*4+k]=(src[j+k]*a+out[i*4+k]*behind)/alpha
      out[i*4+3]=255*alpha
    }
    ctx.putImageData(dst,0,first)
  }
  return project
}
