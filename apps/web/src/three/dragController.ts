import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { findSnap } from '../engine/snapping';
import { nearestEdge } from '../engine/panelGeometry';
import type { V3 } from '../engine/types';
import { t } from '../i18n';

let dragState: {
  id: string;
  kind: 'panel' | 'joint' | 'product';
  plane: THREE.Plane;
  grab: THREE.Vector3;
  startPos: V3;
  raycaster: THREE.Raycaster;
  camera: THREE.Camera;
  dom: HTMLCanvasElement;
  startClientX: number;
  startClientY: number;
  /** стартовые позиции всех панелей и крепежей (режим «изделие целиком») */
  productStart: { panels: Record<string, V3>; joints: Record<string, V3> } | null;
  /** точка отката уже поставлена (ставится лениво — на первое реальное движение) */
  historyPushed: boolean;
} | null = null;

/** изделие движется на фиксированное число мм на 1 пиксель мыши (не зависит от зума) */
const PRODUCT_MM_PER_PX = 0.1;

/** сглаживание: события pointermove копятся и применяются один раз за кадр */
interface PendingMove {
  id: string;
  kind: 'panel' | 'joint' | 'product';
  startPos: V3;
  newPos: V3;
  clientX: number;
  clientY: number;
}
let pendingMove: PendingMove | null = null;
let rafId = 0;

export const isDragging = () => dragState !== null;

export function beginDrag(e: ThreeEvent<PointerEvent>, id: string, kind: 'panel' | 'joint') {
  const store = useScene.getState();
  const obj = kind === 'panel' ? store.panels[id] : store.joints[id];
  if (!obj) return;
  e.stopPropagation();
  // точку отката ставит applyPendingMove на первое реальное движение: иначе
  // каждый клик-выделение забивал историю, а установка крепежа писала две записи

  if (kind === 'panel') {
    const mode = useUi.getState().placeMode;
    if (mode) {
      const panel = store.panels[id];
      const eg = nearestEdge(panel, { x: e.point.x, y: e.point.y, z: e.point.z });
      store.mountJoint(
        mode,
        id,
        eg.index,
        { x: e.point.x, y: e.point.y, z: e.point.z },
        // свободные пазы разворачиваются в сторону зрителя, если там есть место
        { x: e.camera.position.x, y: e.camera.position.y, z: e.camera.position.z },
      );
      useUi.getState().setPlaceMode(null);
      return;
    }
  }
  store.select({ type: kind, id });

  const productMode = useUi.getState().productMode;
  const dragKind: 'panel' | 'joint' | 'product' = productMode ? 'product' : kind;
  const productStart =
    dragKind === 'product'
      ? {
          panels: Object.fromEntries(Object.entries(store.panels).map(([i, p]) => [i, { ...p.position }])),
          joints: Object.fromEntries(Object.entries(store.joints).map(([i, j]) => [i, { ...j.position }])),
        }
      : null;

  // drag plane: parallel to the screen, through the object's center
  const dir = new THREE.Vector3();
  e.camera.getWorldDirection(dir);
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
    dir,
    new THREE.Vector3(obj.position.x, obj.position.y, obj.position.z),
  );
  const grab = new THREE.Vector3();
  e.ray.intersectPlane(plane, grab);
  dragState = {
    id,
    kind: dragKind,
    plane,
    grab,
    startPos: { ...obj.position },
    productStart,
    historyPushed: false,
    raycaster: new THREE.Raycaster(),
    camera: e.camera,
    dom: e.nativeEvent.target as HTMLCanvasElement,
    startClientX: e.nativeEvent.clientX,
    startClientY: e.nativeEvent.clientY,
  };
  window.addEventListener('pointermove', onDragMove);
  window.addEventListener('pointerup', onDragUp);
  window.addEventListener('keydown', onDragKey);
}

