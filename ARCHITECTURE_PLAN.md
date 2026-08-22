# Архитектурный план — «Интерактивный 3D-конструктор модульной мебели»

> Principal 3D Web Engineer. Ответ на раздел 9 ТЗ (`Promt.txt`).

## 0. Общий обзор

### 0.1 Структура репозитория (monorepo)

```
Simple_v2/
  apps/
    web/                      # React + TS + Zustand + React Three Fiber
      src/
        engine/               # ЧИСТАЯ геометрия, без Three.js (тестируется в vitest)
          constants.ts        # параметры крепежей из чертежей
          joints.ts           # фабрики крепежей L/T/X
          snapping.ts         # снаппинг + авто-поворот (Блок 1)
          cubeRule.ts         # авто-дублирование (Блок 2)
          dimensions.ts       # габариты (Блок 3)
          cost.ts             # смета
          assemblyGraph.ts    # граф сборки для инструкции
        store/                # zustand
          sceneStore.ts       # panels, joints, edgeRegistry, actions
          catalogStore.ts     # цены, размеры
          selectionStore.ts   # выбранный элемент, hover
          historyStore.ts     # undo/redo (immer patches)
        three/
          PanelInstances.ts   # InstancedMesh панелей + кромок
          JointInstances.ts   # 3 InstancedMesh (L/T/X)
          SnapPreview.ts      # призраки снапа
          Viewport.tsx        # сцена, OrbitControls, сетка
        ui/                   # Catalog, Inspector, Tree, CostPanel, Toolbar
    backend/                  # Python FastAPI
      app/
        main.py
        api/quote.py
        api/cutlist.py        # Блок 4
        api/instructions.py
        services/packing.py   # rectpack
        services/svg_out.py   # генерация SVG раскладки
        services/pdf_out.py   # reportlab
  shared/
    contracts.ts              # типы Panel/Joint/Slot/CutList (единый контракт)
```

Ключевой принцип: **весь геометрический движок — чистые функции над данными**, Three.js используется только для отрисовки. Это делает снаппинг/куб-рул/габариты unit-тестируемыми и переиспользуемыми на бэкенде (тот же алгоритм в Python для инструкции).

### 0.2 Модель соединения (важно для всех блоков)

Крепеж — плоское тело, лежащее в одной из координатных плоскостей. Пазы — канавки шириной 16 мм (толщина панели), глубиной 35/33 мм, вырезанные в плоскости тела. Направление паза = **ось торцевого ребра** вставляемой панели (панель входит своим торцом вдоль оси длины).

| Параметр | L | T | X |
|---|---|---|---|
| Габарит, мм | 66 × 66 | 100 × 64 | 96 × 96 |
| Пазы | 2, взаимно ⊥ | 3: Left, Right, Ножка | 4, крест-накрест |
| Ширина паза, мм | 16 | 16 | 16 |
| Глубина паза, мм | 35 | Left/Right 35, Ножка 33 | 33 |
| Offset от внешней грани, мм | 8 | Left/Right 8; Ножка: 42 до центра паза от верха | 40 |

Инвариант (валидация): **ни один паз не проходит насквозь** тела крепежа — проверяется на этапе фабрики (depth ≤ габарит − 2×offset с допуском на стенку).

### 0.3 Расширенные структуры данных

```ts
type Axis  = 'X' | 'Y' | 'Z';
type Plane = 'XY' | 'XZ' | 'YZ';

interface Slot {
  id: string;
  direction: Vector3;        // ось ребра вставляемой панели (квантованная)
  width: number;             // 16
  depth: number;             // 35 | 33
  offsetFromEdge: number;    // 8 | 40 | 42
  snapPoint: Vector3;        // точка входа паза, локальные координаты крепежа
  occupiedBy: string | null; // panelId
  edgeT: number;             // положение паза вдоль ребра-хозяина [0..1]
}

interface Joint {
  id: string;
  type: 'L' | 'T' | 'X';
  position: Vector3;
  rotation: Quaternion;      // авто-поворот (вычисляется при снаппинге)
  plane: Plane;
  hostEdge: EdgeKey;         // ребро-хозяин, на котором висит крепеж
  slots: Slot[];
}

interface Panel {
  id: string;
  actual: { length: number; width: number };   // фактические размеры для ЧПУ
  thickness: 16;
  position: Vector3;
  rotation: Quaternion;
  edgeBanding: [boolean, boolean, boolean, boolean];
  connectedSlots: string[];
}

// Реестр ребер — ядро Cube Rule
type EdgeKey = `${string}:e${0|1|2|3}`;
type EdgeRegistry = Map<EdgeKey, string[]>;   // edge -> jointIds (по порядку вдоль ребра)
```

