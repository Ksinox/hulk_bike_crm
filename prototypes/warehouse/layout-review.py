"""Статическая проекция ресурсов APK. Не запускает код приложения и не подменяет снимки устройства."""
from pathlib import Path
import sys, json, html
import xml.etree.ElementTree as ET

out = Path(sys.argv[1])
root = out / 'analysis'
result = json.loads((root / 'stock-layouts-ru.json').read_text(encoding='utf-8-sig'))
rea = result['normalized_result']
assert rea['locale'] == 'ru' and rea['metadata']['version_name'] == '2.1.54'
strings = {x['name']: x['value'] for x in rea['strings']}
android = '{http://schemas.android.com/apk/res/android}'
screens = {}
def view(name, files, title):
    nodes = {}
    for file in files.split():
        for el in ET.parse(root / 'decoded-ui/res/layout' / (file + '.xml')).iter():
            key = el.get(android+'id','').split('/')[-1]
            if key:
                nodes[key] = dict(layout=file, tag=el.tag.split('.')[-1], size=el.get(android+'textSize',''), visible=el.get(android+'visibility','visible'))
    screens[name] = dict(nodes=nodes, title=title, files=files.split(), body=[])
    def item(key, caption, value='', kind='line'):
        assert key in nodes, key
        if caption.startswith('@'):
            caption = strings[caption[1:]]
        screens[name]['body'].append([key, caption, value, kind])
    return item

row = view('reaGoods', 'content_tovar_custom_column custom_column_list_item activity_custom_list_item_editor', strings['caption_settings_custom_columns_goods'])
row('edtName','@caption_tov_name','Цвет','input')
row('siColumnType','Тип',strings['caption_list'])
row('siColumnExcel','Столбец Excel','','switch')
row('shColumnListTitle','@caption_list_values','','group')
for color in ('Чёрный','Синий','Серебристый'):
    row('item_name_text_view',color,'','drag')
row('add_button','','','add')
row = view('reaDocs','content_custom_column',strings['caption_settings_custom_columns'])
row('edtName','@caption_tov_name','Серия','input')
row('siColumnType','Тип',strings['caption_string_column_type'])
row('shColumnDocTypes','Документы','','group')
for a,b in [('Inner','inner'),('Outer','outer'),('Invent','inventory'),('Move','move')]:
    row('siColumn'+a+'Doc','@caption_'+b+'_document','','switch')
row('siColumnExcel','Столбец Excel','','switch')
row = view('reaKit','activity_composition content_composition content_composition_list view_composition_item view_composite_document_line_item',strings['add_doc_hint_assemble'])
row('storeBar','Основной склад','','group')
row('tvName','Комплект ТО · Yamaha Jog','2 шт.','root')
row('tvName','Набор свечей','2 шт.','child')
row('tvQuantity','Свеча NGK','4 шт.','deep')
row('tvQuantity','Фильтр воздушный','2 шт.','child')
row('famAddChild','','','add')
row = view('reaRate','content_price_lists view_price_list_item view_price_list_binding_chip activity_price_list_items',strings['caption_price_lists'])
row('tvName','Мастерская','','root')
row('tvChipName','Основной склад','','chip')
row('famPriceLists','@caption_add_new_price_list','','group')
row('lvPriceLists','@caption_price_list_copy_base')
row('lvPriceLists','@caption_price_list_copy_other')
row('lvPriceLists','@caption_price_list_create_empty')
row('famPriceLists','','','add')
row = view('reaValue','content_print_value','Поле накладной')
row('spValueType','Тип значения','Встроенный')
row('edtCaption','@caption_tov_name','Кол-во','input')
row('spValue','@caption_value','Количество')
row('swWrapText','Переносить текст','','switch')
row('swUseTotals','Печатать итоги','','switch')
row('edtWidth','Ширина','10 %')
row('spSort','@caption_sort_column','Нет')
row = view('reaColor','activity_custom_list_item_editor','Значение списка')
row('edtName','@caption_tov_name','Синий','input')
row('rlIconColor','Цвет значка','','group')
row('btnColor','Синий','','chip')
row = view('reaDesk','content_price_lists view_price_list_item view_price_list_binding_chip activity_price_list_items',strings['caption_price_lists'])
row('tvName','Мастерская','','root')
row('tvChipName','Основной склад','','chip')
row('btnEditPriceList','Изменить')
row('btnDeletePriceList','Удалить')
row('hwBreadCrumbs','Все группы','','group')
row('lvPriceListItems','Свеча зажигания NGK','333 ₽')
row = view('reaStatus','view_doc_state_dialog',strings['preferences_document_state_default_title'])
row('rvStates','@text_document_state_paid')
row('rvStates','@text_document_state_unpaid')
row = view('reaPending','activity_document_payments content_document_payments view_document_payment_item',strings['caption_document_payments'])
row('tvPending','@caption_doc_summa_moved_paid_diff_summary','1 080 ₽','root')
row('tvInvoiced','@caption_doc_summa_moved_summary','5 080 ₽')
row('tvPaid','@caption_doc_summa_paid_summary','4 000 ₽')
row('tvSumma',strings['caption_date']+' · 28.12.2026','4 000 ₽')
row('famPayment','','','add')
for name,amount in [('reaPayment','1 080'),('reaPaymentEdit','4 000')]:
    row = view(name,'view_doc_payment',strings['caption_document_payments'])
    row('edtDate','@caption_date','28.12.2026','input')
    row('edtSumma','@caption_summa',amount,'input')
    row('edtComment','@hint_doc_description','','input')
