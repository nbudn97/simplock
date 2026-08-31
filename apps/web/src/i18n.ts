import { useUi } from './store/uiStore';

/**
 * Интернационализация: два языка (ru/en), типизированный словарь,
 * интерполяция {name}, тосты и сообщения движка через tr().
 *
 * t(key, params) — текущий язык берётся из uiStore (можно в любом модуле).
 * useT() — хук для компонентов: подписка на смену языка, перерисовка.
 * tr(raw) — перевод готовой русской строки без параметров (ошибки движка);
 * если строки нет в словаре — возвращается как есть.
 */

export type Lang = 'ru' | 'en';

const ru = {
  // --- тулбар ---
  'toolbar.undo': 'Отменить (Ctrl+Z)',
  'toolbar.history': 'История изменений',
  'toolbar.noHistory': 'Нет действий',
  'toolbar.step': 'Шаг {n}',
  'toolbar.redo': 'Повторить (Ctrl+Shift+Z / Ctrl+Y)',
  'toolbar.dims': 'Показать/скрыть габаритные размеры (ЕСКД)',
  'toolbar.dimsBtn': 'Размеры',
  'toolbar.slots': 'Зелёные конусы — свободные пазы крепежей, тёмные — занятые',
  'toolbar.slotsBtn': 'Пазы',
  'toolbar.screenshot': 'Скриншот сцены → simplock-view.png',
  'toolbar.cutlist': 'Сгенерировать раскладку',
  'toolbar.cutlistBtn': 'Раскладка',
  'toolbar.instructions': 'Инструкция по сборке',
  'toolbar.instructionsBtn': 'Инструкция PDF',
  'toolbar.assembly': 'Пошаговая сборка: подсветка следующего узла прямо в сцене',
  'toolbar.assemblyBtn': 'Сборка',
  'toolbar.file': 'Файл',
  'toolbar.save': 'Сохранить',
  'toolbar.load': 'Загрузить…',
  'toolbar.library': 'Библиотека изделий',
  'toolbar.theme': 'Тёмная/светлая тема',
  'toolbar.shortcuts': 'Горячие клавиши (? или F1)',
  'toolbar.lang': 'Язык интерфейса',
  'toolbar.cutlistEmpty': 'Сцена пуста — добавьте панели',
  'toolbar.cutlistBackend': 'Бэкенд недоступен. Запустите FastAPI: uvicorn app.main:app (порт 8200)',
  'toolbar.noJoints': 'Нет соединений — нечего собирать',
  'toolbar.spec': 'Спецификация деталей (таблица + CSV/JSON)',
  'toolbar.specBtn': 'Спецификация',
  'toolbar.specEmpty': 'Сцена пуста — добавьте панели',
  'toolbar.pdfOk': 'PDF-инструкция сформирована',
  'toolbar.pdfFail': 'PDF недоступен (бэкенд выключен) — показаны текстовые шаги',
  'toolbar.loaded': 'Проект загружен',
  'toolbar.badFile': 'Не удалось прочитать файл',
  'brand.sub': 'конструктор модульной мебели',
  'brand.subEn': 'modular furniture constructor',

  // --- каталог ---
  'cat.title': 'Каталог',
  'cat.length': 'Длина, мм',
  'cat.width': 'Ширина, мм',
  'cat.addPanel': '+ Добавить панель (16 мм)',
  'cat.moveMode': 'Режим перемещения:',
  'cat.elements': 'Элементы',
  'cat.elementsTitle': 'Перетаскивание двигает отдельные панели и крепежи',
  'cat.product': 'Изделие',
  'cat.productTitle': 'Перетаскивание двигает всё изделие целиком',
  'cat.moveProductHint': 'Перетаскивание и поворот (R) применяются ко всему изделию.',
  'cat.moveElementHint': 'Перетаскивание двигает выбранный элемент.',
  'cat.jointsOnEdge': 'Крепежи на ребро панели:',
  'cat.jointHint': 'L/T — авто при снаппинге; X — вручную на ребро',
  'cat.demo': 'Демо: полка + стенки',
  'cat.demoTitle': 'Полка + 2 стенки на L-крепежах, сверху T-крепежи — первый шаг сборки стеллажа',
  'cat.clear': 'Очистить сцену',
  'cat.cleared': 'Сцена очищена',

  // --- инспектор ---
  'insp.title': 'Инспектор',
  'insp.hintSelect': 'Кликните по панели или крепежу в сцене, чтобы увидеть параметры.',
  'insp.hintDrag': 'Перетаскивайте панель к торцу другой панели: перпендикулярно — встанет L-крепеж, в одну линию — T-крепеж. Второй крепеж на тот же торец смещается на 25 мм (Cube Rule).',
  'insp.panel': 'Панель {id}',
  'insp.length': 'Длина (факт.), мм',
  'insp.width': 'Ширина (факт.), мм',
  'insp.visible': 'Видимая часть: {w} × {h} мм',
  'insp.hidden': 'Скрыто в пазах: {end} мм по длине, {side} мм по ширине',
  'insp.rotate': 'Поворот',
  'insp.rotateProduct': 'Поворот изделия',
  'insp.rotateHint': 'Поворот: крепежи и посаженные панели поворачиваются вместе с панелью. Посадки в крепежах других панелей освобождаются, если геометрия не совпала.',
  'insp.rotateProductHint': 'Вращается всё изделие целиком.',
  'insp.duplicate': 'Дублировать панель',
  'insp.delete': 'Удалить панель',
  'insp.deleteText': 'Удалить панель {id}? Крепежи, привязанные к ней, будут удалены. Действие можно отменить (Ctrl+Z).',
  'insp.joint': 'Крепеж {id} ({type}, {plane})',
  'insp.onEdge': 'На ребре: {edge} ({pct}%)',
  'insp.slot': 'Паз {id}',
  'insp.slotGuest': '→ {panelId} (ребро e{edge})',
  'insp.slotFree': 'свободен',
  'insp.flip': 'Развернуть крепёж (зеркально)',
  'insp.flipHint': 'Разворачивает свободные пазы в другую сторону (например, стенка встанет под полкой). Работает, пока пазы свободны — сначала отсоедините панели.',
  'insp.deleteJoint': 'Удалить крепеж',
  'insp.deleteJointText': 'Удалить крепеж {id} ({type})? Действие можно отменить (Ctrl+Z).',
  'insp.deleteTitle': 'Удаление',

  // --- модалки ---
  'modal.close': 'Закрыть',
  'modal.cancel': 'Отмена',
  'modal.delete': 'Удалить',
  'recovery.title': 'Восстановить проект?',
  'recovery.text': 'Найдена несохранённая сцена от предыдущего сеанса.',
  'recovery.savedAt': 'Сохранено: {date}',
  'recovery.restore': 'Восстановить',
  'recovery.new': 'Начать новый',
  'cutlist.title': 'Карта кроя (лист {n} {w}×{h} мм)',
  'cutlist.loading': 'Считаем раскладку…',
  'cutlist.summary': 'Листов: {sheets}, заполнение: {usage}%, отходы: {waste}%',
  'cutlist.dxf': 'DXF для ЧПУ',
  'cutlist.sheetTab': 'Лист {n}',
  'instructions.title': 'Инструкция по сборке',
  'instructions.loading': 'Формируем PDF…',
  'shortcuts.title': 'Горячие клавиши',
  'shortcuts.hint': 'Клавиши не срабатывают при вводе в полях инспектора.',

  // --- спецификация деталей ---
  'spec.title': 'Спецификация деталей',
  'spec.panel': 'Панель',
  'spec.length': 'Длина, мм',
  'spec.width': 'Ширина, мм',
  'spec.qty': 'Кол-во',
  'spec.area': 'Площадь, м²',
  'spec.cost': 'Стоимость, ₽',
  'spec.jointsL': 'Крепежи L',
  'spec.jointsT': 'Крепежи T',
  'spec.jointsX': 'Крепежи X',
  'spec.cuts': 'Резы (уникальные типоразмеры)',
  'spec.total': 'Итого',
  'spec.csv': 'Скачать CSV',
  'spec.json': 'Скачать JSON',

  // --- библиотека ---
  'lib.title': 'Библиотека изделий',
  'lib.saveCurrent': 'Сохранить текущее изделие',
  'lib.namePlaceholder': 'Название (например, Стеллаж 3×3)',
  'lib.save': 'Сохранить',
  'lib.loading': 'Загрузка…',
  'lib.savedItems': 'Сохранённые изделия',
  'lib.export': 'Экспорт в файл',
  'lib.exportTitle': 'Скачать всю библиотеку JSON-файлом',
  'lib.import': 'Импорт из файла',
  'lib.importTitle': 'Добавить изделия из файла (каждому — новый id)',
  'lib.empty': 'Пока пусто. Создайте изделие и сохраните его в библиотеку.',
  'lib.panels': 'панелей: {n}',
  'lib.joints': 'крепежей: {n}',
  'lib.load': 'Загрузить',
  'lib.delete': 'Удалить',
  'lib.backendDown': 'Бэкенд недоступен. Запустите FastAPI на порту 8200 — библиотека хранится на сервере.',
  'lib.enterName': 'Введите название изделия',
  'lib.sceneEmpty': 'Сцена пуста — нечего сохранять',
  'lib.saveFail': 'Не удалось сохранить: бэкенд недоступен',
  'lib.exportFail': 'Экспорт недоступен: бэкенд не отвечает',
  'lib.importFail': 'Импорт недоступен: бэкенд не отвечает (порт 8200)',
  'lib.notJson': 'Файл не читается как JSON',
  'lib.expectArray': 'Ожидается массив изделий (файл экспорта библиотеки)',
  'lib.imported': 'Импортировано изделий: {n}',
  'lib.noItems': 'В файле нет изделий',
  'lib.loaded': 'Изделие «{name}» загружено из библиотеки',
  'lib.loadTitle': 'Загрузка из библиотеки',
  'lib.loadText': 'Загрузить «{name}»? Текущая сцена будет заменена (можно отменить через Ctrl+Z).',
  'lib.loadLabel': 'Загрузить',
  'lib.deleteTitle': 'Удаление из библиотеки',
  'lib.deleteText': 'Удалить «{name}» из библиотеки? Это действие необратимо.',
  'lib.deleteFail': 'Не удалось удалить: бэкенд недоступен',

  // --- панель сборки ---
  'asm.title': 'Сборка по шагам',
  'asm.prev': 'Предыдущий шаг',
  'asm.next': 'Следующий шаг',
  'asm.exit': 'Выйти из режима сборки',
  'asm.noJoints': 'В сцене нет соединений — поставьте крепежи, чтобы построить порядок сборки.',

  // --- смета ---
  'cost.title': 'Стоимость',
  'cost.panels': 'Панели (площадь)',
  'cost.jointsL': 'Крепежи L × {n}',
  'cost.jointsT': 'Крепежи T × {n}',
  'cost.jointsX': 'Крепежи X × {n}',
  'cost.cuts': 'Резы',
  'cost.total': 'Итого',
  'cost.hint': 'Панелей: {panels}, крепежей: {joints}',

  // --- проверки ---
  'warn.title': 'Проверки',
  'warn.none': 'Проблем не найдено.',
  'warn.select': 'Выделить объект в сцене',

  // --- дерево сцены ---
  'tree.panels': 'Панели',
  'tree.joints': 'Крепежи',
  'tree.slots': '{n}/{m} пазов',

  // --- правая колонка ---
  'tabs.object': 'Объект',
  'tabs.scene': 'Сцена',
  'tabs.cost': 'Смета',

  // --- настройка крепежей ---
  'tweak.open': 'Настройка крепежей',
  'tweak.joint': '{type}-крепеж',
  'tweak.hide': 'Скрыть',
  'tweak.hint': 'Крутите крепеж кнопками ±90°, двигайте смещение, пока панель не войдёт в паз. Результат сохраняется в браузере.',
  'tweak.reset': 'Сброс',
  'tweak.mm': '{v} мм',

  // --- вьюпорт ---
  'vp.empty': 'Сцена пуста',
  'vp.emptyHint': 'Начните с готового примера, добавьте первую панель, откройте библиотеку изделий или пройдите обучение.',
  'vp.demoBtn': 'Демо: полка + стенки (сборка стеллажа)',
  'vp.tourBtn': 'Пройти обучение',
  'vp.iso': 'Изометрия',
  'vp.isoBtn': 'Изо',
  'vp.top': 'Вид сверху',
  'vp.topBtn': 'Сверху',
  'vp.front': 'Вид спереди',
  'vp.frontBtn': 'Спереди',
  'vp.side': 'Вид сбоку (справа)',
  'vp.sideBtn': 'Сбоку',
  'vp.explode': 'Взрыв:',
  'vp.explodeReset': 'Сбросить взрыв',
  'vp.bannerPlace': 'Кликните по ребру панели, чтобы поставить {type}-крепеж (Esc — отмена)',
  'vp.bannerProduct': 'Режим изделия: перетаскивание двигает всё изделие целиком, R — повернуть на 90°. ',
  'vp.bannerDefault': 'Перетаскивайте панель к торцу другой панели — крепеж поставится автоматически. ',
  'vp.bannerSelected': 'Выбран объект: Del — удалить, R — повернуть.',
  'vp.bannerNoSelection': 'Клик по панели — выбрать.',
  'vp.jointFree': 'свободен',
  'vp.loading': 'Загрузка 3D-сцены…',

  // --- сообщения стора ---
  'msg.undone': 'Отменено',
  'msg.redone': 'Повторено',
  'msg.flipOccupied': 'Сначала отсоедините панели из пазов — крепеж разворачивается только пустым',
  'msg.flipDone': 'Крепеж развернут зеркально',
  'msg.panelCapAdd': 'Лимит панелей ({n}) достигнут — панель не добавлена',
  'msg.panelCapDup': 'Лимит панелей ({n}) — копия не создана',
  'msg.insertedSlot': 'Новая панель вставлена в свободный паз {slot} крепежа {joint}',
  'msg.placedNear': 'Новых панелей нет — панель размещена рядом с предыдущими',
  'msg.copyNear': 'Создана копия {id} — панель размещена рядом',
  'msg.copyDone': 'Создана копия {id}',
  'msg.panelRotated': 'Панель повернута.',
  'msg.panelRotatedFreed': 'Панель повернута. Посадки в чужих крепежах освобождены: {n}',
  'msg.panelResized': 'Панель изменена',
  'msg.panelsResized': 'Изменены размеры {n} панелей (ориентация + соединения), крепежи и панели пересчитаны',
  'msg.productRotated': 'Изделие повернуто на 90° вокруг {axis}',
  'msg.jointCap': 'Лимит крепежей ({n}) — больше не отрисовываются в сцене',
  'msg.flipBlocked': 'Крепеж развернут зеркально — с обычной стороны мешают существующие панели (F — развернуть обратно)',
  'msg.demo': 'Демо: полка + 2 стенки на L-крепежах, сверху T-крепежи центральным пазом внутрь — жмите «+ Добавить панель».',
  'msg.savedFile': 'Проект сохранён в файл',
  'msg.dragCancelled': 'Перетаскивание отменено',
  'msg.dimsChanged': 'Габарит {axis} изделия изменён: {value} мм',
  'msg.dimsMin': 'Слишком малый габарит {axis}: минимум {min} мм (панели не могут быть меньше 80 мм)',

  // --- ошибки движка ---
  'snap.noRoom': 'Нет места на ребре',
  'snap.noRoomMore': 'Нет места на ребре для ещё одного крепежа',
  'frame.geoMissing': 'Модель крепежа {type} не загрузилась',

  // --- валидация (WarningsPanel) ---
  'val.danglingJoint': 'Крепеж {id} висит на несуществующей панели {host}',
  'val.danglingSlot': 'Паз {slot} крепежа {id} держит несуществующую панель {panel}',
  'val.floating': 'Панель {id} не соединена крепежами ни с одной панелью',
  'val.singleJoint': 'Панель {panel} держится на одном крепеже — добавьте второй',
  'val.seatConflict': 'Конфликтная посадка панели {panel}: она не может сидеть на упорах крепежей {joints}',

  // --- шаги сборки ---
  'asmStep.install': 'Установите панель {id} ({size}).',
  'asmStep.installJoints': 'Установите панель {id} ({size}). Крепежи шага: {joints} (оранжевые).',
  'asmStep.insertGroup': 'Вставьте вертикальные панели {ids} в свободные пазы крепежей — зелёные маркеры.',

  // --- онбординг (тур по конструктору) ---
  'tour.controls.next': 'Далее',
  'tour.controls.back': 'Назад',
  'tour.controls.skip': 'Пропустить тур',
  'tour.controls.finish': 'Завершить',
  'tour.progress': 'Шаг {n} из {m}',
  'tour.restart': 'Пройти обучение',
  'tour.step1.title': 'Добро пожаловать в SIMPLOCK!',
  'tour.step1.desc': 'Создавайте модульную мебель за минуты. Давайте покажем основные возможности.',
  'tour.step2.title': 'Начните с готового примера',
  'tour.step2.desc': 'Выберите один из демо-проектов, чтобы увидеть возможности конструктора — полка и две стенки соберутся сами.',
  'tour.step3.title': 'Или создайте свою панель',
  'tour.step3.desc': 'Задайте длину и ширину, затем нажмите «+ Добавить панель» для создания первой детали.',
  'tour.step4.title': 'Настройте размеры',
  'tour.step4.desc': 'В панели свойств справа можно менять длину и ширину панели — введите новое значение и нажмите Enter.',
  'tour.step5.title': 'Соедините панели',
  'tour.step5.desc': 'Перетащите панель к торцу другой — крепёж установится автоматически! Перпендикулярно — L, в одну линию — T.',
  'tour.step6.title': 'Переключайте виды',
  'tour.step6.desc': 'Используйте виды «Изо», «Сверху», «Спереди», «Сбоку» для удобной работы.',
  'tour.step7.title': 'Библиотека изделий',
  'tour.step7.desc': 'В меню «Файл → Библиотека изделий» — готовые шаблоны: шкафы, столы, полки и другие изделия.',
  'tour.step8.title': 'Экспорт документации',
  'tour.step8.desc': '«Раскладка», «Инструкция PDF» и «Спецификация» — карта кроя, инструкция по сборке и список материалов.',
  'tour.step9.title': 'Калькуляция стоимости',
  'tour.step9.desc': 'Вкладка «Смета» автоматически считает стоимость материалов и крепежей в реальном времени.',
  'tour.step10.title': 'Готовы творить! 🚀',
  'tour.step10.desc': 'Теперь вы знаете основы. Создайте свой первый проект!',

  // --- прочее ---
  'app.esc': 'отмена',
  'app.cutlistError': 'Бэкенд недоступен. Запустите FastAPI: uvicorn app.main:app (порт 8200)',
  'app.crashTitle': 'Ошибка интерфейса',
  'app.crashReload': 'Перезагрузить',
} as const;

