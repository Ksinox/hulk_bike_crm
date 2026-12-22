import * as T from 'three'
import {canvas} from './art.js'

// Рельеф в UV, заданный воспроизводимым сигналом с несколькими частотами.
function grain(size,rx,ry,pebbles){
  const c=canvas(size,size),img=c.createImageData(size,size),a=img.data
  let seed=341
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const grid=64,dx=new Float32Array(grid*grid),dy=dx.slice(),field=new Float32Array(size**2)
  for(let i=0;i<dx.length;i++){dx[i]=rand()*.84+.08;dy[i]=rand()*.84+.08}
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    let u=x*grid/size,v=y*grid/size,d=2,e=2
    for(let i=Math.floor(u)-1;i<=Math.floor(u)+1;i++)for(let j=Math.floor(v)-1;j<=Math.floor(v)+1;j++){
      const n=((j+grid)%grid)*grid+(i+grid)%grid
      const r=(u-i-dx[n])**2+(v-j-dy[n])**2
      if(r<d){e=d;d=r}else if(r<e)e=r
    }
    field[y*size+x]=pebbles?Math.min(.26,Math.sqrt(e)-Math.sqrt(d))*.95+rand()*.04:rand()*.13
  }
  const h=(x,y)=>field[((y+size)%size)*size+(x+size)%size]
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=4*(y*size+x)
    a[i]=128+300*(h(x-1,y)-h(x+1,y))
    a[i+1]=128+300*(h(x,y-1)-h(x,y+1));a[i+2]=245;a[i+3]=255
  }
  c.putImageData(img,0,0)
  const tex=new T.CanvasTexture(c.canvas)
  tex.flipY=false;tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.repeat.set(rx,ry);tex.anisotropy=4
  return tex
}

export function grainMaps(){
  return {Leather:[grain(512,5,4,true),.56],Rubber:[grain(256,6,2,false),.26],Trim:[grain(256,3,2,false),.18]}
}
export function finish(maps,model,mat){
  for(const [name,[normal,scale]] of Object.entries(maps)){
    mat[name].normalMap=normal
    mat[name].normalScale.set(scale,scale)
  }
  model.traverse(o=>{
    if(!o.isMesh||!o.material.normalMap||o.geometry.attributes.tangent)return
    o.geometry.computeTangents()
    const {tangent,normal}=o.geometry.attributes
    for(let j=0;j<tangent.count;j++){
      const t=new T.Vector3().fromBufferAttribute(tangent,j)
      if(t.lengthSq()>.9)continue
      const n=new T.Vector3().fromBufferAttribute(normal,j)
      t.set(Math.abs(n.y)>.9?1:0,Math.abs(n.y)>.9?0:1,0).cross(n).normalize()
      tangent.setXYZW(j,t.x,t.y,t.z,1)
    }
  })
  for(const name of ['Body','Left','Right','Nose','Cowl','Glaze','Amber','Red']){
    const base=mat[name],coat=new T.MeshPhysicalMaterial()
    T.MeshStandardMaterial.prototype.copy.call(coat,base)
    coat.clearcoat=name==='Glaze'?.92:.52
    coat.clearcoatRoughness=.142
    coat.defines={STANDARD:'',PHYSICAL:''}
    model.traverse(o=>{if(o.isMesh&&o.material===base)o.material=coat})
    mat[name]=coat
  }
  mat.Glaze.depthWrite=false
}

// Панели света и тёмные экраны студии для длинных отражений на пластике.
export function lightbox(pmrem){
  const w=1024,h=512,data=new Float32Array(w*h*4)
  const strips=[[-2.13,.53,.42,.14,4.6],[-.73,.34,.135,.49,3.45],[.59,.48,.30,.15,3.8],[1.84,.6,.096,.52,3.8],[2.65,.24,.28,.053,2.4],[.14,1.15,.85,.23,2.3]]
  for(let i=0;i<w*h;i++){
    const a=2*Math.PI*((i%w)/w-.5),b=Math.PI*(Math.floor(i/w)/h-.5)
    let e=b<-.11?.18-.09*Math.sin(b):.083+.26*Math.sin(b)
    for(const [x,y,dx,dy,p] of strips){
      const r=Math.max(Math.abs((a-x)/dx),Math.abs((b-y)/dy))
      if(r<2)e+=p/(1+r**11)
    }
    data[4*i]=e*(b<0?1.03:.99);data[4*i+1]=e;data[4*i+2]=e*(b<0?.96:1.04);data[4*i+3]=1
  }
  const hdr=new T.DataTexture(data,w,h,T.RGBAFormat,T.FloatType)
  hdr.mapping=T.EquirectangularReflectionMapping;hdr.needsUpdate=true
  const target=pmrem.fromEquirectangular(hdr)
  hdr.dispose()
  return target.texture
}
