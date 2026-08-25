import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { PivotControls } from '@react-three/drei';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { findSnap } from '../engine/snapping';

// module-флаг по образцу isDragging() из dragController — для глушения орбиты
let gizmoDragging = false;
export const isGizmoDragging = () => gizmoDragging;

export function AxisGizmo() {
  const selection = useScene((s) => s.selection);
  const panels = useScene((s) => s.panels);
  const dragActive = useScene((s) => !!s.drag);
  const placeMode = useUi((s) => s.placeMode);
  const productMode = useUi((s) => s.productMode);
  const assemblyMode = useUi((s) => s.assemblyMode);
  const explode = useUi((s) => s.explode);

  const matrix = useMemo(() => new THREE.Matrix4(), []);
  const historyPushed = useRef(false);

  // selection?.type === 'panel' не сужает selection для TS — берём через &&
  const panel = selection && selection.type === 'panel' ? panels[selection.id] ?? null : null;
  if (!panel || placeMode || productMode || assemblyMode || explode > 0
      || (dragActive && !gizmoDragging)) return null;

  // мировые оси: только позиция, без вращения панели (совпадает с X/Y/Z инспектора)
  matrix.setPosition(panel.position.x, panel.position.y, panel.position.z);
  const id = panel.id;

  return (
    <PivotControls
      matrix={matrix}
      autoTransform={false}
      fixed
      scale={110}
      lineWidth={3.5}
      depthTest={false}
      disableRotations
      disableScaling
      disableSliders
      onDragStart={() => { gizmoDragging = true; historyPushed.current = false; }}
      onDrag={(l) => {
        const store = useScene.getState();
        const p = store.panels[id];
        if (!p) return;
        if (!historyPushed.current) { store.markHistoryPoint(); historyPushed.current = true; }
        const v = new THREE.Vector3().setFromMatrixPosition(l);
        const newPos = { x: v.x, y: v.y, z: v.z };
        // магнит выключен: панель строго по оси; кандидат — только для призрака SnapPreview
        const candidate = findSnap({ ...p, position: newPos },
          Object.values(store.panels).filter((x) => x.id !== id),
          { joints: store.joints, jointsByEdge: store.jointsByEdge });
        store.movePanel(id, newPos);
        store.updateDragCandidate(id, candidate);
      }}
      onDragEnd={() => {
        gizmoDragging = false;
        const store = useScene.getState();
        const candidate = store.drag?.candidate;
        if (candidate && !candidate.error) {
          store.applySnapCandidate(id, candidate); // посадка в паз на отпускании
        } else {
          if (candidate?.error) store.setMessage(candidate.error);
          store.endDrag(id);
        }
      }}
    />
  );
}

// ponytail: Esc-аборт мид-драг не делаем (как в dragController) — откат через Ctrl+Z