export type I18nKey = keyof typeof ru;

type Dict = Record<I18nKey, string>;

const en: Dict = {
  'toolbar.undo': 'Undo (Ctrl+Z)',
  'toolbar.history': 'History',
  'toolbar.noHistory': 'No actions',
  'toolbar.step': 'Step {n}',
  'toolbar.redo': 'Redo (Ctrl+Shift+Z / Ctrl+Y)',
  'toolbar.dims': 'Show/hide overall dimensions (GOST 2.307)',
  'toolbar.dimsBtn': 'Dimensions',
  'toolbar.slots': 'Green cones — free fastener slots, dark — occupied',
  'toolbar.slotsBtn': 'Slots',
  'toolbar.screenshot': 'Scene screenshot → simplock-view.png',
  'toolbar.cutlist': 'Generate cut list',
  'toolbar.cutlistBtn': 'Cut list',
  'toolbar.instructions': 'Assembly instructions',
  'toolbar.instructionsBtn': 'PDF guide',
  'toolbar.assembly': 'Step-by-step assembly: highlight the next joint right in the scene',
  'toolbar.assemblyBtn': 'Assembly',
  'toolbar.file': 'File',
  'toolbar.save': 'Save',
  'toolbar.load': 'Load…',
  'toolbar.library': 'Product library',
  'toolbar.theme': 'Dark/light theme',
  'toolbar.shortcuts': 'Keyboard shortcuts (? or F1)',
  'toolbar.lang': 'Interface language',
  'toolbar.cutlistEmpty': 'Scene is empty — add panels',
  'toolbar.cutlistBackend': 'Backend unavailable. Start FastAPI: uvicorn app.main:app (port 8200)',
  'toolbar.noJoints': 'No connections — nothing to assemble',
  'toolbar.spec': 'Parts specification (table + CSV/JSON)',
  'toolbar.specBtn': 'Specification',
  'toolbar.specEmpty': 'Scene is empty — add panels',
  'toolbar.pdfOk': 'PDF instructions generated',
  'toolbar.pdfFail': 'PDF unavailable (backend off) — text steps shown',
  'toolbar.loaded': 'Project loaded',
  'toolbar.badFile': 'Failed to read the file',
  'brand.sub': 'modular furniture constructor',
  'brand.subEn': 'modular furniture constructor',

  'cat.title': 'Catalog',
  'cat.length': 'Length, mm',
  'cat.width': 'Width, mm',
  'cat.addPanel': '+ Add panel (16 mm)',
  'cat.moveMode': 'Move mode:',
  'cat.elements': 'Elements',
  'cat.elementsTitle': 'Dragging moves individual panels and fasteners',
  'cat.product': 'Product',
  'cat.productTitle': 'Dragging moves the whole product',
  'cat.moveProductHint': 'Dragging and rotation (R) apply to the whole product.',
  'cat.moveElementHint': 'Dragging moves the selected element.',
  'cat.jointsOnEdge': 'Fasteners on a panel edge:',
  'cat.jointHint': 'L/T — automatic on snapping; X — manual on an edge',
  'cat.demo': 'Demo: shelf + walls',
  'cat.demoTitle': 'Shelf + 2 walls on L-fasteners, T-fasteners on top — the first step of rack assembly',
  'cat.clear': 'Clear scene',
  'cat.cleared': 'Scene cleared',

  'insp.title': 'Inspector',
  'insp.hintSelect': 'Click a panel or fastener in the scene to see its parameters.',
  'insp.hintDrag': 'Drag a panel to the end of another panel: perpendicular — an L-fastener, in line — a T-fastener. A second fastener on the same end shifts 25 mm (Cube Rule).',
  'insp.panel': 'Panel {id}',
  'insp.length': 'Length (actual), mm',
  'insp.width': 'Width (actual), mm',
  'insp.visible': 'Visible part: {w} × {h} mm',
  'insp.hidden': 'Hidden in slots: {end} mm along length, {side} mm along width',
  'insp.rotate': 'Rotate',
  'insp.rotateProduct': 'Rotate product',
  'insp.rotateHint': 'Rotation: the panel\'s fasteners and seated panels rotate together with it. Seats in other panels\' fasteners are freed if the geometry no longer matches.',
  'insp.rotateProductHint': 'The whole product rotates.',
  'insp.duplicate': 'Duplicate panel',
  'insp.delete': 'Delete panel',
  'insp.deleteText': 'Delete panel {id}? Fasteners attached to it will be removed. This action can be undone (Ctrl+Z).',
  'insp.joint': 'Fastener {id} ({type}, {plane})',
  'insp.onEdge': 'On edge: {edge} ({pct}%)',
  'insp.slot': 'Slot {id}',
  'insp.slotGuest': '→ {panelId} (edge e{edge})',
  'insp.slotFree': 'free',
  'insp.flip': 'Flip fastener (mirror)',
  'insp.flipHint': 'Flips free slots the other way (e.g. the wall will go under the shelf). Works while the slots are free — detach the panels first.',
  'insp.deleteJoint': 'Delete fastener',
  'insp.deleteJointText': 'Delete fastener {id} ({type})? This action can be undone (Ctrl+Z).',
  'insp.deleteTitle': 'Delete',

  'modal.close': 'Close',
  'modal.cancel': 'Cancel',
  'modal.delete': 'Delete',
  'recovery.title': 'Restore the project?',
  'recovery.text': 'An unsaved scene from the previous session was found.',
  'recovery.savedAt': 'Saved: {date}',
  'recovery.restore': 'Restore',
  'recovery.new': 'Start new',
  'cutlist.title': 'Cut list (sheet {n} {w}×{h} mm)',
  'cutlist.loading': 'Computing the layout…',
  'cutlist.summary': 'Sheets: {sheets}, usage: {usage}%, waste: {waste}%',
  'cutlist.dxf': 'DXF for CNC',
  'cutlist.sheetTab': 'Sheet {n}',
  'instructions.title': 'Assembly instructions',
  'instructions.loading': 'Building the PDF…',
  'shortcuts.title': 'Keyboard shortcuts',
  'shortcuts.hint': 'Keys do not work while typing in inspector fields.',

  'spec.title': 'Parts specification',
  'spec.panel': 'Part',
  'spec.length': 'Length, mm',
  'spec.width': 'Width, mm',
  'spec.qty': 'Qty',
  'spec.area': 'Area, m²',
  'spec.cost': 'Cost, ₽',
  'spec.jointsL': 'Fasteners L',
  'spec.jointsT': 'Fasteners T',
  'spec.jointsX': 'Fasteners X',
  'spec.cuts': 'Cuts (unique sizes)',
  'spec.total': 'Total',
  'spec.csv': 'Download CSV',
  'spec.json': 'Download JSON',

  'lib.title': 'Product library',
  'lib.saveCurrent': 'Save the current product',
  'lib.namePlaceholder': 'Name (e.g. Rack 3×3)',
  'lib.save': 'Save',
  'lib.loading': 'Loading…',
  'lib.savedItems': 'Saved products',
  'lib.export': 'Export to file',
  'lib.exportTitle': 'Download the whole library as a JSON file',
  'lib.import': 'Import from file',
  'lib.importTitle': 'Add products from a file (each gets a new id)',
  'lib.empty': 'Empty yet. Create a product and save it to the library.',
  'lib.panels': 'panels: {n}',
  'lib.joints': 'fasteners: {n}',
  'lib.load': 'Load',
  'lib.delete': 'Delete',
  'lib.backendDown': 'Backend unavailable. Start FastAPI on port 8200 — the library is stored on the server.',
  'lib.enterName': 'Enter the product name',
  'lib.sceneEmpty': 'Scene is empty — nothing to save',
  'lib.saveFail': 'Could not save: backend unavailable',
  'lib.exportFail': 'Export unavailable: backend is not responding',
  'lib.importFail': 'Import unavailable: backend is not responding (port 8200)',
  'lib.notJson': 'The file does not read as JSON',
  'lib.expectArray': 'Expected an array of products (library export file)',
  'lib.imported': 'Imported products: {n}',
  'lib.noItems': 'No products in the file',
  'lib.loaded': 'Product «{name}» loaded from the library',
  'lib.loadTitle': 'Load from library',
  'lib.loadText': 'Load «{name}»? The current scene will be replaced (can be undone with Ctrl+Z).',
  'lib.loadLabel': 'Load',
  'lib.deleteTitle': 'Delete from library',
  'lib.deleteText': 'Delete «{name}» from the library? This action is irreversible.',
  'lib.deleteFail': 'Could not delete: backend unavailable',

  'asm.title': 'Step-by-step assembly',
  'asm.prev': 'Previous step',
  'asm.next': 'Next step',
  'asm.exit': 'Exit assembly mode',
  'asm.noJoints': 'No connections in the scene — add fasteners to build the assembly order.',

  'cost.title': 'Cost',
  'cost.panels': 'Panels (area)',
  'cost.jointsL': 'Fasteners L × {n}',
  'cost.jointsT': 'Fasteners T × {n}',
  'cost.jointsX': 'Fasteners X × {n}',
  'cost.cuts': 'Cuts',
  'cost.total': 'Total',
  'cost.hint': 'Panels: {panels}, fasteners: {joints}',

  'warn.title': 'Checks',
  'warn.none': 'No issues found.',
  'warn.select': 'Select the object in the scene',

  'tree.panels': 'Panels',
  'tree.joints': 'Fasteners',
  'tree.slots': '{n}/{m} slots',

  'tabs.object': 'Object',
  'tabs.scene': 'Scene',
  'tabs.cost': 'Estimate',

  'tweak.open': 'Fastener setup',
  'tweak.joint': '{type} fastener',
  'tweak.hide': 'Hide',
  'tweak.hint': 'Rotate the fastener with ±90° buttons, move the offset until the panel fits the slot. The result is saved in the browser.',
  'tweak.reset': 'Reset',
  'tweak.mm': '{v} mm',

  'vp.empty': 'Scene is empty',
  'vp.emptyHint': 'Start with the ready demo, add your first panel, open the product library, or take the tour.',
  'vp.demoBtn': 'Demo: shelf + walls (rack assembly)',
  'vp.tourBtn': 'Start the tour',
  'vp.iso': 'Isometric',
  'vp.isoBtn': 'Iso',
  'vp.top': 'Top view',
  'vp.topBtn': 'Top',
  'vp.front': 'Front view',
  'vp.frontBtn': 'Front',
  'vp.side': 'Side view (right)',
  'vp.sideBtn': 'Side',
  'vp.explode': 'Explode:',
  'vp.explodeReset': 'Reset explode',
  'vp.bannerPlace': 'Click an edge of the panel to place a {type}-fastener (Esc — cancel)',
  'vp.bannerProduct': 'Product mode: dragging moves the whole product, R — rotate 90°. ',
  'vp.bannerDefault': 'Drag a panel to the end of another panel — the fastener will be placed automatically. ',
  'vp.bannerSelected': 'Object selected: Del — delete, R — rotate.',
  'vp.bannerNoSelection': 'Click a panel to select.',
  'vp.jointFree': 'free',
  'vp.loading': 'Loading 3D scene…',

  'msg.undone': 'Undone',
  'msg.redone': 'Redone',
  'msg.flipOccupied': 'First detach the panels from the slots — the fastener flips only when empty',
  'msg.flipDone': 'Fastener flipped',
  'msg.panelCapAdd': 'Panel limit ({n}) reached — the panel was not added',
  'msg.panelCapDup': 'Panel limit ({n}) — copy not created',
  'msg.insertedSlot': 'A new panel was inserted into the free slot {slot} of fastener {joint}',
  'msg.placedNear': 'No free slots — the panel was placed next to the previous ones',
  'msg.copyNear': 'Copy of {id} created — the panel was placed nearby',
  'msg.copyDone': 'Copy of {id} created',
  'msg.panelRotated': 'Panel rotated.',
  'msg.panelRotatedFreed': 'Panel rotated. Seats in other panels\' fasteners freed: {n}',
  'msg.panelResized': 'Panel changed',
  'msg.panelsResized': 'Resized {n} panels (orientation + connections), fasteners and panels recalculated',
  'msg.productRotated': 'Product rotated 90° around {axis}',
  'msg.jointCap': 'Fastener limit ({n}) — more are not rendered in the scene',
  'msg.flipBlocked': 'Fastener flipped — existing panels block the usual side (F — flip back)',
  'msg.demo': 'Demo: shelf + 2 walls on L-fasteners, T-fasteners on top with the center slot inward — press «+ Add panel».',
  'msg.savedFile': 'Project saved to file',
  'msg.dragCancelled': 'Drag cancelled',
  'msg.dimsChanged': 'Product dimension {axis} changed: {value} mm',
  'msg.dimsMin': '{axis} dimension too small: minimum {min} mm (panels cannot be under 80 mm)',

  'snap.noRoom': 'No room on the edge',
  'snap.noRoomMore': 'No room on the edge for one more fastener',
  'frame.geoMissing': 'Fastener model {type} did not load',

  'val.danglingJoint': 'Fastener {id} hangs on a missing panel {host}',
  'val.danglingSlot': 'Slot {slot} of fastener {id} holds a missing panel {panel}',
  'val.floating': 'Panel {id} is not connected to any panel with fasteners',
  'val.singleJoint': 'Panel {panel} is held by a single fastener — add a second one',
  'val.seatConflict': 'Seat conflict of panel {panel}: it cannot sit on the stops of fasteners {joints}',

  'asmStep.install': 'Install panel {id} ({size}).',
  'asmStep.installJoints': 'Install panel {id} ({size}). Step fasteners: {joints} (orange).',
  'asmStep.insertGroup': 'Insert the vertical panels {ids} into the free slots of the fasteners — green markers.',

  // --- онбординг (тур по конструктору) ---
  'tour.controls.next': 'Next',
  'tour.controls.back': 'Back',
  'tour.controls.skip': 'Skip the tour',
  'tour.controls.finish': 'Finish',
  'tour.progress': 'Step {n} of {m}',
  'tour.restart': 'Start the tour',
  'tour.step1.title': 'Welcome to SIMPLOCK!',
  'tour.step1.desc': 'Create modular furniture in minutes. Let us show you the key features.',
  'tour.step2.title': 'Start with a ready-made demo',
  'tour.step2.desc': 'Pick one of the demo projects to see what the constructor can do — a shelf and two walls will assemble themselves.',
  'tour.step3.title': 'Or create your own panel',
  'tour.step3.desc': 'Set the length and width, then press «+ Add panel» to create your first part.',
  'tour.step4.title': 'Set the dimensions',
  'tour.step4.desc': 'In the properties panel on the right you can change the length and width of the panel — type a new value and press Enter.',
  'tour.step5.title': 'Connect the panels',
  'tour.step5.desc': 'Drag a panel to the end of another — the fastener is placed automatically! Perpendicular — L, in line — T.',
  'tour.step6.title': 'Switch the views',
  'tour.step6.desc': 'Use the Iso, Top, Front, Side views for convenient work.',
  'tour.step7.title': 'Product library',
  'tour.step7.desc': 'In the File → Product library menu there are ready templates: cabinets, tables, shelves and other products.',
  'tour.step8.title': 'Export the documentation',
  'tour.step8.desc': 'Cut list, PDF guide and Specification — cutting layout, assembly instructions and the material list.',
  'tour.step9.title': 'Cost calculation',
  'tour.step9.desc': 'The Estimate tab automatically calculates the material and fastener cost in real time.',
  'tour.step10.title': 'Ready to create! 🚀',
  'tour.step10.desc': 'Now you know the basics. Create your first project!',

  'app.esc': 'cancel',
  'app.cutlistError': 'Backend unavailable. Start FastAPI: uvicorn app.main:app (port 8200)',
  'app.crashTitle': 'UI error',
  'app.crashReload': 'Reload',
};

