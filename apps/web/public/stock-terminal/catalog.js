let browse
function resetBrowse(){
  browse={field:'all',phrase:false,stock:'any',sort:'new'}
}
function optionList(key, pairs){
  return pairs.map(([value,label])=>'<option value="'+value+'"'+
    (browse[key]===value?' selected':'')+'>'+label+'</option>').join('')
}
function catalogOptions(){
  return '<details class="catalogOptions"><summary id="optionsTitle">Параметры поиска</summary>'+
    '<div class="catalogGrid">'+
    '<label>Где искать<select id="field">'+optionList('field',[['all','Везде'],['name','Название'],['sku','Код']])+'</select></label>'+
    '<label>Остаток<select id="stockFilter">'+optionList('stock',[['any','Все'],['available','Есть'],['empty','Нет'],['held','У меня']])+'</select></label>'+
    '<label>Порядок<select id="sortBy">'+optionList('sort',[['new','Новые'],['name','А → Я'],['sku','Код'],['asc','Меньше'],['desc','Больше']])+'</select></label>'+
    '<label class="match"><input type="checkbox" id="phrase"'+(browse.phrase?' checked':'')+'>Фраза целиком</label>'+
    '</div>'+btn('resetBrowse','Сбросить')+'</details>'
}

// Поиск из goods-search.js прототипа. Из доступных полей API используются название и артикул.
const norm = s=>s.trim().toLowerCase().replace(/ё/g,'е')
function refreshList(){
  const text=norm(query)
  const tokens=browse.phrase?[text]:text.split(/\s+/)
  const exact=scanLookup&&db.items.find(p=>(skuKey(p.sku)===skuKey(query)||p.codes?.some(c=>skuKey(c)===skuKey(query))))
  const items=db.items.filter(p=>{
    if(kind==='return'&&!p.held)return false
    if(browse.stock==='available'&&!p.quantity)return false
    if(browse.stock==='empty'&&p.quantity)return false
    if(browse.stock==='held'&&!p.held)return false
    if(scanLookup)return exact===p
    const values=(browse.field==='all'?[p.sku,p.name,p.description||"",...(p.codes||[])]:[p[browse.field],...(browse.field==="sku"?p.codes||[]:[])]).map(norm)
    return tokens.every(t=>values.some(v=>v.includes(t)))
  })
  if(browse.sort==='name'||browse.sort==='sku')items.sort((a,b)=>a[browse.sort].localeCompare(b[browse.sort],'ru',{numeric:true}))
  if(browse.sort==='asc'||browse.sort==='desc')items.sort((a,b)=>(a.quantity-b.quantity)*(browse.sort==='asc'?1:-1))
  const active=browse.field!=='all'||browse.stock!=='any'||browse.sort!=='new'||browse.phrase
  $('#optionsTitle').textContent=active?'Параметры поиска · изменены':'Параметры поиска'
  $('#results').innerHTML=items.map(p=>interactiveRow(p)+
    ((kind==='return'||browse.stock==='held')?'<div class="heldNote">У меня · '+num(p.held)+' шт.</div>':'')
  ).join('')||empty(query||active?'Товар не найден':kind==='return'?'Нет выданных вам товаров':'Пока нет товаров')
  const addButton=document.querySelector(".roundAdd");if(addButton)addButton.style.display=scanLookup?'none':''
  if(!items.length&&scanLookup){
    $('#results').innerHTML='<div class="scanMissing"><h2>'+(exact?'Товар не выдавался вам':'Товар не найден')+'</h2><p>'+esc(query)+'</p>'+
      (admin()&&!exact?primary('create','Добавить товар','Plus'):'')+'</div>'
  }
  $('#goodsTotal').textContent='Позиций: '+items.length+' · '+num(items.reduce((s,p)=>s+p.quantity,0))+' шт.'
}
document.addEventListener('change',e=>{
  if(!e.target.closest('.catalogOptions'))return
  browse={field:$('#field').value,stock:$('#stockFilter').value,phrase:$('#phrase').checked,sort:$('#sortBy').value}
  refreshList()
})
