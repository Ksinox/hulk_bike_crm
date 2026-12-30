'use strict'
let scanner, decoderReady, closingScan=false
const skuKey = value => value.normalize('NFKC').toLowerCase().replace(/\s/g,'')
function stopStream(session) {
  clearTimeout(session.timer)
  session.stream?.getTracks().forEach(track=>track.stop())
  session.stream=null
  session.video.srcObject=null
}
function closeCamera(back=true) {
  const current=scanner
  if(!current)return
  scanner=null
  stopStream(current)
  window.visualViewport?.removeEventListener('resize',current.resize)
  current.el.remove()
  $('main').inert=false
  if(back&&history.state?.camera){closingScan=true;history.back()}
}
function openScanner(field) {
  if(scanner)return
  document.activeElement?.blur()
  const el=document.createElement('section')
  el.className='scanScreen'
  el.setAttribute('role','dialog')
  el.setAttribute('aria-modal','true')
  el.setAttribute('aria-label','Сканирование кода')
  el.innerHTML=`
    <video autoplay muted playsinline id="camera"></video>
    <header><b>Сканировать код</b><button type="button" id="closeScan">✕  Закрыть</button></header>
    <button id="stockTorch" hidden type="button" aria-pressed="false">Фонарик</button>
    <div class="finder" aria-hidden="true"><span></span></div>
    <div class="scanHelp">
      <p role="status" id="scanStatus">Поместите весь штрихкод в рамку</p>
      <section id="scanReview" hidden><input aria-label="Исправить считанный код" type="text" id="scanValue" maxlength="64" autocomplete="off" autocapitalize="off" spellcheck="false"><div>
        <button type="button" id="againScan">Ещё раз</button>
        <button type="button" id="useScan">Подставить</button>
      </div></section>
      <button type="button" id="manualScan">Ввести вручную</button>
      <form id="manualCode" hidden data-type="scan">
        <input type="text" autocomplete="off" autocapitalize="off" spellcheck="false" name="code"
               placeholder="Артикул или штрихкод" aria-label="Артикул или штрихкод" maxlength="64" required>
        <button type="submit">${field?'Подставить':'Найти'}</button>
      </form>
    </div>`
  $('main').inert=true
  document.body.append(el)
  history.pushState({camera:true},'')
  const session=scanner={el,field,video:$('#camera'),resize(){
    el.style.height=(window.visualViewport?.height||innerHeight)+'px'
  }}
  session.resize()
  window.visualViewport?.addEventListener('resize',session.resize)
  $('#closeScan').onclick=()=>closeCamera()
  $('#closeScan').focus({preventScroll:true})
  $('#manualScan').onclick=()=>{
    session.manual=true
    stopStream(session)
    el.classList.add('manual')
    $('#stockTorch').hidden=true
    $('#manualScan').hidden=true
    $('#manualCode').hidden=false
    $('#scanStatus').textContent='Введите артикул или штрихкод'
    $('#manualCode input').focus()
  }
  void readCamera(session)
}
function acceptCode(value) {
  const code=value.trim()
  if(!scanner)return
  if(!skuKey(code)||code.length>64||/[\r\n]/.test(code)){
    $('#scanStatus').textContent='Нужен код товара длиной до 64 символов'
    return
  }
  const {field,manual}=scanner
  const reuse=!field&&route==='home'
  if(reuse)history.replaceState({terminal:true},'')
  closeCamera(!reuse)
  if(typeof field==="function")return field(code)
  if(field){
    field.value=code
    field.dispatchEvent(new Event('input',{bubbles:true}))
    field.scrollIntoView({block:'nearest'})
    alertUser('Код подставлен')
    return
  }
  findCode(code,!manual)
}
// Require agreement across distinct frames. A partial ITF/Code39 hit can
// otherwise replace a long EAN from a glossy label with a shorter number.
function stableRead(){
  let last='',count=0,at=0
  return (value,format,now)=>{
    if(!value||value.length>64||!skuKey(value)||/[\x00-\x1f\x7f]/.test(value))return
    const ean=format==='EAN_13'||format==='EAN_8'
    if(ean){
      const size=format==='EAN_13'?13:8
      if(value.length!==size||!/^[0-9]+$/.test(value)||
        [...value].reverse().reduce((s,c,i)=>s+Number(c)*(i%2?3:1),0)%10)return
    }
    const key=format+'|'+value
    count=last===key&&now-at<=900?count+1:1
    last=key;at=now
    return count>=(ean||format==='CODE_128'||format==='QR_CODE'?2:3)
  }
}
function reviewScan(session,code,format,shot){
  if(session!==scanner||session.manual)return
  const panel=$('#scanReview'),status=$('#scanStatus')
  stopStream(session)
  session.el.classList.add('review')
  shot.id='frameShot'
  shot.setAttribute('aria-label','Снимок кода. Нажмите для увеличения')
  shot.onclick=()=>shot.classList.toggle('zoomShot')
  panel.parentElement.before(shot)
  panel.hidden=false
  $('#manualScan').hidden=true
  status.textContent='Сверьте с этикеткой · '+format.replaceAll('_','-')
  const value=$('#scanValue')
  value.value=code
  value.inputMode=/^[0-9]+$/.test(code)?'numeric':'text'
  status.textContent+=' · нажмите на код для правки'
  value.oninput=()=>{
    const changed=value.value.trim()
    $('#useScan').disabled=!skuKey(changed)
    status.textContent=changed===code?'Сверьте с этикеткой':'Исправлено вручную · было '+code
  }
  value.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();value.blur()}}
  $('#useScan').textContent='Подтвердить'
  $('#useScan').onclick=()=>acceptCode(value.value)
  $('#againScan').onclick=()=>{
    panel.hidden=true
    $('#manualScan').hidden=false
    status.textContent='Поместите весь штрихкод в рамку'
    session.el.classList.remove('review')
    shot.remove()
    $('#stockTorch').setAttribute('aria-pressed','false')
    $('#stockTorch').textContent='Фонарик'
    void readCamera(session)
  }
}
async function readCamera(session) {
  const {video}=session
  const active=()=>scanner===session&&!session.manual
  try{
    const media=await navigator.mediaDevices.getUserMedia({
      video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false
    })
    if(!active()){media.getTracks().forEach(t=>t.stop());return}
    session.stream=media
    video.srcObject=media
    await video.play()
    if(!active())return
    const light=media.getVideoTracks()[0],toggle=session.el.querySelector('#stockTorch')
    if(light?.getCapabilities?.().focusMode?.includes('continuous'))
      void light.applyConstraints({advanced:[{focusMode:'continuous'}]}).catch(()=>{})
    if(light?.getCapabilities?.().torch&&light.applyConstraints){
      toggle.hidden=false
      toggle.onclick=async()=>{
        if(!active()||toggle.disabled)return
        const on=toggle.getAttribute('aria-pressed')!=='true'
        toggle.disabled=true
        try{
          await light.applyConstraints({advanced:[{torch:on}]})
          if(!active())return
          toggle.setAttribute('aria-pressed',String(on))
          toggle.textContent=on?'Выключить фонарик':'Фонарик'
        }catch{
          if(active())$('#scanStatus').textContent='Камера не поддерживает переключение фонарика'
        }finally{toggle.disabled=false}
      }
    }
    if(!window.ZXing){
      decoderReady??=new Promise((resolve,reject)=>{
        const script=document.createElement('script')
        script.src='zxing-0.21.3.js'
        script.onload=resolve
        script.onerror=()=>{decoderReady=null;reject(new Error('decoder'))}
        document.head.append(script)
      })
      await decoderReady
    }
    if(!active())return
    const formats=['EAN_13','EAN_8','CODE_128','CODE_39','CODE_93','CODABAR','ITF','UPC_E','QR_CODE','DATA_MATRIX','AZTEC','PDF_417']
    // Without an explicit format list ZXing converts EAN-13 beginning in 0 into UPC-A.
    const hints=new Map([[ZXing.DecodeHintType.POSSIBLE_FORMATS,formats.map(key=>ZXing.BarcodeFormat[key])]])
    const reader=new ZXing.BrowserMultiFormatReader(hints)
    // Keep the UPC/EAN check digit and leading zeroes. Do not cast the value to a number.
    const line=linearReader()
    const frameImage=document.createElement('canvas'),ctx=frameImage.getContext('2d',{willReadFrequently:true})
    function start(){
      const stable=stableRead(),since=performance.now()
      let frame=-1
      const tick=()=>{
        if(!active())return
        if(video.currentTime!==frame){
          frame=video.currentTime
          let hit
          if(frameImage.width!==video.videoWidth||frameImage.height!==video.videoHeight){
            frameImage.width=video.videoWidth
            frameImage.height=video.videoHeight
          }
          // Decode the very pixels that the operator will review.
          try{
            ctx.drawImage(video,0,0)
            hit=line(frameImage)||reader.decodeBitmap(new ZXing.BinaryBitmap(
              new ZXing.HybridBinarizer(new ZXing.HTMLCanvasElementLuminanceSource(frameImage,true))))
          }catch{}
          if(hit){
            const code=hit.getText(),format=ZXing.BarcodeFormat[hit.getBarcodeFormat()]
            if(stable(code,format,performance.now()))return reviewScan(session,code,format,frameImage)
            $('#scanStatus').textContent='Проверяю код… Удерживайте этикетку в рамке'
          }else if(performance.now()-since>1700)
            $('#scanStatus').textContent='Не читается. Уберите блик, выровняйте код и немного отведите камеру'
        }
        session.timer=setTimeout(tick,65)
      }
      tick()
    }
    start()
  }catch{
    if(!active())return
    stopStream(session)
    session.el.querySelector('#stockTorch').hidden=true
    session.el.classList.add('unavailable')
    $('#scanStatus').textContent='Камера недоступна. Проверьте разрешение или введите код вручную.'
  }
}


// A dark counter outside the label can bias the full-frame threshold.
// Sample the centre of the finder separately, keeping the symbology's checksum.
function linearReader() {
  const canvas=document.createElement('canvas')
  canvas.height=1
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  const readers=[new ZXing.EAN13Reader(),new ZXing.Code128Reader()]
  return video=>{
    const width=video.width
    if(!width)return
    if(canvas.width!==width)canvas.width=width
    ctx.drawImage(video,0,Math.floor(video.height/2),width,1,0,0,width,1)
    const pixels=ctx.getImageData(0,0,width,1).data
    let lo=255,hi=0
    for(let x=Math.floor(width/4);x<width*0.75;x++){
      const level=pixels[4*x+1]
      lo=Math.min(lo,level);hi=Math.max(hi,level)
    }
    if(hi-lo<24)return
    const row=new ZXing.BitArray(width)
    for(let x=0;x<width;x++)if(pixels[4*x+1]<(hi+lo)/2)row.set(x)
    for(const reader of readers){
      try{return reader.decodeRow(0,row)}catch{}
    }
  }
}
