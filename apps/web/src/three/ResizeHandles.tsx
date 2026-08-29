import { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { panelAxes } from '../engine/panelGeometry';
import { PANEL_THICKNESS } from '../engine/constants';

// module-флаг по образцу isDragging()/isGizmoDragging() — глушение орбиты
let resizeDragging = false;
export const isResizeDragging = () => resizeDragging;

interface HandleDef {
  sx: -1 | 0 | 1;
  sy: -1 | 0 | 1;
}

const HANDLES: HandleDef[] = [
  { sx: 1, sy: 1 },
  { sx: -1, sy: 1 },
  { sx: 1, sy: -1 },
  { sx: -1, sy: -1 },
  { sx: 1, sy: 0 },
  { sx: -1, sy: 0 },
  { sx: 0, sy: 1 },
  { sx: 0, sy: -1 },
];

interface DragRef {
  anchor: { sx: 1 | -1; sy: 1 | -1 }; // фиксируется ПРОТИВОПОЛОЖная сторона ручки
  handleSx: -1 | 0 | 1; // сторона ручки (для знака роста)
  handleSy: -1 | 0 | 1;
  axesX: boolean; // тянем длину (локальная ось u)
  axesY: boolean; // тянем ширину (локальная ось v)
  startLen: number;
  startWid: number;
  startPoint: THREE.Vector3; // точка пересечения луча с плоскостью панели в начале драга
  u: THREE.Vector3;
  v: THREE.Vector3;
  historyPushed: boolean;
}

const HANDLE_SIZE = 19.5; // диаметр круглой ручки (мм): 26 − 25%

export function ResizeHandles() {
  const selection = useScene((s) => s.selection);
  const panels = useScene((s) => s.panels);
  const dragActive = useScene((s) => !!s.drag);
  const placeMode = useUi((s) => s.placeMode);
  const productMode = useUi((s) => s.productMode);
  const assemblyMode = useUi((s) => s.assemblyMode);
  const explode = useUi((s) => s.explode);
  const { camera, gl, raycaster } = useThree();

  const drag = useRef<DragRef | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const panel = selection && selection.type === 'panel' ? panels[selection.id] ?? null : null;

  // оси панели (безопасно при panel=null — возврат ниже, но хуки обязаны быть до него)
  const basis = useMemo(() => {
    if (!panel) return null;
    const ax = panelAxes(panel);
    const u = new THREE.Vector3(ax.len.x, ax.len.y, ax.len.z);
    const v = new THREE.Vector3(ax.wid.x, ax.wid.y, ax.wid.z);
    const n = new THREE.Vector3().crossVectors(u, v);
    const quat = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(u, v, n),
    );
    return { u, v, n, quat };
  }, [panel]);

  if (!panel || !basis || placeMode || productMode || assemblyMode || explode > 0 || dragActive) {
    return null;
  }

  const { u, v, n, quat } = basis;
  const halfL = panel.actual.length / 2;
  const halfW = panel.actual.width / 2;

  // луч через указатель в мировые координаты (для пересечения с плоскостью панели)
  const pointerRay = (clientX: number, clientY: number): THREE.Ray => {
    const rect = gl.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, camera);
    return raycaster.ray;
  };

  const hitPlane = (ray: THREE.Ray, origin: THREE.Vector3): THREE.Vector3 | null => {
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, origin);
    const out = new THREE.Vector3();
    return ray.intersectPlane(plane, out) ?? null;
  };

  const onDown = (e: ThreeEvent<PointerEvent>, h: HandleDef) => {
    e.stopPropagation();
    resizeDragging = true;
    const p = useScene.getState().panels[panel.id];
    if (!p) return;
    const pa = panelAxes(p);
    const u0 = new THREE.Vector3(pa.len.x, pa.len.y, pa.len.z);
    const v0 = new THREE.Vector3(pa.wid.x, pa.wid.y, pa.wid.z);
    const hit = hitPlane(e.ray, new THREE.Vector3(p.position.x, p.position.y, p.position.z));
    drag.current = {
      // тянем за ручку → край с её стороны движется, фиксируется противоположный
      anchor: {
        sx: (h.sx === 0 ? 1 : -h.sx) as 1 | -1,
        sy: (h.sy === 0 ? 1 : -h.sy) as 1 | -1,
      },
      handleSx: h.sx,
      handleSy: h.sy,
      axesX: h.sx !== 0,
      axesY: h.sy !== 0,
      startLen: p.actual.length,
      startWid: p.actual.width,
      startPoint: hit ?? new THREE.Vector3(p.position.x, p.position.y, p.position.z),
      u: u0,
      v: v0,
      historyPushed: false,
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = useScene.getState().panels[panel.id];
    if (!p) return;
    if (!d.historyPushed) {
      useScene.getState().markHistoryPoint();
      d.historyPushed = true;
    }
    const hit = hitPlane(pointerRay(e.clientX, e.clientY), d.startPoint);
    if (!hit) return;
    const delta = hit.sub(d.startPoint);
    const du = delta.dot(d.u);
    const dv = delta.dot(d.v);
    let newLen = d.startLen;
    let newWid = d.startWid;
    // рост идёт в сторону ручки: +X ручку вправо → длина растёт (anchor — слева)
    if (d.axesX) newLen = d.startLen + 2 * du * d.handleSx;
    if (d.axesY) newWid = d.startWid + 2 * dv * d.handleSy;
    useScene.getState().resizePanelFrom(p.id, newLen, newWid, d.anchor);
  };

  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    drag.current = null;
    resizeDragging = false;
  };

  const pos = (h: HandleDef) => {
    const base = new THREE.Vector3(
      panel.position.x + u.x * h.sx * halfL + v.x * h.sy * halfW,
      panel.position.y + u.y * h.sx * halfL + v.y * h.sy * halfW,
      panel.position.z + u.z * h.sx * halfL + v.z * h.sy * halfW,
    );
    // центр шарика — на середине толщины панели (а не на верхней пласти):
    // приподнимаем на PANEL_THICKNESS/2 = 8 мм; рейкаст в плоскость панели
    // от формы ручки не зависит
    return base.addScaledVector(n, PANEL_THICKNESS / 2);
  };

  return (
    <group>
      {HANDLES.map((h, i) => (
        <mesh
          key={i}
          position={pos(h)}
          quaternion={quat}
          scale={hoverIdx === i ? 1.25 : 1}
          onPointerOver={(e) => {
            e.stopPropagation();
            setHoverIdx(i);
          }}
          onPointerOut={() => setHoverIdx(null)}
          onPointerDown={(e) => onDown(e, h)}
        >
          <sphereGeometry args={[HANDLE_SIZE / 2, 24, 16]} />
          <meshBasicMaterial
            color={hoverIdx === i ? '#ffb347' : '#ef7f1a'}
            transparent
            opacity={0.95}
            depthTest={false}
          />
        </mesh>
      ))}
    </group>
  );
}