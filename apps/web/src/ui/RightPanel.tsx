import { useEffect, useRef } from 'react';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { useT } from '../i18n';
import { WarningsPanel } from './WarningsPanel';
import { Inspector } from './Inspector';
import { SceneTree } from './SceneTree';
import { CostPanel } from './CostPanel';

const TABS = [
  { key: 'object', label: 'tabs.object' },
  { key: 'scene', label: 'tabs.scene' },
  { key: 'cost', label: 'tabs.cost' },
] as const;

export function RightPanel() {
  const selection = useScene((s) => s.selection);
  const rightTab = useUi((s) => s.rightTab);
  const setRightTab = useUi((s) => s.setRightTab);
  const prevSelection = useRef(selection);
  const t = useT();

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
        {TABS.map((tab) => (
          <button
            key={tab.key}
            className={rightTab === tab.key ? 'tab on' : 'tab'}
            data-testid={`tab-${tab.key}`}
            data-tour={tab.key === 'object' ? 'dimensions-panel' : undefined}
            onClick={() => setRightTab(tab.key)}
          >
            {t(tab.label)}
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
