import { useMemo, useState } from 'react';
import { useScene } from '../store/sceneStore';
import { occupancyCount } from '../engine/joints';
import { JOINT_DEFS } from '../engine/constants';
import { useT } from '../i18n';

/** числовая сортировка id: p2 раньше p10 */
const byIdNum = (a: string, b: string) => {
  const na = parseInt(a.replace(/\D+/g, ''), 10) || 0;
  const nb = parseInt(b.replace(/\D+/g, ''), 10) || 0;
  return na - nb || a.localeCompare(b);
};

export function SceneTree() {
  const panels = useScene((s) => s.panels);
  const joints = useScene((s) => s.joints);
  const selection = useScene((s) => s.selection);
  const select = useScene((s) => s.select);
  const [openPanels, setOpenPanels] = useState(true);
  const [openJoints, setOpenJoints] = useState(true);
  const t = useT();

  const panelIds = useMemo(() => Object.keys(panels).sort(byIdNum), [panels]);
  const jointIds = useMemo(() => Object.keys(joints).sort(byIdNum), [joints]);

  if (!panelIds.length && !jointIds.length) return null;

  return (
    <div className="panel tree">
      <button className="tree-head" onClick={() => setOpenPanels(!openPanels)}>
        <span>{openPanels ? '▾' : '▸'} {t('tree.panels')}</span>
        <span className="tree-count">{panelIds.length}</span>
      </button>
      {openPanels && (
        <ul>
          {panelIds.map((id) => {
            const p = panels[id];
            return (
              <li key={id}>
                <button
                  className={`tree-row ${selection?.type === 'panel' && selection.id === id ? 'active' : ''}`}
                  data-testid={`tree-panel-${id}`}
                  onClick={() => select({ type: 'panel', id })}
                >
                  <span className="tree-icon">▤</span>
                  {id}
                  <span className="tree-sub">
                    {Math.round(p.actual.length)}×{Math.round(p.actual.width)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <button className="tree-head" onClick={() => setOpenJoints(!openJoints)}>
        <span>{openJoints ? '▾' : '▸'} {t('tree.joints')}</span>
        <span className="tree-count">{jointIds.length}</span>
      </button>
      {openJoints && (
        <ul>
          {jointIds.map((id) => {
            const j = joints[id];
            return (
              <li key={id}>
                <button
                  className={`tree-row ${selection?.type === 'joint' && selection.id === id ? 'active' : ''}`}
                  onClick={() => select({ type: 'joint', id })}
                >
                  <span className="tree-icon">{j.type}</span>
                  {id}
                  <span className="tree-sub">
                    {t('tree.slots', { n: occupancyCount(j), m: JOINT_DEFS[j.type].slots.length })}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
