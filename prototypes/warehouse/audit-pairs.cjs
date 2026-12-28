// Снимки берутся только с двух тестовых Android, инструкция и контент — локально.
const path = require('node:path'),
  fs = require('node:fs')
const out = path.resolve(process.argv[2])
const pairs = [
  [
    'find-filter',
    'Поля поиска',
    '179originalFilter',
    'h179Filter',
    'Фраза и область поиска переключаются независимо. В Халк Байк активное поле отмечено галочкой.',
  ],
  [
    'find-sku',
    'Поиск по артикулу',
    '179sku',
    'h179sku',
    'По запросу CR7 найден один товар с артикулом CR7HSA. Остатки двух учебных складов различаются.',
  ],
  [
    'find-folder',
    'Вложенная группа',
    '179subfolder',
    'h179subfolder',
    'В группе Moto165 по запросу Parts нашлась подгруппа Parts165.',
  ],
  [
    'find-local',
    'В текущей группе',
    '179groupRestricted',
    'h179Local',
    'Поиск ограничен группой Moto165. В обеих базах внутри неё нет товара с CR7 в названии.',
  ],
  [
    'find-bar',
    'Поиск в списке',
    '179originalSearch',
    'h179search',
    'В обоих приложениях доступны ввод, микрофон, сканирование и фильтры. Учебные данные отличаются.',
  ],
  [
    'buyer-body',
    'Возврат от покупателя',
    '171buyerImportedFields',
    'h171buyerBodyFinal',
    'Слева StoDo открыл форму из Халк Байк. Покупатель и склад-отправитель сохранились.',
  ],
  [
    'vendor-body',
    'Возврат поставщику',
    '171vendorImportedFields',
    'h171vendorBodyFinal',
    'Слева StoDo открыл форму из Халк Байк. Проверены поставщик и склад-получатель.',
  ],
  [
    'buyer-return',
    'Параметры возврата от покупателя',
    '171buyerImportedTop',
    'h171buyerFinal',
    'Слева импортированная копия, справа исходная форма. Для копии при выгрузке использовано отдельное название.',
  ],
  [
    'vendor-return',
    'Параметры возврата поставщику',
    '171vendorImportedTop',
    'h171vendorFinal',
    'Обе формы A4 с полями 10 мм и нумерацией страниц.',
  ],
  [
    'inventory-menu',
    'Печать инвентаризации',
    'formsCountMenu170',
    'hStockCountMenu170',
    'В Халк Байк можно проверить ведомость до проведения документа.',
  ],
  [
    'inventory-top',
    'Загруженная форма',
    'form170Imported',
    'hStockCountImported170',
    'В обеих версиях открыта форма Inventory170 для инвентаризации.',
  ],
  [
    'inventory-body',
    'Поля таблицы',
    'form170ImportedBody2',
    'hStockCountBody170',
    'Один шаблон в двух приложениях. Две подписи «Штрих-код» не совпадают с содержимым.',
  ],
  [
    'inventory-photo',
    'Квадратное фото',
    'form170PhotoSquare',
    'hStockCountPhoto170',
    'Девятое изображение. Для печати включена квадратная ячейка.',
  ],
  [
    'inventory-fix',
    'Проверка подписей',
    'form170ImportedBody2',
    'hStockCountWarning170',
    'В исходной форме две колонки подписаны «Штрих-код». Справа можно исправить обе подписи до сохранения.',
  ],
  [
    'inventory-actions',
    'Действия с ведомостью',
    'form170Selected2',
    'hStockCountAction170',
    'Открытие, печать, отправка и локальное сохранение в PDF.',
  ],
  [
    'home-after',
    'Склад после обучения',
    'returnStock',
    'returnHulk',
    'Одинаковое расположение плиток. В эмуляторах разный набор учебных товаров и документов.',
  ],
  [
    'fresh',
    'Первый запуск Android',
    'freshRun',
    'freshChecked',
    'Новые профили Android с увеличенным масштабом. В системе выбран английский язык. Халк Байк работает на русском.',
  ],
  [
    'back-to-welcome',
    'Возврат с выбора полей',
    'freshNextBack',
    'freshTwoBack',
    'Системная кнопка «Назад» на втором шаге возвращает к приветствию, на первом закрывает приложение.',
  ],
  [
    'wire-start',
    'Внешний сканер',
    'external166',
    'hWire166',
    'В первом режиме доступны клавиатура и подтверждение кнопкой.',
  ],
  [
    'wire-keys',
    'Ввод по клавишам',
    'externalMode2166',
    'hWireTwo166',
    'Второй режим принимает последовательность клавиш и завершающий символ.',
  ],
  [
    'wire-typed',
    'Введённый код',
    'modeTwoTyped166',
    'hWireTyped166',
    'Один и тот же код на обоих устройствах до нажатия Enter.',
  ],
  [
    'wire-result',
    'Результат второго режима',
    'modeTwoRead166',
    'hWireRead166',
    'Две позиции найдены на обоих устройствах. Остатки не изменились.',
  ],
  [
    'wire-diag',
    'Диагностика',
    'extDiag166',
    'hWireDiag166',
    'В макете показаны число символов и клавиша завершения. Отправки журнала нет.',
  ],
  [
    'wire-gear',
    'Настройки из сканера',
    'extGear166',
    'hWireSettings166',
    'Открыты параметры текущего режима. Задержка и сигналы отличаются в тестовых базах.',
  ],
  ['wire-end', 'Завершающая клавиша', 'extSuffix166', 'hSuffix166', 'Выбор между Enter, Tab и пробелом.'],
  [
    'barcode-matches',
    'Один код у двух товаров',
    'choice166',
    'hChoice166',
    'После сканирования из главного меню показаны оба товара. В Халк Байк включён вид плитками.',
  ],
  [
    'barcode-edit',
    'Открытие второго совпадения',
    'choiceSelected166',
    'hChoiceSelected166',
    'В обеих базах открыта карточка M6-166 с тем же кодом, что и у болта.',
  ],
  [
    'barcode-document',
    'Выбор при приёмке',
    'choiceDoc166',
    'hChoiceDoc166',
    'Сканер ждёт выбора. В макете для каждой позиции выведены артикул, группа и остаток, если они есть.',
  ],
  [
    'barcode-line',
    'Количество выбранного товара',
    'chooseBolt166',
    'hChooseBolt166',
    'Выбран болт М6. В макете у директора включены цены. Документ ещё не проведён.',
  ],
  [
    'folder-new',
    'Добавление группы',
    'groupNew165',
    'hGroupNew165',
    'Отдельный экран. Название, код, цвет, склады и фотография.',
  ],
  [
    'folder-store',
    'Выбор складов',
    'groupStore165',
    'hGroupStore165',
    'Отключите «Все склады» и отметьте нужные. В учебной базе Халк Байк два склада.',
  ],
  [
    'folder-warn',
    'Пустой выбор складов',
    'groupWarn165',
    'hGroupWarn165',
    'Без выбранного склада форма остаётся открытой.',
  ],
  [
    'folder-color',
    'Цвет папки',
    'groupColor165',
    'hGroupColor165',
    'Пятнадцать цветов, сброс и выбор своего оттенка.',
  ],
  [
    'folder-gen',
    'Код группы',
    'groupGen165',
    'hGroupGen165',
    'Два варианта генерации. В макете выбор расположен внизу экрана.',
  ],
  [
    'folder-saved',
    'Группа в каталоге',
    'groupSaved165',
    'hGroupSaved165',
    'В обеих базах появилась Moto165. В Халк Байк включён вид плитками.',
  ],
  [
    'folder-empty',
    'Пустая папка',
    'groupEmpty165',
    'hGroupEmpty165',
    'Доступны добавление товара и создание вложенной группы. Домик возвращает к корню.',
  ],
  [
    'folder-childform',
    'Вложенная группа',
    'groupChildForm165',
    'hGroupChildForm165',
    'Подгруппа наследует склады родительской папки.',
  ],
  [
    'folder-same',
    'Совпадение названий',
    'groupSame165',
    'hGroupSame165',
    'При включённой проверке нельзя повторить имя группы даже на другом уровне.',
  ],
  [
    'folder-sub',
    'Вложенная папка',
    'groupSub165',
    'hGroupSub165',
    'Внутри Moto165 видна Parts165. Справа доступно меню действий.',
  ],
  [
    'folder-swipe',
    'Действия с группой',
    'groupSwipe165',
    'hGroupSwipe165',
    'Свайп влево открывает перенос, правку и удаление. В макете доступен и вызов с клавиатуры.',
  ],
  [
    'folder-move',
    'Перенос группы',
    'groupMove165',
    'hGroupMove165',
    'В оригинале открыт отдельный экран. В Халк Байк текущая папка отмечена галочкой в нижнем меню.',
  ],
  [
    'folder-target',
    'Перенос в корень',
    'groupTarget165',
    'hGroupTarget165',
    'Выбрано «Без группы». Для переноса требуется подтверждение.',
  ],
  [
    'folder-deleteparent',
    'Защита вложенных групп',
    'groupDeleteParent165',
    'hGroupDeleteParent165',
    'Удаление родителя заблокировано, пока в нём остаются другие группы.',
  ],
  [
    'catalog-menu-guide',
    'Обучение · дополнительные функции',
    'afterPicSave',
    'hMoreGuide',
    'Меню подсвечивается после знакомства с группами. В Халк Байк сразу названы доступные действия.',
  ],
  [
    'photo-name',
    'Фото без названия',
    'otherPicker1',
    'hPhotoBlank',
    'Сначала требуется название. Фокус возвращается в первое поле.',
  ],
  [
    'photo-picker',
    'Выбор альбома',
    'otherPicker3',
    'hOtherPicker3',
    'Альтернативный режим Android. Список альбомов зависит от содержимого устройства.',
  ],
  [
    'photo-crop',
    'Область снимка',
    'pickerAdj1',
    'hPickerAdj1',
    'Один исходный файл на обоих устройствах. Управление в макете перенесено вниз.',
  ],
  [
    'photo-corner',
    'Обрезка за верхний угол',
    'cropCorner164',
    'hCropCorner164',
    'Потяните за угол или переместите выделение внутри снимка.',
  ],
  [
    'photo-rotate',
    'Поворот вправо',
    'cropRotate164',
    'hCropRotate164',
    'Рамка поворачивается вместе с выбранным участком.',
  ],
  [
    'photo-mirror',
    'Выбор оси отражения',
    'cropFlip164',
    'hCropFlip164',
    'Доступны горизонтальная и вертикальная оси.',
  ],
  [
    'photo-vertical',
    'Вертикальное отражение',
    'cropVert164',
    'hCropVert164',
    'В обоих приложениях сохранена выбранная часть снимка.',
  ],
  [
    'inventory-new',
    'Инвентаризация',
    'invNew',
    'hInvNew',
    'Свойства свернуты. Кнопка «+» добавляет товар, другие действия находятся в меню.',
  ],
  [
    'inventory-missing',
    'Не пересчитанные товары',
    'invWarn',
    'hInvWarn',
    'При первом открытии показано предупреждение. Его можно отключить для своей роли.',
  ],
  [
    'inventory-list',
    'Отсутствующие товары',
    'invList',
    'hInvList',
    'Список исключает уже добавленные позиции. На обоих устройствах у гайки М6 15 шт., у болта М6 остаток 0.',
  ],
  [
    'inventory-select',
    'Выбор позиции',
    'invSel',
    'hInvSel',
    'Одинаковая гайка выбрана в обоих приложениях. В макете кнопка заранее сообщает, что фактический остаток станет нулевым.',
  ],
  [
    'inventory-sort',
    'Порядок товаров',
    'invSort',
    'hInvSort',
    'Можно переставить критерии за ручку и менять направление сортировки. Выбор сохраняется.',
  ],
  [
    'inventory-options',
    'Действия с ведомостью',
    'invNewOptions',
    'hInvOptions',
    'Печать и Excel доступны до проведения. Сохранить черновик и отменить ввод можно внизу меню.',
  ],
  [
    'inventory-fields',
    'Поля в строке документа',
    'invLook',
    'hInvLook',
    'Сверены семь переключателей и их начальные значения. Суммы зависят от прав сотрудника.',
  ],
  [
    'inventory-order',
    'Порядок товаров в документе',
    'invLookSort',
    'hInvLookSort',
    'Справа можно перетаскивать критерии. По умолчанию сохраняется порядок добавления.',
  ],
  [
    'inventory-zero',
    'Нулевой остаток',
    'invAdded',
    'hInvAdded',
    'Проверили на болте М6. В макете до проведения можно исправить количество и увидеть результат проверки.',
  ],
  [
    'return-start',
    'Возврат от покупателя',
    'ReturnAct1',
    'hReturnAct1',
    'Сначала открывается пустой документ. Кнопка «+» ведёт к доступным товарам.',
  ],
  [
    'return-pick',
    'Товар для возврата',
    'ReturnAct2',
    'hReturnAct2',
    'У каждой позиции видны исходный документ, дата, цена и доступный остаток. В макете цена указана за единицу.',
  ],
  [
    'return-qty',
    'Количество к возврату',
    'ReturnAct6',
    'hReturnAct6',
    'В обоих случаях подставлено доступное количество. В макете добавлены кнопки «−» и «+», расчёт суммы и остатка.',
  ],
  [
    'return-filter',
    'Поиск и фильтры',
    'ReturnAct8',
    'hReturnAct8',
    'Можно искать точное совпадение, выбрать поле или искать по номеру исходного документа.',
  ],
  [
    'return-swipe',
    'Убрать строку',
    'ReturnAct10',
    'hReturnAct10',
    'Свайп влево открывает удаление строки из ещё не проведённого документа.',
  ],
  [
    'return-vendor',
    'Возврат поставщику',
    'ReturnAct14',
    'hReturnAct14',
    'В списке доступны позиции из разных приходов. При разных единицах измерения макет показывает число позиций.',
  ],
  [
    'return-multi',
    'Выбор нескольких товаров',
    'ReturnAct16',
    'hRetSupplier16',
    'В макете итог внизу меняется вместе с выбором. В StoDo он остаётся общим для списка.',
  ],
  [
    'return-counter',
    'Добавлены две позиции',
    'ReturnAct17',
    'hRetSupplier17',
    'Значок справа показывает число выбранных строк. В макете после выбора поставщика остаются товары этого поставщика.',
  ],
  [
    'return-review',
    'Проверка возврата',
    'ReturnAct18',
    'hRetSupplier18',
    'В макете под товаром указан номер прихода. Склад меняется после проверки и проведения.',
  ],
  [
    'serial',
    'Номер прихода',
    'orderNumberQA',
    'hSerialIn',
    'Ввели TEST-164 в обоих приложениях. В StoDo следующему приходу предложен №000004. В макете дата показана в формате системы Android.',
  ],
  [
    'home',
    'Главный экран',
    'homeExcel',
    'hTableEnd',
    'Две независимые учебные базы. Количество товаров и документов различается.',
  ],
  [
    'doc-guide',
    'Подсказка в документах',
    'tipsDocs',
    'hGuideDocs',
    'Подсветка ведёт к созданию документа. Первое нажатие закрывает подсказку.',
  ],
  [
    'order-type',
    'Выбор заказа',
    'tipsOrderClick',
    'hGuideOrder',
    'В Халк Байк указано, кто получит товар. Заказ не изменяет остаток до проведения.',
  ],
  [
    'order-guide',
    'Реквизиты заказа',
    'tipsOrderDraft',
    'hGuideProps',
    'В обоих приложениях номер документа можно изменить вручную.',
  ],
  [
    'search-guide',
    'Параметры поиска',
    'tipsPickAdd',
    'hGuideFilter',
    'StoDo одновременно показывает две подсказки. В макете каждая показывается отдельно.',
  ],
  ['training', 'Первый запуск', 'RU1', 'lessonStatus', 'В Халк Байк пять шагов. Экран подписки исключён.'],
  ['fields', 'Поля карточки', 'RU2', 'lessonStatusNext', 'Включение полей и точность количества.'],
  ['list', 'Вид каталога', 'RU3', 'lessonStatusTable', 'У каждой учебной базы свой ассортимент.'],
  ['cards', 'Размер карточек', 'RUcard', 'lessonStatusThird', 'Переключение между списком и карточками.'],
  ['excel', 'Загрузка из таблицы', 'RU4', 'lessonStatusExcel', 'Вариант с остатками создаёт приход.'],
  [
    'scan',
    'Проверка сканера',
    'RU5',
    'lessonStatusScanner',
    'На Android для проверки доступны камера и внешний считыватель.',
  ],
  [
    'guide',
    'Подсказка на главной',
    'RU9',
    'h9',
    'Оригинал запущен с пустой базой. В макете есть учебные товары.',
  ],
  ['add', 'Добавление товара', 'RU11', 'h11', 'Подсветка ведёт к кнопке добавления.'],
  ['item', 'Новая карточка', 'RU14', 'h14', 'Количество меняется крупными кнопками.'],
  ['import', 'Выбор загрузки', 'ExcelLoad', 'hExcelLoad', 'В Халк Байк вариант выбирается одним нажатием.'],
  [
    'imported',
    'Результат импорта',
    'ExcelImported',
    'hExcelImported',
    'В макете можно открыть приход прямо из результата.',
  ],
  [
    'receipt',
    'Приход из одного файла',
    'ExcelDoc',
    'hExcelDoc',
    'Обе позиции сохранены. Номера разные, количество и сумма совпали. В Халк Байк проведённый документ доступен для отмены.',
  ],
  ['crop', 'Редактор снимка', 'gallery5', 'hgalcamNext7', 'Макет открывает редактор поверх карточки.'],
  [
    'photos',
    'Два фото товара',
    'galSelected',
    'hgalMatch',
    'Звезда ставит выбранное фото первым. Для второго снимка использованы разные тестовые изображения.',
  ],
  [
    'settings',
    'Настройки',
    'settingsA',
    'hSettingsA',
    'В макете дополнительно доступны роли, обучение, печатные формы и архив.',
  ],
  [
    'view',
    'Внешний вид',
    'settingsLook',
    'hSettingsLook',
    'Показ времени изменений включается для каждой роли отдельно.',
  ],
  ['theme', 'Тема приложения', 'themeSelect2', 'hThemeSelect', 'Системная, тёмная и светлая.'],
  [
    'dark',
    'Тёмная тема',
    'settingsDark',
    'hSettingsDark',
    'Слева время изменений включено, справа выключено.',
  ],
  [
    'catalog',
    'Варианты списка',
    'themeCatalog',
    'hThemeCatalog',
    'В оригинале выбран список. В макете выбраны маленькие карточки.',
  ],
  ['night', 'Главная в тёмной теме', 'darkMain', 'hDarkMainFinal', 'Сохранили синий цвет основных действий.'],
  [
    'backup',
    'Резервные копии',
    'backupA',
    'hBackupA',
    'В макете копии хранятся на устройстве. Сервер CRM ещё не подключён.',
  ],
  [
    'files',
    'Файлы и восстановление',
    'backupEnd',
    'hBackupB',
    'В оригинале база SQLite с расширением .bp. В макете собственный JSON. ZIP с фотографиями обрабатывается отдельно.',
  ],
  [
    'columns',
    'Столбцы файла',
    'excelFull',
    'hTableBegin',
    'В обоих приложениях наименование, штрихкод и количество занимают A, B и C. В макете доступны XLSX и CSV.',
  ],
  [
    'pictures',
    'Фотографии в Excel',
    'excelImages2',
    'hTableFinish',
    'Главное фото и ещё восемь изображений. В макете все девять столбцов в одной группе.',
  ],
  [
    'size',
    'Размер фотографий в Excel',
    'excelImagesSize',
    'hSize',
    'По умолчанию 300 пикселей. В макете изменение применяется после сохранения.',
  ],
]
const exists = (f) => fs.existsSync(path.join(out, 'audit', 'learn-' + f + '.png'))
const available = pairs.filter(([, , a, b]) => exists('orig' + a) && exists(b))
const html = `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Склад · Два эмулятора</title>
<style>*{box-sizing:border-box}body{margin:0;color:#142039;background:#f1f5fb;font:15px system-ui}main{max-width:740px;margin:auto;padding:14px}nav{display:flex;gap:8px}button,select{height:44px;background:white;border:1px solid #d5deef;border-radius:12px;padding:0 12px;color:#1547bd;font:inherit;font-weight:600;min-width:0}select{flex:1}button{width:46px;font-size:23px}button:disabled{opacity:.42}article{display:flex;gap:16px;justify-content:center;text-align:center;padding:14px 0}section{width:min(46%,310px,38vh)}img{display:block;width:100%;margin-top:8px;border-radius:10px}p{text-align:center;font-size:14px;line-height:1.55;max-width:610px;margin:0 auto 10px}small{display:block;color:#546782;text-align:center}a{color:#1451d5}footer{display:flex;justify-content:center;gap:20px;margin-top:12px}body.pair nav,body.pair footer,body.pair p,body.pair small{display:none}body.pair main{padding:0}body.pair section{width:310px}@media(max-width:550px){article{gap:8px}section{width:49%}main{padding:8px}p{font-size:13px}}</style>
<main><nav><button id="prev" aria-label="Назад">‹</button><select aria-label="Сценарий"></select><button id="next" aria-label="Вперёд">›</button></nav>
<article><section><strong>StoDo Simple</strong><a target="_blank"><img alt="Оригинал"></a></section><section><strong>Халк Байк</strong><a target="_blank"><img alt="Макет"></a></section></article>
<p aria-live="polite"></p><small>Снимки Android · Нажмите на экран, чтобы увеличить</small>
<footer><a href="Обучение.html">Пройти обучение</a><a href="Склад.html#role=2">Открыть склад</a></footer></main>
<script>const all=${JSON.stringify(available)}, sel=document.querySelector('select'),pics=document.querySelectorAll('img')
all.forEach((v,i)=>sel.add(new Option((i+1)+' / '+all.length+' · '+v[1],v[0])))
function show(){let i=Math.max(0,all.findIndex(v=>v[0]===location.hash.slice(1)));sel.selectedIndex=i;prev.disabled=i===0;next.disabled=i===all.length-1;document.querySelector('p').textContent=all[i][4];pics.forEach((el,k)=>el.parentNode.href=el.src='audit/learn-'+(k?'':'orig')+all[i][2+k]+'.png')}
function visit(i){if(!all[i])return;location.hash=all[i][0];show()}sel.onchange=()=>visit(sel.selectedIndex);prev.onclick=()=>visit(sel.selectedIndex-1);next.onclick=()=>visit(sel.selectedIndex+1);window.onhashchange=()=>{if(sel.value!==location.hash.slice(1))show()};window.onkeydown=e=>{if(e.target===sel)return;if(e.key==='ArrowRight')next.click();if(e.key==='ArrowLeft')prev.click()};show()</script></html>`
const f = path.join(out, 'Сопоставление.html')
fs.writeFileSync(f, html)
;(async () => {
  const b = await require('puppeteer-core').launch({ executablePath: process.env.CHROME_BIN, headless: true })
  try {
    const p = await b.newPage()
    await p.setViewport({ width: 684, height: 880 })
    await p.goto(require('node:url').pathToFileURL(f).href)
    await p.evaluate(() => document.body.classList.add('pair'))
    for (const [k] of available) {
      await p.select('select', k)
      await p.waitForFunction(
        (k) =>
          location.hash === '#' + k && Array.from(document.images).every((i) => i.naturalWidth && i.complete),
        {},
        k,
      )
      await p.evaluate(() => Promise.all(Array.from(document.images, (i) => i.decode())))
      await (await p.$('article')).screenshot({ path: path.join(out, 'audit', 'pair-' + k + '.png') })
    }
    await p.setViewport({ width: 320, height: 650 })
    await p.evaluate(() => document.body.classList.remove('pair'))
    await p.click('#prev')
    await p.keyboard.press('ArrowLeft')
    await p.waitForFunction(
      () => document.querySelector('select').selectedIndex === document.querySelector('select').length - 3,
    )
    if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth))
      throw Error('Переполнение страницы')
    console.log(available.length, 'пар снимков')
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
