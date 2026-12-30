'use strict'
const photoUrl=p=>api+'stock/photo/'+p.id+'?v='+p.detail_version
function partExtra(p){
  const supplier=admin()&&db.suppliers.find(x=>x.id===p.supplier_ref)
  return (p.has_photo?'<img crossorigin="use-credentials" class="stockPhoto" alt="Фото товара" src="'+photoUrl(p)+'">':'')+
    (p.description?'<p class="description">'+esc(p.description)+'</p>':'')+
    (supplier?bill([['Поставщик',esc(supplier.name)]]):'')
}
function extraFields(p){
  const options=db.suppliers.map(s=>'<option value="'+esc(s.id)+'"'+
    (s.id===p?.supplier_ref?' selected':'')+'>'+esc(s.name)+'</option>').join('')
  return '<label>Описание<textarea name="description" rows="2" maxlength="2000">'+esc(p?.description)+'</textarea></label>'+
    '<label>Поставщик<select name="supplier" '+(options?'':'disabled')+'><option value="">'+
    (options?'Не выбран':'Справочник не подключён')+'</option>'+options+'</select></label>'
}
function photoFields(p){
  return '<section class="photoHolder"><div id="photoPreview">'+
    (p?.has_photo?'<img crossorigin="use-credentials" class="stockPhoto" alt="Фото товара" src="'+photoUrl(p)+'">':'')+
    '</div>'+btn('takePhoto',p?.has_photo?'Переснять':'Сфотографировать','Camera','btn full')+
    '<button type="button" class="btn full" data-a="clearPhoto" '+(p?.has_photo?'':'hidden')+'>Удалить фото</button></section>'
}
function productExtra(form,fields){
  return {description:fields.description.trim(),supplier:fields.supplier||null,photo:form.photoChange}
}
function setPhoto(value){
  const form=$('main form')
  form.photoChange=value
  $('#photoPreview').innerHTML=value?'<img class="stockPhoto" alt="Новое фото" src="data:image/jpeg;base64,'+value+'">':''
  $('[data-a=takePhoto]').textContent=value?'Переснять':'Сфотографировать'
  $('[data-a=clearPhoto]').hidden=!value
}
async function takePhoto(){
  if(scanner)return
  document.activeElement?.blur()
  const el=document.createElement('section')
  el.className='scanScreen'
  el.setAttribute('role','dialog')
  el.setAttribute('aria-label','Фото товара')
  el.setAttribute('aria-modal','true')
  el.innerHTML='<video autoplay playsinline muted id="camera" style="object-fit:contain"></video>'+
    '<header><b>Фото товара</b><button id="closeScan" type="button">✕ Закрыть</button></header>'+
    '<div class="scanHelp"><p id="photoStatus" role="status"></p><button id="shutter" type="button" disabled>Снять фото</button></div>'
  $('main').inert=true
  document.body.append(el)
  history.pushState({camera:true},'')
  const session=scanner={el,video:$('#camera'),resize(){el.style.height=(visualViewport?.height||innerHeight)+'px'}}
  session.resize()
  window.visualViewport?.addEventListener('resize',session.resize)
  $('#closeScan').onclick=()=>closeCamera()
  $('#closeScan').focus()
  const video=session.video
  try{
    const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false})
    if(scanner!==session){stream.getTracks().forEach(t=>t.stop());return}
    session.stream=stream;video.srcObject=stream
    await video.play()
    if(scanner!==session)return
    $('#shutter').disabled=false
    $('#shutter').onclick=()=>{
      if(!video.videoWidth)return
      const canvas=document.createElement('canvas')
      const ratio=Math.min(1,960/Math.max(video.videoWidth,video.videoHeight))
      canvas.width=Math.round(ratio*video.videoWidth);canvas.height=Math.round(ratio*video.videoHeight)
      canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height)
      let jpeg=canvas.toDataURL('image/jpeg',0.8).split(',')[1]
      if(jpeg.length>800000)jpeg=canvas.toDataURL('image/jpeg',0.55).split(',')[1]
      if(!jpeg||jpeg.length>800000){$('#photoStatus').textContent='Слишком большое фото. Снимите ещё раз.';return}
      closeCamera()
      setPhoto(jpeg)
    }
  }catch{
    if(scanner!==session)return
    stopStream(session)
    $('#photoStatus').textContent='Камера недоступна. Проверьте разрешение или сохраните товар без фото.'
  }
}
