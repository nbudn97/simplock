import { useState } from 'react';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { DebugTweaks } from './DebugTweaks';

export function Catalog() {
  const addPanel = useScene((s) => s.addPanel);
  const loadDemo = useScene((s) => s.loadDemo);
  const clearAll = useScene((s) => s.clearAll);
  const setMessage = useScene((s) => s.setMessage);
  const placeMode = useUi((s) => s.placeMode);
  const setPlaceMode = useUi((s) => s.setPlaceMode);
  const productMode = useUi((s) => s.productMode);
  const setProductMode = useUi((s) => s.setProductMode);
  const [length, setLength] = useState(500);
  const [width, setWidth] = useState(400);

  return (
    <div className="panel">
      <h3>Каталог</h3>
      <div className="field">
        <label>Длина, мм</label>
        <input type="number" value={length} min={80} onChange={(e) => setLength(+e.target.value)} />
      </div>
      <div className="field">
        <label>Ширина, мм</label>
        <input type="number" value={width} min={80} onChange={(e) => setWidth(+e.target.value)} />
      </div>
      <button className="btn primary" onClick={() => addPanel(length, width)}>
        + Добавить панель (16 мм)
      </button>

      <div className="divider" />
      <div className="hint" style={{ marginBottom: 6 }}>Режим перемещения:</div>
      <div className="btn-row">
        <button
          className={!productMode ? 'btn on' : 'btn'}
          onClick={() => setProductMode(false)}
          title="Перетаскивание двигает отдельные панели и крепежи"
        >
          Элементы
        </button>
        <button
          className={productMode ? 'btn on' : 'btn'}
          onClick={() => setProductMode(true)}
          title="Перетаскивание двигает всё изделие целиком"
        >
          Изделие
        </button>
      </div>
      <div className="hint" style={{ marginTop: 4 }}>
        {productMode ? 'Перетаскивание и поворот (R) применяются ко всему изделию.' : 'Перетаскивание двигает выбранный элемент.'}
      </div>

      <div className="divider" />
      <div className="hint" style={{ marginBottom: 6 }}>
        Крепежи на ребро панели:
      </div>
      <div className="btn-row">
        <button
          className={placeMode === 'L' ? 'btn on' : 'btn'}
          onClick={() => setPlaceMode(placeMode === 'L' ? null : 'L')}
        >
          L
        </button>
        <button
          className={placeMode === 'T' ? 'btn on' : 'btn'}
          onClick={() => setPlaceMode(placeMode === 'T' ? null : 'T')}
        >
          T
        </button>
        <button
          className={placeMode === 'X' ? 'btn on' : 'btn'}
          onClick={() => setPlaceMode(placeMode === 'X' ? null : 'X')}
        >
          X
        </button>
      </div>
      <div className="hint" style={{ marginTop: 4 }}>
        L/T — авто при снаппинге; X — вручную на ребро
      </div>

      <div className="divider" />
      <DebugTweaks />

      <div className="divider" />
      <button className="btn full" onClick={loadDemo} title="Полка + 2 стенки на L-крепежах, сверху T-крепежи — первый шаг сборки стеллажа">
        Демо: полка + стенки
      </button>
      <button
        className="btn danger full"
        onClick={() => {
          clearAll();
          setMessage('Сцена очищена');
        }}
      >
        Очистить сцену
      </button>
    </div>
  );
}
