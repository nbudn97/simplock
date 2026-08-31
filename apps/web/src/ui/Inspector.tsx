import { useEffect, useState } from 'react';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { panelHidden, visibleDims } from '../engine/dimensions';
import { JOINT_DEFS } from '../engine/constants';
import { useT } from '../i18n';

/** Числовое поле с локальным вводом: значение применяется на blur/Enter,
 *  а не перезаписывается округлённым при каждом рендере. */
function SizeField({ value, min, onApply, testId }: { value: number; min: number; onApply: (v: number) => void; testId?: string }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const apply = () => {
    const v = Number(draft);
    if (Number.isFinite(v)) onApply(v);
    else setDraft(String(value));
  };
  return (
    <input
      type="number"
      value={draft}
      min={min}
      data-testid={testId}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={apply}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

export function Inspector() {
  const selection = useScene((s) => s.selection);
  const panels = useScene((s) => s.panels);
  const joints = useScene((s) => s.joints);
  const resizePanel = useScene((s) => s.resizePanel);
  const rotatePanel = useScene((s) => s.rotatePanel);
  const rotateProduct = useScene((s) => s.rotateProduct);
  const removePanel = useScene((s) => s.removePanel);
  const duplicatePanel = useScene((s) => s.duplicatePanel);
  const removeJoint = useScene((s) => s.removeJoint);
  const flipJoint = useScene((s) => s.flipJoint);
  const askConfirm = useUi((s) => s.askConfirm);
  const productMode = useUi((s) => s.productMode);
  const t = useT();

  if (!selection) {
    return (
      <div className="panel">
        <h3>{t('insp.title')}</h3>
        <p className="hint">{t('insp.hintSelect')}</p>
        <p className="hint">{t('insp.hintDrag')}</p>
      </div>
    );
  }

  if (selection.type === 'panel') {
    const p = panels[selection.id];
    if (!p) return null;
    const h = panelHidden(p.id, joints);
    const vis = visibleDims(p, h);
    return (
      <div className="panel">
        <h3>{t('insp.panel', { id: p.id })}</h3>
        <div className="field">
          <label>{t('insp.length')}</label>
          <SizeField value={p.actual.length} min={80} testId="insp-length" onApply={(v) => resizePanel(p.id, v, p.actual.width)} />
        </div>
        <div className="field">
          <label>{t('insp.width')}</label>
          <SizeField value={p.actual.width} min={80} testId="insp-width" onApply={(v) => resizePanel(p.id, p.actual.length, v)} />
        </div>
        <div className="hint hint-box">
          {t('insp.visible', { w: Math.round(vis.length), h: Math.round(vis.width) })}
          <br />
          {t('insp.hidden', { end: h.end0 + h.end1, side: h.side0 + h.side1 })}
        </div>
        <div className="field">
          <label>{productMode ? t('insp.rotateProduct') : t('insp.rotate')}</label>
          <div className="btn-row">
            <button className="btn small" onClick={() => (productMode ? rotateProduct('X') : rotatePanel(p.id, 'X'))}>
              X 90°
            </button>
            <button className="btn small" onClick={() => (productMode ? rotateProduct('Y') : rotatePanel(p.id, 'Y'))}>
              Y 90°
            </button>
            <button className="btn small" onClick={() => (productMode ? rotateProduct('Z') : rotatePanel(p.id, 'Z'))}>
              Z 90°
            </button>
          </div>
          <div className="btn-row" style={{ marginTop: 4 }}>
            <button className="btn small" onClick={() => (productMode ? rotateProduct('X', 45) : rotatePanel(p.id, 'X', 45))}>
              X 45°
            </button>
            <button className="btn small" onClick={() => (productMode ? rotateProduct('Y', 45) : rotatePanel(p.id, 'Y', 45))}>
              Y 45°
            </button>
            <button className="btn small" onClick={() => (productMode ? rotateProduct('Z', 45) : rotatePanel(p.id, 'Z', 45))}>
              Z 45°
            </button>
          </div>
          <div className="hint">{productMode ? t('insp.rotateProductHint') : t('insp.rotateHint')}</div>
        </div>
        <button className="btn full" data-testid="insp-duplicate" onClick={() => duplicatePanel(p.id)} title="Ctrl+D">
          {t('insp.duplicate')}
        </button>
        <button
          className="btn danger full"
          data-testid="insp-delete"
          onClick={() =>
            askConfirm(
              t('insp.deleteTitle'),
              t('insp.deleteText', { id: p.id }),
              () => removePanel(p.id),
              t('modal.delete'),
            )
          }
        >
          {t('insp.delete')}
        </button>
      </div>
    );
  }

  const j = joints[selection.id];
  if (!j) return null;
  const def = JOINT_DEFS[j.type];
  const hostPanelId = j.hostEdgeKey.split(':')[0];
  const hostEdge = Number(j.hostEdgeKey.split(':')[1].slice(1));
  const hostPanel = panels[hostPanelId];
  const edgeLen = hostPanel
    ? hostEdge === 0 || hostEdge === 2
      ? hostPanel.actual.length
      : hostPanel.actual.width
    : 1;
  return (
    <div className="panel">
      <h3>{t('insp.joint', { id: j.id, type: j.type, plane: j.plane })}</h3>
      <div className="hint">
        {t('insp.onEdge', { edge: j.hostEdgeKey, pct: Math.round((j.edgeT / edgeLen) * 100) })}
      </div>
      <table className="slots">
        <tbody>
          {def.slots.map((sd) => {
            const occ = j.slots[sd.id].occupiedBy;
            return (
              <tr key={sd.id}>
                <td>{t('insp.slot', { id: sd.id })}</td>
                <td>
                  {occ
                    ? t('insp.slotGuest', { panelId: occ.panelId, edge: occ.edge })
                    : t('insp.slotFree')}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button className="btn full" onClick={() => flipJoint(j.id)} title="F">
        {t('insp.flip')}
      </button>
      <div className="hint" style={{ marginTop: 6 }}>
        {t('insp.flipHint')}
      </div>
      <button
        className="btn danger full"
        onClick={() =>
          askConfirm(t('insp.deleteTitle'), t('insp.deleteJointText', { id: j.id, type: j.type }), () => removeJoint(j.id), t('modal.delete'))
        }
      >
        {t('insp.deleteJoint')}
      </button>
    </div>
  );
}