proof={'version':rea['metadata']['version_name'],'sha256':rea['target']['sha256'],'evidence':result['evidence_id'],'screens':screens}
(out/'audit/layouts.json').write_text(json.dumps(proof,ensure_ascii=False,indent=2),encoding='utf-8')
def esc(v): return html.escape(v)
css="""*{box-sizing:border-box}body{margin:0;color:#242525;font:16px/1.35 Arial,sans-serif;background:white}
header{background:#e2f4f1;color:#075b54;font:bold 14px Arial;padding:12px 16px}
h1{font-size:19px;margin:17px 16px 22px}
section{margin:0 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:1px solid #eceeed;min-height:57px;padding:8px 0}
i{font-style:normal;text-align:right;color:#555}
.group,.chip{font-size:14px;color:#00796b;font-weight:bold}
.input{display:grid;font-size:13px;color:#00796b;border-color:#00796b;gap:2px}.input i{font-size:17px;color:#242525;text-align:left}
.root{font-weight:bold}.child{margin-left:34px}.deep{margin-left:60px}
.child,.deep{border-left:2px solid #9edcd2;padding-left:13px}
.switch i{height:15px;width:33px;border-radius:20px;background:#a0dfd7;position:relative}
.switch i:after{content:'';position:absolute;right:0;top:-3px;background:#00897b;border-radius:22px;width:21px;height:21px}
.drag i{width:13px;height:21px;background:radial-gradient(#009688 1.5px,transparent 1.7px) 0 0/6px 6px}
.add{float:right;justify-content:center;min-height:54px;width:54px;height:54px;background:#ffbc00;color:white;border:0;border-radius:54px;margin-top:22px;font-size:29px}
footer{position:fixed;bottom:0;padding:16px;font-size:13px;color:#5a6665;background:#f7f9f9;width:100%}"""
for key,data in screens.items():
    markup=''.join('<section data-id="'+i+'" class="'+kind+'"><span>'+esc(label if kind!='add' else '+')+'</span><i>'+esc(value)+'</i></section>' for i,label,value,kind in data['body'])
    (out/'audit'/(key+'.html')).write_text('<!doctype html><html lang="ru"><meta charset="utf-8"><style>'+css+'</style><header>REA · Схема по ресурсам APK</header><h1>'+esc(data['title'])+'</h1>'+markup+'<footer>Структура из XML · Пример данных<br>Точные стили и поведение не подтверждены</footer></html>',encoding='utf-8')
print(len(screens), 'экранов,',sum(len(x['nodes']) for x in screens.values()),'ID элементов')
