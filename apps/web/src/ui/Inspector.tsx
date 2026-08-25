import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { panelHidden, visibleDims } from '../engine/dimensions';
import { JOINT_DEFS } from '../engine/constants';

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

  if (!selection) {
    return (
      <div className="panel">
        <h3>Инспектор</h3>
        <p className="hint">Кликните по панели или крепежу в сцене, чтобы увидеть параметры.</p>
        <p className="hint">
          Перетаскивайте панель к торцу другой панели: перпендикулярно — встанет L-крепеж, в одну
          линию — T-крепеж. Второй крепеж на тот же торец смещается на 25 мм (Cube Rule).
        </p>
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
        <h3>Панель {p.id}</h3>
        <div className="field">
          <label>Длина (факт.), мм</label>
          <input
            type="number"
            value={Math.round(p.actual.length)}
            min={80}
            onChange={(e) => resizePanel(p.id, +e.target.value, p.actual.width)}
          />
        </div>
        <div className="field">
          <label>Ширина (факт.), мм</label>
          <input
            type="number"
            value={Math.round(p.actual.width)}
            min={80}
            onChange={(e) => resizePanel(p.id, p.actual.length, +e.target.value)}
          />
        </div>
        <div className="hint" style={{ background: '#f0edf6', borderRadius: 6, padding: 8 }}>
          Видимая часть: {Math.round(vis.length)} × {Math.round(vis.width)} мм
          <br />
          Скрыто в пазах: {h.end0 + h.end1} мм по длине, {h.side0 + h.side1} мм по ширине
        </div>
        <div className="field">
          <label>Поворот{productMode ? ' изделия' : ''}</label>
          <div style={{ display: 'flex', gap: 6 }}>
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
          <div className="hint">{productMode ? 'Вращается всё изделие целиком.' : 'Поворот снимает крепежи этой панели — примагнитьте заново.'}</div>
        </div>
        <button className="btn full" onClick={() => duplicatePanel(p.id)} title="Ctrl+D">
          Дублировать панель
        </button>
        <button
          className="btn danger full"
          onClick={() =>
            askConfirm(
              'Удаление',
              `Удалить панель ${p.id}? Крепежи, привязанные к ней, будут удалены. Действие можно отменить (Ctrl+Z).`,
              () => removePanel(p.id),
            )
          }
        >
          Удалить панель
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
      <h3>
        Крепеж {j.id} ({j.type}, {j.plane})
      </h3>
      <div className="hint">
        На ребре: {j.hostEdgeKey} ({Math.round((j.edgeT / edgeLen) * 100)}%)
      </div>
      <table className="slots">
        <tbody>
          {def.slots.map((sd) => {
            const occ = j.slots[sd.id].occupiedBy;
            return (
              <tr key={sd.id}>
                <td>Паз {sd.id}</td>
                <td>{occ ? `→ ${occ.panelId} (ребро e${occ.edge})` : 'свободен'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button className="btn full" onClick={() => flipJoint(j.id)} title="F">
        Развернуть крепёж (зеркально)
      </button>
      <div className="hint" style={{ marginTop: 6 }}>
        Разворачивает свободные пазы в другую сторону (например, стенка встанет под полкой).
        Работает, пока пазы свободны — сначала отсоедините панели.
      </div>
      <button
        className="btn danger full"
        onClick={() =>
          askConfirm('Удаление', `Удалить крепеж ${j.id} (${j.type})? Действие можно отменить (Ctrl+Z).`, () => removeJoint(j.id))
        }
      >
        Удалить крепеж
      </button>
    </div>
  );
}
