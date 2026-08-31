import { useState } from 'react';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { useT } from '../i18n';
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
  const t = useT();

  return (
    <div className="panel">
      <h3>{t('cat.title')}</h3>
      <div className="field">
        <label>{t('cat.length')}</label>
        <input
          type="number"
          value={length}
          min={80}
          data-testid="cat-length"
          onChange={(e) => setLength(+e.target.value)}
        />
      </div>
      <div className="field">
        <label>{t('cat.width')}</label>
        <input
          type="number"
          value={width}
          min={80}
          data-testid="cat-width"
          onChange={(e) => setWidth(+e.target.value)}
        />
      </div>
      <button
        className="btn primary"
        data-testid="cat-add"
        data-tour="add-panel-button"
        onClick={() => addPanel(length, width)}
      >
        {t('cat.addPanel')}
      </button>

      <div className="divider" />
      <div className="hint" style={{ marginBottom: 6 }}>{t('cat.moveMode')}</div>
      <div className="btn-row">
        <button
          className={!productMode ? 'btn on' : 'btn'}
          onClick={() => setProductMode(false)}
          title={t('cat.elementsTitle')}
        >
          {t('cat.elements')}
        </button>
        <button
          className={productMode ? 'btn on' : 'btn'}
          onClick={() => setProductMode(true)}
          title={t('cat.productTitle')}
        >
          {t('cat.product')}
        </button>
      </div>
      <div className="hint" style={{ marginTop: 4 }}>
        {productMode ? t('cat.moveProductHint') : t('cat.moveElementHint')}
      </div>

      <div className="divider" />
      <div className="hint" style={{ marginBottom: 6 }}>
        {t('cat.jointsOnEdge')}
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
        {t('cat.jointHint')}
      </div>

      <div className="divider" />
      <DebugTweaks />

      <div className="divider" />
      <button
        className="btn full"
        data-testid="cat-demo"
        data-tour="demo-section"
        onClick={loadDemo}
        title={t('cat.demoTitle')}
      >
        {t('cat.demo')}
      </button>
      <button
        className="btn danger full"
        data-testid="cat-clear"
        onClick={() => {
          clearAll();
          setMessage(t('cat.cleared'));
        }}
      >
        {t('cat.clear')}
      </button>
    </div>
  );
}