Ребра панели (локальные): `e0`, `e2` — длинные (вдоль length), `e1`, `e3` — торцевые (вдоль width).

---

## Блок 1. Алгоритм 3D-снаппинга и авто-поворота

### 1.1 Мировые ребра панели

Все повороты панелей кратны 90° вокруг осей (панель = AABB). Каждый кадр перетаскивания для панели P и всех Q сцены вычисляем сегменты ребер:

```ts
function panelEdges(p: Panel): Edge[] {
  // c = p.position, halfL = actual.length/2, halfW = actual.width/2
  // u = R * (1,0,0) — ось длины; v = R * (0,1,0) — ось ширины
  // e0: [c - u*halfL - v*halfW,  c + u*halfL - v*halfW]   (длинное, вдоль u)
  // e1: [c + u*halfL - v*halfW,  c + u*halfL + v*halfW]   (торцевое, вдоль v)
  // e2: [c + u*halfL + v*halfW,  c - u*halfL + v*halfW]
  // e3: [c - u*halfL + v*halfW,  c - u*halfL - v*halfW]
}
```

Квантование направлений к кардинальным осям (так углы становятся 0°/90°/180°/270° автоматически):

```ts
const CARDINALS = [[1,0,0],[0,1,0],[0,0,1]];
function quantize(d: Vector3): Vector3 {
  let best = CARDINALS[0], m = -Infinity;
  for (const c of CARDINALS) {
    const dot = Math.abs(d.x*c[0] + d.y*c[1] + d.z*c[2]);
    if (dot > m) { m = dot; best = c; }
  }
  const sign = (d.x*best[0] + d.y*best[1] + d.z*best[2]) >= 0 ? 1 : -1;
  return { x: best[0]*sign, y: best[1]*sign, z: best[2]*sign };
}
```

### 1.2 Поиск кандидатов

Берем **торцевые ребра** перетаскиваемой панели P (`e1`, `e3`) и **все 4 ребра** каждой панели Q сцены. Пара `(eP, eQ)` — кандидат, если:

1. **min-расстояние между отрезками < 12 мм** (порог снапа; расстояние отрезок–отрезок через проекции, т.к. все оси ортогональны — сводится к 1D-интервалам по каждой оси);
2. направления `eP` и `eQ` после квантования либо перпендикулярны (случай угла, L/X), либо параллельны (случай стыка в линию, T).

Выбор лучшей пары: минимальное расстояние; тай-брейк — близость середин ребер.

### 1.3 Определение плоскости соединения

```
u = quantize(eQ.dir)     // ось ребра-хозяина
v = quantize(eP.dir)     // ось торцевого ребра гостя
n = u × v                // нормаль плоскости крепежа
```

- **u ⊥ v** → тип **L** (по умолчанию) или **X** (если на ребре уже есть крепеж с 4 пазами); `plane = span(u, v)`.
- **u ∥ v** → тип **T** (пазы Left/Right вдоль u, ножка перпендикулярна): `plane = span(u, n_Q)`, где `n_Q` — квантованная нормаль грани панели-хозяина Q.
- Имя плоскости: `n ∥ Z → 'XY'`, `n ∥ X → 'YZ'`, `n ∥ Y → 'XZ'`.

Точка контакта `c` = ближайшая точка ребра `eQ` к середине `eP`; параметр `t = (c − start_eQ)·u / |eQ|` ∈ [0..1] — позиция вдоль ребра-хозяина.

### 1.4 Матрица вращения крепежа (авто-поворот)

Все крепежи авторятся в канонической плоскости **XY**:

- **L**: slot1 = +X (паз хозяина), slot2 = +Y (паз гостя), нормаль +Z;
- **T**: Left = −X, Right = +X (коллинеарные панели), Leg = −Y (ножка), нормаль +Z;
- **X**: слоты +X, −X, +Y, −Y, нормаль +Z.

В рантайме строим ортонормированный базис из мировых осей соединения и получаем кватернион:

```ts
function jointRotation(u: Vector3, v: Vector3): Quaternion {
  const n = cross(u, v);                      // нормаль плоскости крепежа
  if (len(n) < 0.5) {                         // параллельный случай (T)
    n = quantize(hostFaceNormal(hostPanel));  // нормаль грани хозяина
  }
  const sx = u;                               // ось паза хозяина -> local +X
  let   sy = cross(n, sx);                    // ортогональ в плоскости
  if (dot(sy, v) < 0) sy = neg(sy);           // знак паза гостя -> local +Y
  const m = new Matrix4().makeBasis(sx, sy, n); // столбцы = новые оси
  return new Quaternion().setFromRotationMatrix(m);
}
```

