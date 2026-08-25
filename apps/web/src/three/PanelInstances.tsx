import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { beginDrag, isDragging } from './dragController';
import { setPlaceHover } from './placeHoverState';
import { getAssemblyHighlight } from './assemblyHighlight';
import { nearestEdge } from '../engine/panelGeometry';
import { PANEL_CAP } from '../engine/constants';
import { woodTexture } from './woodTexture';

const CAP = PANEL_CAP;

// базовый цвет панели — белый: текстура дуба видна как есть;
// выбор/hover — тёплые фирменные тона, умноженные на текстуру
const WOOD = new THREE.Color('#ffffff');
const WOOD_SEL = new THREE.Color('#ef7f1a');
const WOOD_HOVER = new THREE.Color('#ffe3c4');
// режим «Сборка»: детали текущего шага — жёлтые, остальная сцена приглушена
const STEP_PANEL = new THREE.Color('#fecc00');
const DIM_PANEL = new THREE.Color('#8d8899');

/** p2 < p10 (по числовому суффиксу) */
const idNum = (id: string): number => {
  const m = /(\d+)\s*$/.exec(id);
  return m ? +m[1] : 0;
};
const sortById = (a: string, b: string) => idNum(a) - idNum(b) || a.localeCompare(b);

export function PanelInstances() {
  const panels = useScene((s) => s.panels);
  const selection = useScene((s) => s.selection);
  const hovered = useScene((s) => s.hovered);
  const version = useScene((s) => s.version);
  const assemblyStep = useUi((s) => (s.assemblyMode ? s.assemblyIndex : -1));
  const explodeF = useUi((s) => s.explode);

  const meshRef = useRef<THREE.InstancedMesh>(null!);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const color = useMemo(() => new THREE.Color(), []);
  const map = useMemo(() => woodTexture(), []);

  const ids = useMemo(() => Object.keys(panels).sort(sortById), [panels]);
  const panelsArr = ids.map((id) => panels[id]);

  const dirty = useRef(true);

  useLayoutEffect(() => {
    dirty.current = true;
    // масштаб волокон: текстура «накрывает» ~400×400 мм плоскости панели
    const lens = ids.map((id) => panels[id].actual.length);
    const wids = ids.map((id) => panels[id].actual.width);
    const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 400);
    const rx = Math.max(0.5, Math.round(avg(lens) / 400));
    const ry = Math.max(0.5, Math.round(avg(wids) / 400));
    map.repeat.set(rx, ry);
    // selection/hovered в зависимостях: клик должен подсвечивать панель сразу,
    // а не после следующей мутации сцены; assembly — переключение шага подсветки
  }, [version, ids, panels, map, selection, hovered, assemblyStep, explodeF]);

  useFrame(() => {
    if (!dirty.current) return;
    dirty.current = false;
    try {
      const mesh = meshRef.current;
      if (!mesh) return;

      const explodeF = useUi.getState().explode;
      // центр изделия для взрыв-схемы (вычисляется один раз за кадр)
      let cx = 0, cy = 0, cz = 0;
      if (explodeF > 0 && ids.length) {
        for (const p of panelsArr) { cx += p.position.x; cy += p.position.y; cz += p.position.z; }
        cx /= ids.length; cy /= ids.length; cz /= ids.length;
      }

      mesh.count = Math.min(ids.length, CAP);

      for (let i = 0; i < ids.length && i < CAP; i++) {
        const p = panelsArr[i];
        let px = p.position.x, py = p.position.y, pz = p.position.z;
        if (explodeF > 0) {
          // пропорциональный разлёт: чем дальше панель от центра, тем больше сдвиг
          px = cx + (px - cx) * (1 + explodeF * 0.6);
          py = cy + (py - cy) * (1 + explodeF * 0.6);
          pz = cz + (pz - cz) * (1 + explodeF * 0.6);
        }
        dummy.position.set(px, py, pz);
        dummy.quaternion.set(p.rotation.x, p.rotation.y, p.rotation.z, p.rotation.w);
        dummy.scale.set(p.actual.length, p.actual.width, p.thickness);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);

        const sel = selection?.type === 'panel' && selection.id === ids[i];
        const hov = hovered === ids[i];
        const af = getAssemblyHighlight();
        if (af?.active) {
          color.copy(af.panelIds.includes(ids[i]) ? STEP_PANEL : DIM_PANEL);
        } else {
          color.copy(sel ? WOOD_SEL : hov ? WOOD_HOVER : WOOD);
        }
        mesh.setColorAt(i, color);
      }

      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.boundingSphere = null;
      mesh.boundingBox = null;
    } catch (err) {
      // плохие данные не должны убивать общий цикл рендера сцены
      console.error('PanelInstances:', err);
    }
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, CAP]}
      castShadow
      receiveShadow
      onPointerDown={(e) => {
        const id = ids[e.instanceId ?? -1];
        if (id) beginDrag(e, id, 'panel');
      }}
      onPointerMove={(e) => {
        // в режиме установки крепежа двигаем призрак превью за курсором
        const ui = useUi.getState();
        if (!ui.placeMode || ui.productMode || isDragging()) return;
        const id = ids[e.instanceId ?? -1];
        const p = id ? panels[id] : null;
        if (!p) return;
        const eg = nearestEdge(p, e.point);
        setPlaceHover({
          panelId: p.id,
          edge: eg.index,
          point: { x: e.point.x, y: e.point.y, z: e.point.z },
        });
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        const id = ids[e.instanceId ?? -1];
        if (id) useScene.getState().setHover(id);
      }}
      onPointerOut={() => {
        useScene.getState().setHover(null);
        setPlaceHover(null);
      }}
    >
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial map={map} roughness={0.65} metalness={0.03} />
    </instancedMesh>
  );
}