function onDragMove(ev: PointerEvent) {
  if (!dragState) return;
  const { dom, camera, raycaster, plane, grab, startPos, id, kind } = dragState;
  const rect = dom.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((ev.clientX - rect.left) / rect.width) * 2 - 1,
    -((ev.clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(ndc, camera);
  const hit = new THREE.Vector3();
  if (!raycaster.ray.intersectPlane(plane, hit)) return;
  const delta = hit.sub(grab);
  const newPos = {
    x: startPos.x + delta.x,
    y: startPos.y + delta.y,
    z: startPos.z + delta.z,
  };
  // копим самое свежее событие, применяем один раз за кадр (плавность)
  pendingMove = { id, kind, startPos, newPos, clientX: ev.clientX, clientY: ev.clientY };
  if (!rafId) rafId = requestAnimationFrame(applyPendingMove);
}

function applyPendingMove() {
  rafId = 0;
  if (!pendingMove || !dragState) return;
  const { id, kind, startPos, newPos, clientX, clientY } = pendingMove;
  pendingMove = null;
  const store = useScene.getState();
  // ленивая точка отката: одна на всё перетаскивание, перед первой мутацией
  if (!dragState.historyPushed) {
    store.markHistoryPoint();
    dragState.historyPushed = true;
  }
  if (kind === 'product') {
    const dx = newPos.x - startPos.x;
    const dy = newPos.y - startPos.y;
    const dz = newPos.z - startPos.z;
    const len = Math.hypot(dx, dy, dz);
    const px = Math.hypot(clientX - dragState.startClientX, clientY - dragState.startClientY);
    // изделие движется фиксированно: PRODUCT_MM_PER_PX мм на пиксель мыши,
    // направление — по плоскости экрана (как у элементов); от зума не зависит
    let k = 1;
    if (len > 1e-6 && px > 0) k = (PRODUCT_MM_PER_PX * px) / len;
    store.moveProduct({ x: dx * k, y: dy * k, z: dz * k });
  } else if (kind === 'panel') {
    const p = store.panels[id];
    if (!p) return;
    const moving = { ...p, position: newPos };
    const others = Object.values(store.panels).filter((x) => x.id !== id);
    const candidate = findSnap(moving, others, {
      joints: store.joints,
      jointsByEdge: store.jointsByEdge,
    });
    // магнит: кандидат всегда считаем от сырой позиции курсора (newPos), чтобы
    // не было петли обратной связи — иначе уход курсора за порог не отлипал бы
    // панель, т.к. кандидат считался бы уже от «прилипшей» позиции
    store.movePanel(id, candidate && !candidate.error ? candidate.guestPosition : newPos);
    store.updateDragCandidate(id, candidate);
  } else {
    store.moveJoint(id, newPos);
  }
}

function onDragUp() {
  if (!dragState) return;
  const store = useScene.getState();
  const { id, kind } = dragState;
  if (kind === 'panel') {
    const candidate = store.drag?.candidate;
    if (candidate && !candidate.error) {
      store.applySnapCandidate(id, candidate);
    } else {
      if (candidate?.error) {
        store.setMessage(candidate.error);
      }
      store.endDrag(id);
    }
  } else {
    store.endDrag(id);
  }
  cleanup();
}

function onDragKey(ev: KeyboardEvent) {
  if (ev.key === 'Escape' && dragState) {
    const store = useScene.getState();
    // откат на снимок до перетаскивания — вернутся и позиции, и снятые заявки
    // на пазы; если панель ещё не двигали, откатывать нечего
    if (dragState.historyPushed) {
      store.undo();
      store.setMessage(t('msg.dragCancelled'));
    }
    store.endDrag(dragState.id);
    cleanup();
  }
}

function cleanup() {
  window.removeEventListener('pointermove', onDragMove);
  window.removeEventListener('pointerup', onDragUp);
  window.removeEventListener('keydown', onDragKey);
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  pendingMove = null;
  dragState = null;
}
