'use strict'
function supplierOptions(value) {
  const list=db.suppliers.filter(s=>!s.hidden||s.id===value)
  return '<option value="">Не выбран</option>'+list.map(s=>
    '<option value="'+esc(s.id)+'"'+(s.id===value?' selected':'')+'>'+
    esc(s.name)+(s.hidden?' · скрыт':'')+'</option>').join('')
}
function suppliersDialog(){
  sheet('Поставщики',primary('newSupplier','Добавить поставщика','Plus')+
    '<input type="search" id="supplierSearch" placeholder="Поиск по названию" aria-label="Найти поставщика">'+
    '<div id="supplierList"></div><p id="supplierEmpty" hidden>Нет поставщиков</p>')
  const filter=()=>{
    const q=norm($('#supplierSearch').value)
    const rows=modal.supplierList.map((s,i)=>norm(s.name).includes(q)?
      btn('supplierEdit:'+i,esc(s.name)+(s.hidden?' · скрыт':'')+' · Изменить','','btn full supplierRow'):'').join('')
    $('#supplierList').innerHTML=rows
    $('#supplierEmpty').hidden=!!rows
  }
  modal.supplierList=[...db.suppliers]
  filter()
  $('#supplierSearch').oninput=filter
}
function supplierEditor(s){
  sheet(s?'Изменить поставщика':'Добавить поставщика',form(
    entry('supplierName','Название поставщика',s?.name||'','required maxlength="120"')+
    (s?'<label class="hideSupplier"><input type="checkbox" name="hidden" '+(s.hidden?'checked':'')+
      '> Скрыть из выбора</label><small>В сохранённых товарах поставщик останется.</small>':'')+
    submit(s?'Сохранить':'Добавить')+btn('suppliers','К списку','','btn full'),'supplier'))
  modal.querySelector('form').supplier=s
  modal.querySelector('input').focus()
}
async function saveSupplier(editor,fields){
  const old=editor.supplier
  const saved=await request('stock/suppliers',{name:fields.supplierName,
    ...(old?{id:old.id,version:old.version,hidden:!!fields.hidden}:{})})
  db.suppliers=[...db.suppliers.filter(s=>s.id!==saved.id),saved].sort((a,b)=>a.name.localeCompare(b.name,'ru'))
  const select=$('main select[name=supplier]')
  if(select){
    const value=old?select.value:saved.id
    select.innerHTML=supplierOptions(value)
    modal.close()
    alertUser(old?'Поставщик сохранён':'Поставщик добавлен и выбран')
  }else suppliersDialog()
}
