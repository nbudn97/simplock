import { useEffect, useRef } from 'react';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { WarningsPanel } from './WarningsPanel';
import { Inspector } from './Inspector';
import { SceneTree } from './SceneTree';
import { CostPanel } from './CostPanel';

const TABS = [
  { key: 'object', label: 'Объект' },
  { key: 'scene', label: 'Сцена' },
  { key: 'cost', label: 'Смета' },
] as const;

export function RightPanel() {
  const selection = useScene((s) => s.selection);
  const rightTab = useUi((s) => s.rightTab);
  const setRightTab = useUi((s) => s.setRightTab);
  const prevSelection = useRef(selection);

  useEffect(() => {
    // клик по панели/крепежу в 3D-сцене — сразу открыть инспектор объекта
    if (selection && selection !== prevSelection.current) {
      setRightTab('object');
    }
    prevSelection.current = selection;
  }, [selection, setRightTab]);

  return (
    <>
      <WarningsPanel />
      <div className="tabs">
        {TABS.map((t) => (
          <button
            key={t.key}
            className={rightTab === t.key ? 'tab on' : 'tab'}
            onClick={() => setRightTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="tab-body">
        {rightTab === 'object' && <Inspector />}
        {rightTab === 'scene' && <SceneTree />}
        {rightTab === 'cost' && <CostPanel />}
      </div>
    </>
  );
}
