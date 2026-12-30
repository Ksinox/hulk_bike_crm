'use strict'

function editProduct(item) {
  const fields=entry('name','Название товара',item.name,'required maxlength="120"')+
    entry('sku','Артикул',item.sku,'maxlength=64')+'<div>'+entry('barcode','Штрихкод',item.barcode||'','maxlength="64" autocomplete="off" autocapitalize="off" spellcheck="false"')+
    btn('scanSku','Сканировать код','ScanBarcode','btn full codeAction')+'</div>'
  const content='<div class="createItem stack">'+fields+extraFields(item)+photoFields(item)+
    '<p>Остаток меняется отдельно через приход, выдачу или возврат.</p>'+
    submit('Сохранить')+btn('part:'+item.id,'Отмена','', 'btn full')+'</div>'
  terminal('Редактировать товар','',form(box(content),'editProduct'),'','','','part:'+item.id)
  $('main form').original={part:item.id,version:item.detail_version,previous:{name:item.name,sku:item.sku}}
}
async function saveProduct(form, fields) {
  const {part, previous}=form.original
  const name=fields.name.trim(), sku=fields.sku.trim(), barcode=fields.barcode.trim()
  if(!name||(!sku&&!barcode)){alertUser('Заполните название и код');return}
  await request('stock/edit',{part,previous,name,sku,barcode,extra:{...productExtra(form,fields),version:form.original.version}})
  // Keep only identity fields from this form, never a cached quantity.
  const current=db.items.find(p=>p.id===part)
  if(current)Object.assign(current,{name,sku,barcode})
  await sync(true)
  if(me){go('part','',part);alertUser('Изменения сохранены')}
}
