import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function box(sx: number, sy: number, sz: number, cx: number, cy: number, cz: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.translate(cx, cy, cz);
  return g;
}

const Z = 12.5;
const D = 25;

/**
 * Заглушка на случай, если .glb не загрузился: те же габариты и те же пазы,
 * что в JOINT_DEFS, только из коробок (профиль в XY, выдавливание 25 мм по Z).
 */
export function buildJointGeometries(): Record<'L' | 'T' | 'X', THREE.BufferGeometry> {
  // 66×66: паз x∈[8,24] (упор y=35) и паз y∈[42,58] (упор x=31)
  const L = mergeGeometries([
    box(8, 66, D, 4, 33, Z),
    box(66, 8, D, 33, 62, Z),
    box(42, 42, D, 45, 21, Z),
    box(31, 16, D, 15.5, 50, Z),
    box(16, 7, D, 16, 38.5, Z),
  ]);

  // 64×100: соосные пазы x∈[8,24] (упоры y=35 и y=65) + полка y∈[42,58] (упор x=31)
  const T = mergeGeometries([
    box(8, 100, D, 4, 50, Z),
    box(40, 35, D, 44, 17.5, Z),
    box(40, 35, D, 44, 82.5, Z),
    box(7, 30, D, 27.5, 50, Z),
    box(40, 7, D, 44, 38.5, Z),
    box(40, 7, D, 44, 61.5, Z),
  ]);

  // 96×96: крест, пазы 40..56 по обеим осям, упоры на 33
  const X = mergeGeometries([
    box(30, 30, D, 48, 48, Z),
    box(33, 33, D, 16.5, 16.5, Z),
    box(33, 33, D, 79.5, 16.5, Z),
    box(33, 33, D, 16.5, 79.5, Z),
    box(33, 33, D, 79.5, 79.5, Z),
  ]);

  return { L: L!, T: T!, X: X! };
}
