import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import type { Joint, JointType } from '../engine/types';
import { mountJointOnEdge } from '../engine/snapping';
import { worldSlots } from '../engine/joints';
import { edgeKey } from '../engine/panelGeometry';
import { JOINT_DEFS } from '../engine/constants';
import { buildJointGeometries } from './jointGeometries';
import { loadJointModels } from './jointModels';
import { getPlaceHover, setPlaceHover } from './placeHoverState';

/** у X-крепежа максимум 4 паза */
const MAX_SLOTS = 4;
const FREE_COLOR = new THREE.Color('#fecc00');
const HOST_COLOR = new THREE.Color('#434242');
const BODY_OK = new THREE.Color('#ef7f1a');
const BODY_ERR = new THREE.Color('#b54a3b');
const UP_Y = new THREE.Vector3(0, 1, 0);

/**
 * Призрак крепежа при наведении в режиме установки (каталог L/T/X):
 * тело на ближайшем к курсору ребре + конусы-маркеры свободных пазов,
 * показывающие, куда войдёт панель. Поза считается тем же чистым
 * mountJointOnEdge, что и при реальном клике — расхождение исключено.
 *
 * Видимостью группы управляет ТОЛЬКО useFrame, причём скрытие выполняется
 * до любых ранних выходов — иначе после клика призрак «застывает» поверх
 * только что поставленного крепежа.
 */
export function PlacePreview() {
  const placeMode = useUi((s) => s.placeMode);
  const camera = useThree((s) => s.camera);
  const procedural = useMemo(() => buildJointGeometries(), []);
  const [models, setModels] = useState<Record<JointType, THREE.BufferGeometry | null> | null>(null);

  useEffect(() => {
    let alive = true;
    loadJointModels().then((m) => {
      if (alive) setModels(m);
    });
    return () => {
      alive = false;
    };
  }, []);

  // выход из режима установки — призрак и состояние наведения сбрасываются
  useEffect(() => {
    setPlaceHover(null);
    return () => setPlaceHover(null);
  }, [placeMode]);

  const groupRef = useRef<THREE.Group>(null!);
  const bodyRef = useRef<THREE.Mesh>(null!);
  const bodyMatRef = useRef<THREE.MeshBasicMaterial>(null!);
  const markerRefs = useRef<(THREE.Mesh | null)[]>([]);
  const markerMats = useMemo(
    () =>
      Array.from(
        { length: MAX_SLOTS },
        () =>
          new THREE.MeshBasicMaterial({
            color: '#fecc00',
            transparent: true,
            opacity: 0.95,
            depthWrite: false,
          }),
      ),
    [],
  );
  const coneGeo = useMemo(() => new THREE.ConeGeometry(9, 22, 12), []);
  const lastKey = useRef('');
  const dirTmp = useMemo(() => new THREE.Vector3(), []);

  const ghostGeo = placeMode ? (models?.[placeMode] ?? procedural[placeMode]) : null;

  useFrame(() => {
    const g = groupRef.current;
    if (!g) return;
    try {
      updatePreview(g);
    } catch (err) {
      // ошибка превью не должна убивать общий цикл рендера сцены
      console.error('PlacePreview:', err);
      g.visible = false;
    }
  });

  function updatePreview(g: THREE.Group) {
    // скрытие — раньше любых ранних выходов
    if (!placeMode) {
      g.visible = false;
      lastKey.current = '';
      return;
    }
    const hov = getPlaceHover();
    if (!hov) {
      g.visible = false;
      return;
    }
    // ключ включает позицию камеры: при орбите разворот пазов может измениться
    const key = `${hov.panelId}:${hov.edge}:${hov.point.x.toFixed(1)},${hov.point.y.toFixed(1)},${hov.point.z.toFixed(1)}:${camera.position.x.toFixed(0)},${camera.position.y.toFixed(0)},${camera.position.z.toFixed(0)}`;
    if (key === lastKey.current) return;
    lastKey.current = key;

    const s = useScene.getState();
    const host = s.panels[hov.panelId];
    if (!host) {
      g.visible = false;
      return;
    }

    const hint = {
      viewFrom: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
      panels: Object.values(s.panels),
    };
    let conflict = false;
    let attempt = mountJointOnEdge(placeMode, host, hov.edge, { joints: s.joints, jointsByEdge: s.jointsByEdge }, hov.point, hint);
    if ('error' in attempt) {
      // места нет из-за соседей по ребру — показываем красную позу «как если бы место было»
      conflict = true;
      const ek = edgeKey(hov.panelId, hov.edge as 0 | 1 | 2 | 3);
      attempt = mountJointOnEdge(
        placeMode,
        host,
        hov.edge,
        { joints: s.joints, jointsByEdge: { ...s.jointsByEdge, [ek]: [] } },
        hov.point,
        hint,
      );
    }
    if ('error' in attempt) {
      g.visible = false;
      return;
    }
    const pose = attempt.joint;
    const body = bodyRef.current;
    const bodyMat = bodyMatRef.current;

    g.visible = true;
    if (body && bodyMat) {
      bodyMat.color.copy(conflict ? BODY_ERR : BODY_OK);
      body.position.set(pose.position.x, pose.position.y, pose.position.z);
      body.quaternion.set(pose.rotation.x, pose.rotation.y, pose.rotation.z, pose.rotation.w);
    }

    const tmp: Joint = {
      id: 'preview',
      type: placeMode,
      position: pose.position,
      rotation: pose.rotation,
      plane: pose.plane,
      hostEdgeKey: pose.hostEdgeKey,
      slots: {},
      edgeT: pose.edgeT,
    };
    const slots = worldSlots(tmp);
    const hostSlotId = JOINT_DEFS[placeMode].hostSlotId;
    for (let i = 0; i < MAX_SLOTS; i++) {
      const mk = markerRefs.current[i];
      if (!mk) continue;
      const ws = slots[i];
      if (!ws) {
        mk.visible = false;
        continue;
      }
      mk.visible = true;
      const e = ws.entry;
      // конус основанием у торца паза, остриё — наружу вдоль entry
      mk.position.set(ws.snapPoint.x + e.x * 11, ws.snapPoint.y + e.y * 11, ws.snapPoint.z + e.z * 11);
      dirTmp.set(e.x, e.y, e.z);
      mk.quaternion.setFromUnitVectors(UP_Y, dirTmp);
      markerMats[i].color.copy(ws.def.id === hostSlotId ? HOST_COLOR : FREE_COLOR);
    }
  }

  if (!placeMode) return null;

  return (
    <group ref={groupRef} visible={false}>
      <mesh geometry={ghostGeo ?? undefined} ref={bodyRef}>
        <meshBasicMaterial
          ref={bodyMatRef}
          color="#ef7f1a"
          opacity={0.55}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      {markerMats.map((m, i) => (
        <mesh
          key={i}
          geometry={coneGeo}
          material={m}
          visible={false}
          ref={(el) => {
            markerRefs.current[i] = el;
          }}
        />
      ))}
    </group>
  );
}
