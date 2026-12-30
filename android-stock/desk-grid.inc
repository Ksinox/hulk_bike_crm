  // В плиточном каталоге нет строк .gesture, поэтому обрабатываем удержание отдельно.
  let gridPress,gridHeld
  const stopPress=()=>{clearTimeout(gridPress?.timer);gridPress=null}
  document.addEventListener('pointerdown',e=>{
    stopPress();gridHeld=null
    const el=e.target.closest('.gridmode [data-a^="part:"]')
    if(!el||e.button!==0||!e.isPrimary||!dir())return
    const t=gridPress={x:e.clientX,y:e.clientY,id:e.pointerId}
    t.timer=setTimeout(()=>{
      if(gridPress!==t||!el.isConnected)return
      gridHeld=el;stopPress()
      actionsFor(product(+el.dataset.a.split(':')[1]),true)
    },520)
  },true)
  document.addEventListener('pointermove',e=>{
    if(gridPress&&Math.hypot(e.clientX-gridPress.x,e.clientY-gridPress.y)>10)stopPress()
  },true)
  for(const name of ['pointerup','pointercancel','scroll'])document.addEventListener(name,stopPress,true)
  document.addEventListener('click',e=>{
    if(gridHeld&&e.detail){gridHeld=null;e.preventDefault();e.stopImmediatePropagation()}
  },true)
  document.addEventListener('contextmenu',e=>{
    if(e.target.closest('.gridmode [data-a^="part:"]'))e.preventDefault()
  },true)
