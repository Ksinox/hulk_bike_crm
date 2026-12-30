if(window.parent!==window)window.addEventListener('message',function init(e){
 if(e.source!==parent||!e.ports[0]||!e.data?.data)return
 window.removeEventListener('message',init)
 const port=window.hbPort=e.ports[0]
 window.hbInput=e.data
 window.hbSave=json=>port.postMessage({type:'save',json})
 port.onmessage=({data})=>{
  if(data.back)return window.hbBack?.()
  if(data.code){
   if(window.hbScan?.forProduct){
    const t=document.querySelector('main [name=code]')
    if(t){t.value=data.code;t.dispatchEvent(new Event('input',{bubbles:true}))}
   }else if(window.hbScan?.trial){
    const el=document.querySelector('#lessonTest');if(el)el.textContent=data.code
   }else window.hbAccept(data.code)
  }
  if(data.photo){
    const input=document.querySelector('#snap')
    if(!input)return
    const dt=new DataTransfer()
    dt.items.add(new File([Uint8Array.from(atob(data.photo),c=>c.charCodeAt(0))],'camera.jpg',{type:'image/jpeg'}))
    input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}))
  }
 }
 document.addEventListener('click',e=>{
  if(e.target.closest('#snap,.picCapture')){
   e.preventDefault();e.stopImmediatePropagation();port.postMessage({type:'photo'})
  }
 },true)
 try{
 /*STOCK*/
 port.postMessage({type:'ready'})
 }catch(err){port.postMessage({type:'fail'});throw err}
})
