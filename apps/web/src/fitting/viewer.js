import {geometryByZone} from './zones.js'
import {noseProjector} from './projection.js'
import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'

import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {grainMaps,finish,lightbox} from './finishes.js'
import {canvas,gauge} from './art.js'
import {drawSurface,surfaces,slots,identify} from './stickers.js'

export const views={
  'Общий':[.713,.263,2.1,-.041,.51,-.103],
  'Клюв':[0,.75,.49,0,.662,.538],
  'Спереди':[0,.078,1.53,0,.537,0],
  'Слева':[Math.PI/2,.095,2.03,0,.55,-.055],
  'Справа':[-Math.PI/2,.095,2.03,0,.55,-.055],
  'Сзади':[Math.PI,.17,1.74,0,.522,-.04],
  'Приборы':[Math.PI,.97,.91,0,.966,.224],
  'Кожух':[.23,.17,.82,0,.965,.29],
  'Макет':[.681,.28,1.98,-.027,.509,-.095],
  'Левый борт':[1.57,.14,.95,.16,.51,-.338,.48],
  'Правый борт':[-1.57,.14,.95,-.16,.51,-.338,.48],
  'Левый порог':[1.57,.045,1.09,.15,.29,.097,.40],
  'Правый порог':[-1.57,.045,1.09,-.15,.29,.097,.40],
  'Левое зеркало':[0,.035,.32,.303,1.125,.17,.22],
  'Правое зеркало':[0,.035,.32,-.303,1.125,.17,.22],
  'Брызговик':[Math.PI,.52,.52,0,.358,-.819,.54]
}
export async function createViewer(container,signal,readOnly=false,onMove=()=>{}){
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true})
  const element=renderer.domElement
  container.append(element)
  renderer.toneMapping=T.NeutralToneMapping
  renderer.toneMappingExposure=1.03
  renderer.setPixelRatio(Math.min(1.75,window.devicePixelRatio||1))
  signal.addEventListener('abort',()=>{renderer.dispose();element.remove()},{once:true})
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(26,1,.025,25)
  const controls=new OrbitControls(camera,element)
  controls.enablePan=true;controls.minDistance=.5;controls.maxDistance=10
  controls.maxPolarAngle=Math.PI*.64
  controls.zoomSpeed=.8
  const pmrem=new T.PMREMGenerator(renderer)
  scene.environment=lightbox(pmrem)
  scene.environmentIntensity=.98
  pmrem.dispose()
  const key=new T.DirectionalLight(0xfff9f1,1.48)
  key.position.set(4,7,3)
  const edge=new T.DirectionalLight(0xe4eeff,1.42)
  edge.position.set(-4,5,-4)
  renderer.shadowMap.enabled=true
  renderer.shadowMap.autoUpdate=false
  renderer.shadowMap.type=T.PCFSoftShadowMap
  key.castShadow=true
  key.shadow.mapSize.setScalar(window.innerWidth<700?1024:2048)
  Object.assign(key.shadow.camera,{left:-1.22,right:1.22,bottom:-1.18,top:1.36,near:5,far:12})
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.normalBias=.0028
  key.shadow.bias=-.0002
  key.shadow.intensity=.7
  scene.add(key,edge,new T.HemisphereLight(0xffffff,0x9397a0,.65))
  function shadow(x,z,opacity,w,h){
    const c=canvas(128,128),g=c.createRadialGradient(64,64,0,64,64,64)
    g.addColorStop(0,'rgba(14,19,32,'+opacity+')')
    g.addColorStop(.48,'rgba(14,19,32,'+opacity*.47+')')
    g.addColorStop(1,'rgba(14,19,32,0)')
    c.fillStyle=g;c.fillRect(0,0,128,128)
    const plane=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:new T.CanvasTexture(c.canvas),transparent:true,depthWrite:false}))
    plane.rotation.x=-Math.PI/2
    plane.position.set(x,-.001,z);scene.add(plane)
  }
  shadow(0,0,.33,.92,2.27)
  for(const z of [-.58,.58]){shadow(0,z,.42,.44,.49);shadow(0,z,.65,.19,.32)}
  const response=await fetch(new URL('./jog.bin',import.meta.url),{signal})
  if(!response.ok||!response.body)throw Error('Не удалось загрузить модель')
  const raw=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const model=(await new GLTFLoader().parseAsync(raw,'')).scene
  signal.throwIfAborted()
  const twin=model.clone()
  const nose=model.getObjectByProperty('name','Front_cover')||model.children.find(o=>o.material?.name==='Nose')
  const project=noseProjector(nose.geometry,1024,1792,views['Клюв'])
  scene.add(model,twin)
  const maps=grainMaps()
  const materials=[model,twin].map((object,index)=>{
    const map={}
    object.traverse(m=>{
      if(!m.isMesh)return
      m.castShadow=m.material.name!=='Glaze';m.receiveShadow=true
      const name=m.material.name
      if(!map[name])map[name]=index?m.material.clone():m.material
      m.material=map[name]
    })
    finish(maps,object,map)
    const dials=new T.CanvasTexture(gauge())
    dials.colorSpace=T.SRGBColorSpace;dials.flipY=false
    map.Gauge.map=dials;map.Gauge.needsUpdate=true
    for(const z of surfaces){
      map[z].color.set(0xffffff)
      const [w,h]=z==='Nose'?[1024,1792]:z==='Rear'?[512,1024]:z.startsWith('Mirror')?[512,512]:
        z.startsWith('Rail')||z.startsWith('Lower')?[1536,256]:[1536,640]
      const ctx=canvas(w,h)
      const tex=new T.CanvasTexture(ctx.canvas)
      tex.colorSpace=T.SRGBColorSpace;tex.flipY=false
      tex.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy())
      map[z].map=tex;map[z].needsUpdate=true
    }
    return map
  })
  let comparing=false,width=1,height=1,selected='Общий',busy=false
  // Центры зон оклейки для подлёта камеры.
  const anchors={}
  model.traverse(m=>{
    if(!m.isMesh)return
    for(const slot of Object.values(slots)){
      if(m.material.name!==slot.part)continue
      const {uv,position}=m.geometry.attributes
      const [x,y,w,h]=slot.rect
      let min=Infinity,index=0
      for(let i=0;i<uv.count;i++){
        const d=(uv.getX(i)-x-w/2)**2+(uv.getY(i)-y-h/2)**2
        if(d<min){min=d;index=i}
      }
      anchors[slot.id]=new T.Vector3().fromBufferAttribute(position,index)
    }
  })
  const viewport=new T.Vector2()
  function redraw(){
    if(signal.aborted)return
    // setSize очищает буфер. Меняем размер вместе с отрисовкой нового кадра,
    // чтобы при раскрытии сайдбара не мелькал пустой фон.
    renderer.getSize(viewport)
    if(viewport.x!==width||viewport.y!==height)renderer.setSize(width,height,false)
    const columns=comparing?2:1,sw=width/columns
    camera.aspect=sw/height;camera.updateProjectionMatrix()
    renderer.setScissorTest(true)
    for(let i=0;i<columns;i++){
      renderer.setViewport(sw*i,0,sw,height);renderer.setScissor(sw*i,0,sw,height)
      model.visible=i===0;twin.visible=i===1
      renderer.render(scene,camera)
    }
    renderer.setScissorTest(false)
    model.visible=true;twin.visible=false
    const stage=document.getElementById('stage')
    if(stage){
      stage.dataset.angle=selected
      stage.dataset.side=camera.position.x<controls.target.x?'right':'left'
    }
  }
  function queue(){
    if(!busy)requestAnimationFrame(()=>{busy=false;redraw()})
    busy=true
  }
  function update(state,zone){
    if(!zone||zone==='Face')project.bounds=null
    for(let i=0;i<(comparing?2:1);i++){
      const paint=comparing?['#f7f8fa','#262931'][i]:state.paint
      materials[i].Body.color.set(paint)
      for(const z of zone?[slots[zone]?.part||zone]:surfaces){
        const tex=materials[i][z].map
        drawSurface(tex.image.getContext('2d'),{...state,paint},z,project)
        tex.needsUpdate=true
      }
    }
    queue()
  }
  let flight=0,detail=null,finishFlight=null,manual=false
  function stop(){
    cancelAnimationFrame(flight)
    finishFlight=null
  }
  function view(name,id=null,instant=false){
    stop()
    highlight(null)
    manual=false;selected=name;detail=id
    let [az,elev,w,x,y,z,h]=views[name]
    const garage=!!document.getElementById('parts')
    const portrait=width<600
    const space=name==='Макет'?.777:(garage?(portrait?.73:name==='Общий'?.81:.86):.675)*(comparing?.88:1)
    h??=name==='Клюв'?.57:name==='Кожух'?.61:name==='Приборы'?.43:1.28
    if(name==='Общий')w=garage?(portrait?1.53:1.67):1.88
    if(name==='Спереди'||name==='Сзади')w=.91
    if(name==='Общий'&&garage){x=-.073;y=.503}
    if(id&&anchors[id]){
      const a=anchors[id]
      if(name==='Клюв'){
        const stripe=id.startsWith('Stripe')
        if(id==='Number')elev=.375
        az=stripe?Math.sign(a.x)*.59:0
        w=stripe?.39:id==='Number'?.39:.43
        h=stripe?.57:id==='Face'?.58:id==='Number'?.288:.37
        x=a.x;y=a.y;z=a.z
        if(id==='Face'){y+=.108;z-=.104}
      }else if(name==='Кожух'){
        az=.03;elev=.83;w=.49;h=.31;x=0;y=a.y;z=a.z
      }else if(id.startsWith('Lower')){
        x=a.x;y=a.y;z=a.z;w=.56;h=.29
      }else if(id.startsWith('Rail')){
        x=a.x;y=a.y;z=a.z;w=.82;h=.33
      }else if(id.startsWith('Mirror')){
        x=a.x;y=a.y;z=a.z;az=Math.sign(x)*.32
      }else if(id==='Rear'){
        x=a.x;y=a.y;z=a.z;h=.36;w=.35
      }
    }
    const dist=Math.max(h/space,w*height*(comparing?2:1)/width)/(2*Math.tan(camera.fov*Math.PI/360))
    const target=new T.Vector3(x,y,z),start=controls.target.clone()
    const from=new T.Spherical().setFromVector3(camera.position.clone().sub(start))
    const turn=Math.atan2(Math.sin(az-from.theta),Math.cos(az-from.theta))
    const arc=Math.min(1.7,start.distanceTo(target)*.68+Math.abs(turn)*.23)
    function place(t){
      controls.target.lerpVectors(start,target,t)
      camera.position.setFromSphericalCoords(
        T.MathUtils.lerp(from.radius,dist,t)+arc*4*t*(1-t),
        T.MathUtils.lerp(from.phi,Math.PI/2-elev,t),from.theta+turn*t
      ).add(controls.target)
      controls.update()
    }
    if(!garage||instant||matchMedia('(prefers-reduced-motion: reduce)').matches){
      place(1);queue();return
    }
    const then=performance.now(),duration=520+Math.min(380,arc*285)
    finishFlight=()=>{stop();place(1)}
    function tick(now){
      const t=T.MathUtils.clamp((now-then)/duration,0,1)
      place(t*t*t*(10+t*(6*t-15)))
      if(t<1)flight=requestAnimationFrame(tick)
      else finishFlight=null
    }
    flight=requestAnimationFrame(tick)
  }
  function resize(){
    if(!container.clientWidth||!container.clientHeight)return
    width=container.clientWidth;height=container.clientHeight
    if(!manual)view(selected,detail,!finishFlight)
    queue()
  }
  controls.addEventListener('change',queue)
  controls.addEventListener('start',()=>{stop();manual=true;onMove()})
  container.addEventListener('keydown',e=>{
    if(e.key==='Home'){e.preventDefault();view('Общий');return}
    if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','+','=','-'].includes(e.key))return
    e.preventDefault();highlight(null);stop();manual=true;onMove()
    const p=new T.Spherical().setFromVector3(camera.position.clone().sub(controls.target))
    if(e.key==='ArrowLeft')p.theta-=.13
    if(e.key==='ArrowRight')p.theta+=.13
    if(e.key==='ArrowDown')p.phi+=.09
    if(e.key==='ArrowUp')p.phi-=.09
    if('+=-'.includes(e.key))p.radius*=e.key==='-'?1.1:.91
    camera.position.setFromSpherical(p.makeSafe()).add(controls.target);controls.update()
  },{signal})
  const ray=new T.Raycaster()
  // Подсветка живёт в сцене отдельно от модели и не попадает в GLB.
  const shine=new T.MeshBasicMaterial({color:0xb1ff32,transparent:true,opacity:.36,
    depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
    side:T.DoubleSide,toneMapped:false})
  const overlays=new Map()
  model.updateMatrixWorld(true)
  model.traverse(o=>{
    if(!o.isMesh||!surfaces.includes(o.material.name))return
    const groups=o.material.name==='Nose'?geometryByZone(o.geometry):{[o.material.name]:null}
    for(const [key,indices] of Object.entries(groups)){
      const geometry=indices?new T.BufferGeometry().setAttribute('position',o.geometry.attributes.position).setIndex(indices):o.geometry
      const copy=new T.Mesh(geometry,shine)
      copy.matrixAutoUpdate=false;copy.matrix.copy(o.matrixWorld)
      copy.visible=false
      scene.add(copy)
      if(!overlays.has(key))overlays.set(key,[])
      overlays.get(key).push(copy)
    }
  })
  let pressed=null,lit=null,hoverFrame=0
  function highlight(id){
    const part=id==='Word'?'Face':id??null
    if(lit===part)return
    for(const o of overlays.get(lit)||[])o.visible=false
    for(const o of overlays.get(part)||[])o.visible=true
    lit=part
    element.style.cursor=lit?'pointer':''
    container.dispatchEvent(new CustomEvent('highlight',{detail:id}))
    queue()
  }
  function hitAt(e){
    const box=element.getBoundingClientRect()
    const tx=(e.clientX-box.left)/box.width*(comparing?2:1)
    const ty=(e.clientY-box.top)/box.height
    camera.updateMatrixWorld()
    ray.setFromCamera(new T.Vector2((tx%1)*2-1,1-ty*2),camera)
    const hit=ray.intersectObject(model,true).find(h=>h.object.visible)
    return hit?{id:identify(hit.object.material.name,hit.uv)}:null
  }
  function unlight(){
    cancelAnimationFrame(hoverFrame);highlight(null)
  }
  container.addEventListener('previewpart',e=>{
    unlight()
    if(!comparing&&!readOnly)highlight(e.detail)
  },{signal})
  element.addEventListener('pointerdown',e=>{
    unlight()
    pressed=e.isPrimary&&e.button===0?{id:e.pointerId,x:e.clientX,y:e.clientY}:null
  })
  element.addEventListener('pointerleave',unlight)
  element.addEventListener('pointercancel',()=>{pressed=null;unlight()})
  window.addEventListener('blur',unlight)
  element.addEventListener('pointermove',e=>{
    if(pressed&&Math.hypot(e.clientX-pressed.x,e.clientY-pressed.y)>6)pressed=null
    if(e.buttons||e.pointerType==='touch'||comparing||readOnly)return
    cancelAnimationFrame(hoverFrame)
    hoverFrame=requestAnimationFrame(()=>{
      if(!finishFlight&&!pressed)highlight(hitAt(e)?.id)
    })
  })
  element.addEventListener('pointerup',e=>{
    if(readOnly||!pressed||e.pointerId!==pressed.id)return
    pressed=null
    const hit=hitAt(e)
    if(!hit)return
    if(!hit.id)container.dispatchEvent(new CustomEvent('unavailable'))
    else container.dispatchEvent(new CustomEvent('zonepick',{detail:hit}))
  })
  const observer=new ResizeObserver(resize)
  resize();observer.observe(container)
  signal.addEventListener('abort',()=>{
    stop();observer.disconnect();controls.dispose()
    window.removeEventListener('blur',unlight)
    cancelAnimationFrame(hoverFrame)
    scene.traverse(m=>{
      if(!m.isMesh)return
      m.geometry.dispose()
      for(const value of Object.values(m.material))if(value?.isTexture)value.dispose()
      m.material.dispose()
    })
    scene.environment?.dispose()
    key.shadow.dispose()
    renderer.forceContextLoss()
  },{once:true})
  return {
    view,update,
    surfaces(state,ink=true){
      const result={}
      model.traverse(o=>{
        if(o.isMesh&&surfaces.includes(o.material.name))result[o.material.name]={geometry:o.geometry,texture:o.material.map.image}
      })
      if(!ink)return result
      for(const [part,surface] of Object.entries(result)){
        const layer=canvas(surface.texture.width,surface.texture.height)
        drawSurface(layer,{...state,transparent:true},part,project)
        surface.ink=layer.canvas
      }
      return result
    },
    proof(){
      unlight();finishFlight?.()
      const before={width,height,selected,detail,eye:camera.position.clone(),target:controls.target.clone(),ratio:renderer.getPixelRatio()}
      try{
        width=1060;height=844
        renderer.setPixelRatio(1);renderer.setSize(width,height,false)
        return ['Слева','Справа','Клюв','Сзади'].map(name=>{
          view(name,null,true);redraw()
          const c=canvas(width,height)
          c.drawImage(element,0,0)
          return c.canvas
        })
      }finally{
        ;({width,height,selected,detail}=before)
        renderer.setPixelRatio(before.ratio);renderer.setSize(width,height,false)
        camera.position.copy(before.eye);controls.target.copy(before.target);controls.update();redraw()
      }
    },
    get bounds(){return project.bounds},
    compare(value,state){
      comparing=value
      update(state)
      view(comparing&&width<660&&selected==='Общий'?'Спереди':selected,detail)
      return selected
    },
    png(thumb=false){
      unlight();finishFlight?.()
      const dpr=renderer.getPixelRatio()
      if(!thumb)renderer.setPixelRatio(Math.max(dpr,Math.min(4,2100/width)))
      redraw()
      const c=canvas(thumb?200:element.width,thumb?128:element.height)
      const g=c.createLinearGradient(0,0,0,c.canvas.height)
      g.addColorStop(0,'#fafbfc');g.addColorStop(1,'#e4e7ea')
      c.fillStyle=g;c.fillRect(0,0,c.canvas.width,c.canvas.height)
      const k=Math.min(c.canvas.width/element.width,c.canvas.height/element.height)
      c.drawImage(element,(c.canvas.width-element.width*k)/2,(c.canvas.height-element.height*k)/2,element.width*k,element.height*k)
      if(!thumb){renderer.setPixelRatio(dpr);redraw()}
      return c.canvas.toDataURL('image/png')
    },
    cover(){
      const eye=camera.position.clone(),focus=controls.target.clone(),prev=selected,zone=detail
      const old={width,height,comparing,ratio:renderer.getPixelRatio()}
      try{
        comparing=false;width=400;height=254
        renderer.setPixelRatio(1);renderer.setSize(width,height,false)
        view('Макет',null,true);redraw()
        const c=canvas(width,height)
        c.fillStyle='#eef0f2';c.fillRect(0,0,width,height);c.drawImage(element,0,0)
        return c.canvas.toDataURL('image/webp',.84)
      }finally{
        ;({width,height,comparing}=old);selected=prev;detail=zone
        renderer.setPixelRatio(old.ratio);renderer.setSize(width,height,false)
        camera.position.copy(eye);controls.target.copy(focus);controls.update();redraw()
      }
    },
  }
}
