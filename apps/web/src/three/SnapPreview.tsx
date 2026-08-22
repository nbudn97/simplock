import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { useScene } from '../store/sceneStore';
import { buildJointGeometries } from './jointGeometries';
import { loadJointModels } from './jointModels';
import type { JointType } from '../engine/types';

export function SnapPreview() {
  const drag = useScene((s) => s.drag);
  const panels = useScene((s) => s.panels);
  const joints = useScene((s) => s.joints);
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

  const cand = drag?.candidate;
  const panel = drag ? panels[drag.panelId] : null;
  if (!panel) return null;

  let ghostType: JointType | null = null;
  let ghostPos: THREE.Vector3 | null = null;
  let ghostQuat: THREE.Quaternion | null = null;
  let ghostPanelPos = panel.position;

  if (cand && !cand.error) {
    ghostType = cand.jointType;
    if (cand.kind === 'newJoint' && cand.newJoint) {
      ghostPos = new THREE.Vector3(
        cand.newJoint.position.x,
        cand.newJoint.position.y,
        cand.newJoint.position.z,
      );
      ghostQuat = new THREE.Quaternion(
        cand.newJoint.rotation.x,
        cand.newJoint.rotation.y,
        cand.newJoint.rotation.z,
        cand.newJoint.rotation.w,
      );
    } else if (cand.jointId && joints[cand.jointId]) {
      const j = joints[cand.jointId];
      ghostPos = new THREE.Vector3(j.position.x, j.position.y, j.position.z);
      ghostQuat = new THREE.Quaternion(j.rotation.x, j.rotation.y, j.rotation.z, j.rotation.w);
    }
    ghostPanelPos = cand.guestPosition;
  }

  const ghostGeo = ghostType ? (models?.[ghostType] ?? procedural[ghostType]) : null;

  return (
    <group>
      {ghostType && ghostPos && ghostQuat && ghostGeo && (
        <mesh geometry={ghostGeo} position={ghostPos} quaternion={ghostQuat}>
          <meshBasicMaterial color="#ef7f1a" transparent opacity={0.55} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      )}
      <mesh
        position={[ghostPanelPos.x, ghostPanelPos.y, ghostPanelPos.z]}
        quaternion={new THREE.Quaternion(panel.rotation.x, panel.rotation.y, panel.rotation.z, panel.rotation.w)}
        scale={[panel.actual.length, panel.actual.width, panel.thickness]}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial
          color={cand && !cand.error ? '#ef7f1a' : '#b54a3b'}
          transparent
          opacity={0.35}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}
