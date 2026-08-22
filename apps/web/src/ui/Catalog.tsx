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

  const placeBtn = (type: 'L' | 'T' | 'X') => ({
    background: placeMode === type ? '#ef7f1a' : '#5e5971',
    color: '#fff',
    border: 'none',
    borderRadius: 6,
    padding: '8px 10px',
    cursor: 'pointer',
    flex: 1,
    fontSize: 13,
  });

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
      <div style={{ fontSize: 12, color: '#6d6880', marginBottom: 6 }}>Режим перемещения:</div>
      <div style={{ display: 'flex', gap: 6 }}>
        <button
          style={{
            ...placeBtn('L'),
            background: !productMode ? '#ef7f1a' : '#5e5971',
          }}
          onClick={() => setProductMode(false)}
          title="Перетаскивание двигает отдельные панели и крепежи"
        >
          Элементы
        </button>
        <button
          style={{ ...placeBtn('T'), background: productMode ? '#ef7f1a' : '#5e5971' }}
          onClick={() => setProductMode(true)}
          title="Перетаскивание двигает всё изделие целиком"
        >
          Изделие
        </button>
      </div>
      <div style={{ fontSize: 11, color: '#8b86a0', marginTop: 4 }}>
        {productMode ? 'Перетаскивание и поворот (R) применяются ко всему изделию.' : 'Перетаскивание двигает выбранный элемент.'}
      </div>

      <div className="divider" />
      <div style={{ fontSize: 12, color: '#6d6880', marginBottom: 6 }}>
        Крепежи на ребро панели:
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <button style={placeBtn('L')} onClick={() => setPlaceMode(placeMode === 'L' ? null : 'L')}>
          L
        </button>
        <button style={placeBtn('T')} onClick={() => setPlaceMode(placeMode === 'T' ? null : 'T')}>
          T
        </button>
        <button style={placeBtn('X')} onClick={() => setPlaceMode(placeMode === 'X' ? null : 'X')}>
          X
        </button>
      </div>
      <div style={{ fontSize: 11, color: '#8b86a0', marginTop: 4 }}>
        L/T — авто при снаппинге; X — вручную на ребро
      </div>

      <div className="divider" />
      <DebugTweaks />

      <div className="divider" />
      <button className="btn" onClick={loadDemo}>
        Демо: полка + стенки (сборка стеллажа)
      </button>
      <button
        className="btn danger"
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