Так как оси квантованы, результат всегда один из 24 ориентаций куба — это и есть «нужный угол 0°/90°/180°/270°». Примеры из ТЗ:

- Стойка (ребро X) + стенка (ребро Y) → базис (X, Y, Z) → плоскость XY, угол 0°.
- Стойка (ребро X) + полка (ребро Z) → базис (X, Z, −Y) → плоскость XZ — **поворот на 90° вокруг X автоматически**.

### 1.5 Позиция крепежа

Крепеж «надевается» пазом хозяина на ребро-хозяина:

```ts
joint.position = contactPoint − R * slotHost.snapPoint;
```

`snapPoint` паза хозяина — локальная точка входа паза (вычислена из чертежа: offset 8/40/42 + полуширина паза). После этого панель-гость ставится на дно паза:

```ts
P.position = joint.position
           + R * (slotGuest.snapPoint + slotGuest.direction * slotGuest.depth)
           + R * dirLength * (visibleLength(P) / 2);
```

Валидация: длина ребра гостя должна перекрывать ширину паза (16 мм), иначе — сообщение об ошибке снапа.

---

## Блок 2. Cube Rule — авто-дублирование крепежей на торце

### 2.1 Реестр ребер

Каждый крепеж при создании регистрируется на ребре-хозяине: `EdgeRegistry: Map<EdgeKey, jointId[]>` (список упорядочен вдоль ребра). Одно ребро → N крепежей.

### 2.2 Сначала — переиспользование свободного паза

При снапе `(eP гостя, eQ хозяина, v — ось гостя)`:

```ts
function resolveJoint(hostEdgeKey, u, v, t): Joint {
  const joints = registry.get(hostEdgeKey) ?? [];
  for (const j of joints) {
    const free = j.slots.find(s => !s.occupiedBy && isParallel(s.direction, v));
    if (free) { occupy(j, free, guestPanelId); return j; }   // reuse
  }
  return createJointOnEdge(hostEdgeKey, u, v, t);            // new joint
}
```

Так панель в той же плоскости входит в уже стоящий крепеж (например, две противоположные панели в два паза X-крепежа), а X-крепеж естественно «добирает» гостей до 4.

### 2.3 Создание нового крепежа со смещением вдоль торца

Если свободного паза с нужным направлением нет — нужен второй крепеж на том же ребре (ситуация из ТЗ: стойка + стенка в XY и полка в XZ):

```ts
function createJointOnEdge(hostEdgeKey, u, v, t) {
  const existing = registry.get(hostEdgeKey) ?? [];
  const edgeDir  = worldDirOf(hostEdgeKey);
  const edgeStart = worldStartOf(hostEdgeKey);
  const footprint = FOOTPRINT_ALONG_EDGE;    // L: 66, T: 100, X: 96 (мм)
  const GAP = 0;                             // встык, задается в конфиге

  const base  = edgeStart + edgeDir * (t * edgeLength);
  const shift = edgeDir * (existing.length * (footprint + GAP));
  let pos     = base + shift;

  // если не помещается до конца ребра — сдвигаем цепочку к началу ребра
  const room = edgeLength - existing.length * (footprint + GAP) - footprint;
  pos = clampAlongEdge(pos, edgeStart, room);   // + предупреждение при нехватке места

  const n = cross(u, v);
  const joint = { type: 'L', plane: planeOf(n),
                  rotation: jointRotation(u, v),
                  position: pos − jointRotation(u,v) * slotHost.snapPoint, ... };
  registry.get(hostEdgeKey).push(joint.id);
  return joint;
}
```

Поворот на 90° между первым и вторым крепежом не задается вручную — он вытекает из базиса (Блок 1.4). Смещение = ширина крепежа вдоль ребра (66 мм) + зазор (0 мм), как в ТЗ: образуется жесткий 3D-узел.

### 2.4 Пересборка ребра (идемпотентность)

`rebuildEdge(edgeKey)` — единая точка пересчета: пересоздает позиции всех крепежей ребра по правилу 2.3 (первый на `t=0` контакта, остальные цепочкой). Вызывается при:

- добавлении/удалении гостя;
- удалении крепежа (остался без гостей, кроме хозяина → удаляется, цепочка сжимается на −66 мм);
- изменении длины ребра-хозяина (пересчет габаритов, Блок 3).

---