const dicts: Record<Lang, Dict> = { ru: ru as Dict, en };

function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (m, name) =>
    name in params ? String(params[name]) : m,
  );
}

/** Перевод по ключу; язык — из uiStore (можно вызывать вне компонентов). */
export function t(key: I18nKey, params?: Record<string, string | number>): string {
  const lang = useUi.getState().lang;
  return interpolate(dicts[lang][key], params);
}

/** Текущий язык. */
export function getLang(): Lang {
  return useUi.getState().lang;
}

/** Обратный словарь ru-текст → ключ (для tr() — без параметров). */
const reverseRu = new Map<string, I18nKey>();
for (const [k, v] of Object.entries(ru)) {
  if (!/\{/.test(v)) reverseRu.set(v, k as I18nKey);
}

/** Перевод готовой русской строки (тосты, ошибки движка); незнакомое — как есть. */
export function tr(raw: string): string {
  if (useUi.getState().lang === 'ru') return raw;
  const key = reverseRu.get(raw);
  return key ? dicts.en[key] : raw;
}

/** Хук для компонентов: подписка на язык, t с актуальным словарём. */
export function useT() {
  const lang = useUi((s) => s.lang);
  return (key: I18nKey, params?: Record<string, string | number>) =>
    interpolate(dicts[lang][key], params);
}

/** Перевод сообщения валидации: RU-текст или ключ+параметры. */
export function issueText(
  message: string,
  key: I18nKey | null,
  params?: Record<string, string | number>,
): string {
  const lang = useUi.getState().lang;
  if (lang === 'ru' || !key) return message;
  return interpolate(dicts.en[key], params);
}

/** Перевод текста шага сборки: RU-текст или ключ+параметры. */
export function stepText(
  text: string,
  key: I18nKey | null,
  params?: Record<string, string | number>,
): string {
  const lang = useUi.getState().lang;
  if (lang === 'ru' || !key) return text;
  return interpolate(dicts.en[key], params);
}