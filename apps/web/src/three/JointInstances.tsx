import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { beginDrag } from './dragController';
import { buildJointGeometries } from './jointGeometries';
import { loadJointModels } from './jointModels';
import { getAssemblyHighlight } from './assemblyHighlight';
import type { JointType } from '../engine/types';
import { JOINT_CAP } from '../engine/constants';

const JCAP = JOINT_CAP;

const JOINT_COLOR = new THREE.Color('#5f5d6b');
const JOINT_SEL = new THREE.Color('#ef7f1a');
const JOINT_HOVER = new THREE.Color('#fecc00');
// режим «Сборка»: крепеж текущего шага — жёлтый, остальные приглушены
const JOINT_STEP = new THREE.Color('#fecc00');
const JOINT_DIM = new THREE.Color('#3d3b45');

const idNum = (id: string): number => {
  const m = /(\d+)\s*$/.exec(id);
  return m ? +m[1] : 0;
};
const sortById = (a: string, b: string) => idNum(a) - idNum(b) || a.localeCompare(b);

export function JointInstances() {
  const joints = useScene((s) => s.joints);
  const selection = useScene((s) => s.selection);
  const hovered = useScene((s) => s.hovered);
  const version = useScene((s) => s.version);
  const assemblyStep = useUi((s) => (s.assemblyMode ? s.assemblyIndex : -1));
  const explodeF = useUi((s) => s.explode);

  const [models, setModels] = useState<Record<JointType, THREE.BufferGeometry | null> | null>(null);
  const tweak = useUi((s) => s.jointTweak);
  useEffect(() => {
    let alive = true;
    loadJointModels().then((m) => {
      if (alive) setModels(m);
    });
    return () => {
      alive = false;
    };
  }, [tweak]);

  const refs = useRef<Record<JointType, THREE.InstancedMesh | null>>({ L: null, T: null, X: null });
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const color = useMemo(() => new THREE.Color(), []);
  const procedural = useMemo(() => buildJointGeometries(), []);

  const geos: Record<JointType, THREE.BufferGeometry | null> = {
    L: models?.L ?? procedural.L,
    T: models?.T ?? procedural.T,
    X: models?.X ?? procedural.X,
  };

  const dirty = useRef(true);
  useLayoutEffect(() => {
    dirty.current = true;
    // selection/hovered в зависимостях: клик должен подсвечивать крепёж сразу,
    // а не после следующей мутации сцены; assembly — переключение шага подсветки
  }, [version, geos, selection, hovered, assemblyStep, explodeF]);

  const byType = useMemo(() => {
    const ids = Object.keys(joints).sort(sortById);
    const m: Record<JointType, string[]> = { L: [], T: [], X: [] };
    for (const id of ids) m[joints[id].type].push(id);
    return m;
  }, [joints]);

  useFrame(() => {
    if (!dirty.current) return;
    dirty.current = false;
    try {
      const explodeF = useUi.getState().explode;
      // тот же центр изделия из панелей (согласовано с PanelInstances)
      let jcx = 0, jcy = 0, jcz = 0;
      const allPanels = Object.values(useScene.getState().panels);
      if (explodeF > 0 && allPanels.length) {
        for (const p of allPanels) { jcx += p.position.x; jcy += p.position.y; jcz += p.position.z; }
        jcx /= allPanels.length; jcy /= allPanels.length; jcz /= allPanels.length;
      }

      for (const type of ['L', 'T', 'X'] as JointType[]) {
        const mesh = refs.current[type];
        if (!mesh) continue;
        const ids = byType[type];
        mesh.count = Math.min(ids.length, JCAP);
        for (let i = 0; i < ids.length && i < JCAP; i++) {
          const j = joints[ids[i]];
          let px = j.position.x, py = j.position.y, pz = j.position.z;
          if (explodeF > 0) {
            px = jcx + (px - jcx) * (1 + explodeF * 0.6);
            py = jcy + (py - jcy) * (1 + explodeF * 0.6);
            pz = jcz + (pz - jcz) * (1 + explodeF * 0.6);
          }
          dummy.position.set(px, py, pz);
          dummy.quaternion.set(j.rotation.x, j.rotation.y, j.rotation.z, j.rotation.w);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          const sel = selection?.type === 'joint' && selection.id === ids[i];
          const hov = hovered === ids[i];
          const af = getAssemblyHighlight();
          if (af?.active) {
            color.copy(af.jointIds.includes(ids[i]) ? JOINT_STEP : JOINT_DIM);
          } else {
            color.copy(sel ? JOINT_SEL : hov ? JOINT_HOVER : JOINT_COLOR);
          }
          mesh.setColorAt(i, color);
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.boundingSphere = null;
        mesh.boundingBox = null;
      }
    } catch (err) {
      // плохие данные не должны убивать общий цикл рендера сцены
      console.error('JointInstances:', err);
    }
  });

  return (
    <group>
      {(['L', 'T', 'X'] as JointType[]).map((type) => {
        const geo = geos[type];
        if (!geo) return null;
        return (
          <instancedMesh
            key={`${type}:${geo.uuid}`}
            ref={(el) => {
              refs.current[type] = el;
            }}
            geometry={geo}
            args={[undefined, undefined, JCAP]}
            onPointerDown={(e) => {
              const id = byType[type][e.instanceId ?? -1];
              if (id) beginDrag(e, id, 'joint');
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              const id = byType[type][e.instanceId ?? -1];
              if (id) useScene.getState().setHover(id);
            }}
            onPointerOut={() => useScene.getState().setHover(null)}
          >
            <meshStandardMaterial
              roughness={0.6}
              metalness={0.02}
              side={THREE.DoubleSide}
              emissive={new THREE.Color('#434242')}
              emissiveIntensity={1}
            />
          </instancedMesh>
        );
      })}
    </group>
  );
}