## Блок 3. Габариты — «1 торец ≠ 1 паз»

### 3.1 Модель

```ts
interface PanelDims {
  actual:  { length: number; width: number };  // размеры для ЧПУ (не меняются при сборке)
  visible: { length: number; width: number };  // видимая часть (пересчитывается)
}
```

`visible` не хранится отдельно — это производная величина от `connectedSlots`.

### 3.2 Формулы проникновения

Для панели P собираем все слоты `s`, где `s.occupiedBy === P.id`, и группируем по принимаемому ребру:

```
penEnd0  = max(s.depth | s принимает e1)   // торец 0
penEnd1  = max(s.depth | s принимает e3)   // торец 1
penSide0 = max(s.depth | s принимает e0)   // длинное ребро 0 (крепеж надет на панель сбоку)
penSide1 = max(s.depth | s принимает e2)

visible.length = actual.length − penEnd0 − penEnd1
visible.width  = actual.width  − penSide0 − penSide1
```

**Ключевой момент — max, а не сумма.** Если в один торец вставлены 2 паза (Cube Rule: торец стойки входит в два L-крепежа рядом), глубина вычитается один раз. Ровно это «развеивает иллюзию, что 1 торец = 1 паз». Торец описывается списком `joints[e]`, а не одним пазом.

### 3.3 Каскадный пересчет

Изменение `actual.length` (пользователь правит размер в инспекторе) → `recomputeDims(panelId)`:

1. пересчитать `visible` самой панели;
2. сдвинуть позицию панели (её геометрический центр меняется при изменении видимой части);
3. BFS по графу соединений (узлы = крепежи, ребра = панели): пересчитать позиции затронутых крепежей (через `rebuildEdge`) и соседних панелей.

### 3.4 Габарит сборки

```
assemblySize(axis) = visibleL(panel_1) + footprintJoint(axis) + visibleL(panel_2)
```

Используется для: валидации вписывания в габаритную рамку, титульного блока чертежа, подписи на карте кроя.

---

## Блок 4. Backend: карта кроя (Cut List / Nesting)

### 4.1 Эндпоинт

```
POST /api/v1/cutlist
```

Тело запроса:

```json
{
  "sheet": { "width": 2800, "height": 2070, "kerf": 4 },
  "panels": [
    { "id": "p1", "length": 400, "width": 100, "thickness": 16, "qty": 1,
      "edgeBanding": [true, false, true, false] }
  ]
}
```

### 4.2 Упаковка — rectpack

```python
from rectpack import newPacker, PackingMode, PackingBin, SORT_AREA

def pack_cutlist(panels, sheet):
    kerf = sheet["kerf"]
    packer = newPacker(mode=PackingMode.Online,
                       bin_algo=PackingBin.Global,
                       pack_algo=...GuillotineBssfSas,
                       sort_algo=SORT_AREA,
                       rotation=True)
    packer.add_bin(sheet["width"], sheet["height"], count=1)
    for p in panels:
        for i in range(p["qty"]):
            # учитываем пропил: деталь + kerf с двух сторон
            packer.add_rect(p["length"] + kerf, p["width"] + kerf, rid=f"{p['id']}#{i}")
    packer.pack()
    # packer.rect_list() -> [(bin, x, y, w, h, rid)]
```

Бины доливаются по мере заполнения (`count=1` + цикл `while remaining: add_bin(...)`) — фактическое число листов определяется автоматически.

### 4.3 Ответ

```json
{
  "totalSheets": 1,
  "usage": 0.87,
  "waste": 0.13,
  "sheets": [
    {
      "width": 2800, "height": 2070,
      "items": [
        { "rid": "p1#0", "panelId": "p1", "x": 0, "y": 0,
          "w": 404, "h": 104, "rotated": false,
          "edgeBanding": [true, false, true, false] }
      ]
    }
  ],
  "svg": "<svg ...>",
  "cnc": { "sheet": { "w": 2800, "h": 2070 },
           "cuts": [ { "id": "p1#0", "x": 0, "y": 0, "w": 400, "h": 100,
                       "rotated": false, "kerf": 4 } ] }
}
```

- **SVG**: генерируется сервером (`svgwrite`): контур листа, детали с подписями `id + габариты`, кромляемые стороны — цветные штрихи, линии реза. Отдается как строка.
- **JSON для ЧПУ**: координаты в мм от левого нижнего угла листа, фактические размеры (без керфа), флаг `rotated`. Опция `?format=dxf` — тот же расчет через `ezdxf` (проекция одинаковой структуры данных).

### 4.4 Котировка

