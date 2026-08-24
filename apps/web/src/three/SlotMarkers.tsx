import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { collectSlotMarkers } from './collectSlotMarkers';
import { JOINT_CAP } from '../engine/constants';

const CAP = JOINT_CAP * 4;

const FREE = new THREE.Color('#5b8c3e');
const OCCUPIED = new THREE.Color('#434242');

/** маркеры не участвуют в рейкасте — не должны перехватывать клики по сцене */
const noRaycast = () => null;

/**
 * Конусы состояния пазов у всех крепежей: зелёные — свободный паз «сюда можно
 * вставить панель», мелкие тёмные — занятый. Ориентированы по входу паза.
 * Пересборка по dirty-флагу (как у экзенсеров), рейкаст выключен.
 */
export function SlotMarkers() {
  const slotsVisible = useUi((s) => s.slotsVisible);
  const joints = useScene((s) => s.joints);
  const version = useScene((s) => s.version);

  const freeRef = useRef<THREE.InstancedMesh>(null!);
  const occRef = useRef<THREE.InstancedMesh>(null!);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const dir = useMemo(() => new THREE.Vector3(), []);

  const dirty = useRef(true);
  useLayoutEffect(() => {
    dirty.current = true;
  }, [version, joints, slotsVisible]);

  useFrame(() => {
    if (!dirty.current) return;
    dirty.current = false;
    try {
      const freeMesh = freeRef.current;
      const occMesh = occRef.current;
      if (!freeMesh || !occMesh) return;

      const show = useUi.getState().slotsVisible;
      const { free, occupied } = collectSlotMarkers(useScene.getState().joints);

      const apply = (mesh: THREE.InstancedMesh, list: typeof free, color: THREE.Color, scale: number) => {
        mesh.count = show ? Math.min(list.length, CAP) : 0;
        for (let i = 0; i < mesh.count; i++) {
          const m = list[i];
          dummy.position.set(m.pos.x, m.pos.y, m.pos.z);
          dir.set(m.dir.x, m.dir.y, m.dir.z);
          dummy.quaternion.setFromUnitVectors(up, dir.normalize());
          dummy.scale.setScalar(scale);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          mesh.setColorAt(i, color);
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      };

      apply(freeMesh, free, FREE, 1);
      apply(occMesh, occupied, OCCUPIED, 0.6);
    } catch (err) {
      console.error('SlotMarkers:', err);
    }
  });

  return (
    <group visible={slotsVisible}>
      <instancedMesh ref={freeRef} args={[undefined, undefined, CAP]} raycast={noRaycast} renderOrder={10}>
        <coneGeometry args={[7, 16, 4]} />
        <meshStandardMaterial color="#ffffff" roughness={0.5} emissive="#2f4d20" emissiveIntensity={0.6} />
      </instancedMesh>
      <instancedMesh ref={occRef} args={[undefined, undefined, CAP]} raycast={noRaycast} renderOrder={10}>
        <coneGeometry args={[5, 10, 4]} />
        <meshStandardMaterial color="#ffffff" roughness={0.6} />
      </instancedMesh>
    </group>
  );
}
