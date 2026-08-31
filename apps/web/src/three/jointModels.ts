import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { JOINT_DEFS } from '../engine/constants';
import { useUi } from '../store/uiStore';
import type { JointType } from '../engine/types';

let cached: Record<JointType, THREE.BufferGeometry | null> | null = null;
let cachedKey = '';

/**
 * Модель уже лежит в кадре движка: профиль в XY (мм после ×1000),
 * выдавливание по Z в [−25, 0] — остаётся перевернуть Z в [0, 25].
 * Ручная калибровка (DebugTweaks) сверху, по умолчанию нулевая.
 */
function normalizationFor(type: JointType): THREE.Matrix4 {
  const tweak = useUi.getState().jointTweak[type];
  const DEG = Math.PI / 180;
  return new THREE.Matrix4()
    .multiply(new THREE.Matrix4().makeTranslation(tweak.ox, tweak.oy, tweak.oz))
    .multiply(new THREE.Matrix4().makeRotationZ(tweak.rz * DEG))
    .multiply(new THREE.Matrix4().makeRotationY(tweak.ry * DEG))
    .multiply(new THREE.Matrix4().makeRotationX(tweak.rx * DEG))
    .multiply(new THREE.Matrix4().makeScale(1000, 1000, -1000));
}

async function loadOne(type: JointType): Promise<THREE.BufferGeometry | null> {
  try {
    // BASE_URL = '/' локально и '/simplock/' на GitHub Pages (pages.yml): без него
    // модели на демо ищутся в корне домена и 404 → крепежи падают на заглушки
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${type}.glb`);
    gltf.scene.updateMatrixWorld(true);
    const geos: THREE.BufferGeometry[] = [];
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry) {
        const g = mesh.geometry.clone();
        g.applyMatrix4(mesh.matrixWorld);
        geos.push(g);
      }
    });
    if (!geos.length) return null;
    const merged = mergeGeometries(geos);
    if (!merged) return null;
    merged.applyMatrix4(normalizationFor(type));
    const index = merged.index;
    if (index) {
      const a = index.array as Uint16Array | Uint32Array;
      for (let i = 0; i + 2 < a.length; i += 3) {
        const t = a[i + 1];
        a[i + 1] = a[i + 2];
        a[i + 2] = t;
      }
      index.needsUpdate = true;
    }
    merged.computeVertexNormals();
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    return merged;
  } catch {
    return null;
  }
}

export async function loadJointModels(): Promise<Record<JointType, THREE.BufferGeometry | null>> {
  const key = JSON.stringify(useUi.getState().jointTweak);
  if (cached && key === cachedKey) return cached;
  cached = null;
  const [L, T, X] = await Promise.all([loadOne('L'), loadOne('T'), loadOne('X')]);
  cached = { L, T, X };
  cachedKey = key;
  return cached;
}