```
POST /api/v1/quote
{ "prices": {"areaPerSqm": ..., "bandingPerM": ..., "L": ..., "T": ..., "X": ..., "cut": ...},
  "panels": [...], "joints": { "L": 4, "T": 0, "X": 0 } }
```

Ответ: `{ total, breakdown: { panels, banding, joints, cuts } }`. Сервер — источник истины; клиент считает ту же формулу офлайн для мгновенного отображения, сервер подтверждает при сохранении/экспорте.

Формула (совпадает с ТЗ 6.1):

```
total = Σ area(actual) × цена/м²
      + Σ len(banded edges) × цена/м
      + L×ценаL + T×ценаT + X×ценаX
      + Σ уникальных панелей × цена реза
```

### 4.5 Инструкция по сборке

```
POST /api/v1/instructions   { panels, joints }  →  PDF (reportlab)
```

1. **Граф**: узлы = крепежи, ребра = панели. Опорные узлы — крепежи, чей hostEdge принадлежит панели «нижнего уровня» (пол/нижние панели).
2. **Порядок**: топологическая сортировка снизу-вверх — страты по min Y крепежа, внутри страты по X.
3. **Шаг**: `{ step, parts[], text, thumb }`. Миниатюра: клиент рендерит сцену шага offscreen (`preserveDrawingBuffer` → PNG base64) → сервер вставляет в PDF. Падение без WebGL — фолбэк на изометрический SVG-рендер.

---

## Блок 5. Оптимизация Three.js — InstancedMesh с динамическими размерами

### 5.1 Панели (динамическая длина — не проблема)

- Одна геометрия `BoxGeometry(1, 1, 1)`, один `InstancedMesh` на все N панелей.
- Матрица экземпляра = `compose(scale(length, 16, width), quaternion, position)`. Динамическая длина — просто масштаб по локальной оси: **никакой пересборки геометрии**.
- Обновление: dirty-set измененных индексов → перезапись `instanceMatrix.array` (typed array) → `needsUpdate = true`. 200+ панелей = 1 draw call.

```ts
class PanelInstances {
  mesh: InstancedMesh;             // count = panels.length
  apply(index: number, p: Panel) { /* compose -> setMatrixAt */ }
  flush() { this.mesh.instanceMatrix.needsUpdate = true; }
}
```

- **Кромление**: отдельный `InstancedMesh` (тонкий бокс → `scale(edgeLen, 0.6, 0.6)`), емкость 4×N. Видимы только banded-ребра; неиспользуемые экземпляры — `scale 0` (дешевле, чем пересоздание). Цвет кромки — `instanceColor`.

### 5.2 Крепежи

Три `InstancedMesh` — по одному на тип (L/T/X). Геометрии зафиксированы (габариты постоянны), меняются только матрицы. Удаление — swap-pop с синхронизацией `EdgeRegistry`.

### 5.3 Выделение и рейкастинг

- Подсветка через `setColorAt()` (`instanceColor`) — без смены материала: hover = один цвет, selection = другой.
- Рейкастинг: `raycaster.intersectObject(instancedMesh)` возвращает `instanceId` → маппинг в `panelId`. Для панелей достаточен bounding-box тест (панели — боксы).

### 5.4 Drag и превью снапа

- Перетаскиваемая панель временно снимается с InstancedMesh и рендерится обычным полупрозрачным `Mesh`; после дропа возвращается.
- Призрак крепежа — отдельный прозрачный `Mesh` (по одному на тип), позиция/поворот каждый кадр пересчитываются функциями движка (Блок 1).
- Движение: привязка к сетке и осям, квантование шага 1/10 мм, порог снапа 12 мм.

### 5.5 Прочее

- `OrbitControls` + режим «только перемещение» (TransformControls-подобный, но собственный — для квантования).
- `frustumCulled = true` на экземплярах, `GridHelper` статичен, `pixelRatio ≤ 2`.
- Пересчеты в `useFrame` только при флаге dirty (zustand-подписка → batch).

---

## 6. Дорожная карта реализации

1. **Engine core** (чистый TS + vitest, без Three): типы, фабрики L/T/X по чертежам, снаппинг, Cube Rule, габариты, стоимость, граф сборки.
2. **Web MVP**: вьюпорт (R3F), каталог слева, инспектор/дерево/стоимость справа, undo/redo.
3. **Backend**: `/quote`, `/cutlist` (rectpack + SVG + JSON), `/instructions` (reportlab).
4. **Оптимизация**: полный переход на InstancedMesh, бенчмарк 200+ панелей (цель ≥ 60 FPS), кэширование раскроя.
