import * as THREE from 'three';
import type { Panel } from '../engine/types';
import { panelAxes } from '../engine/panelGeometry';

/** Габаритная рамка изделия в мировых координатах и проекции её размеров на экран (ЕСКД). */

export interface DimSpec {
  key: string;
  label: string;
  line: [number, number, number, number];
  ext: [number, number, number, number][];
  /** точки-якоря на ребре рамки (откуда начинаются выносные линии) */
  anchors: [number, number][];
  tx: number;
  ty: number;
  rot: number;
}

export interface Aabb {
  min: THREE.Vector3;
  max: THREE.Vector3;
}

const OFFSET = 38;
const OVERRUN = 10;
const TEXT_GAP = 5;

const AXES: { key: string; dir: [number, number, number] }[] = [
  { key: 'X', dir: [1, 0, 0] },
  { key: 'Y', dir: [0, 1, 0] },
  { key: 'Z', dir: [0, 0, 1] },
];

const CORNERS: [number, number, number][] = [
  [-1, -1, -1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1],
  [1, 1, -1], [1, -1, 1], [-1, 1, 1], [1, 1, 1],
];

const AX_INDEX: Record<string, 0 | 1 | 2> = { X: 0, Y: 1, Z: 2 };

export function worldAabb(panels: Record<string, Panel>): Aabb | null {
  const ids = Object.keys(panels);
  if (!ids.length) return null;
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (const id of ids) {
    const p = panels[id];
    const ax = panelAxes(p);
    const hl = p.actual.length / 2;
    const hw = p.actual.width / 2;
    const ht = p.thickness / 2;
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        for (const sz of [-1, 1]) {
          const c = new THREE.Vector3(
            p.position.x + ax.len.x * sx * hl + ax.wid.x * sy * hw + ax.thk.x * sz * ht,
            p.position.y + ax.len.y * sx * hl + ax.wid.y * sy * hw + ax.thk.y * sz * ht,
            p.position.z + ax.len.z * sx * hl + ax.wid.z * sy * hw + ax.thk.z * sz * ht,
          );
          min.min(c);
          max.max(c);
        }
  }
  return { min, max };
}

export function buildDimSpecs(
  box: Aabb,
  camera: THREE.Camera,
  width: number,
  height: number,
): DimSpec[] {
  const proj = (v: THREE.Vector3) => {
    const p = v.clone().project(camera);
    return new THREE.Vector2((p.x * 0.5 + 0.5) * width, (-p.y * 0.5 + 0.5) * height);
  };

  const { min, max } = box;
  const minV = [min.x, min.y, min.z];
  const maxV = [max.x, max.y, max.z];
  const worldCorners: THREE.Vector3[] = CORNERS.map(([sx, sy, sz]) =>
    new THREE.Vector3(sx < 0 ? min.x : max.x, sy < 0 ? min.y : max.y, sz < 0 ? min.z : max.z),
  );
  const screenCorners = worldCorners.map(proj);

  const center = new THREE.Vector2();
  for (const c of screenCorners) center.add(c);
  center.multiplyScalar(1 / screenCorners.length);

  const centerW = new THREE.Vector3((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);
  const span = (axis: typeof AXES[number]): number => maxV[AX_INDEX[axis.key]] - minV[AX_INDEX[axis.key]];

  const specs: DimSpec[] = [];

  for (const axis of AXES) {
    const ax = AX_INDEX[axis.key];
    const s0 = proj(centerW);
    const s1 = proj(centerW.clone().add(new THREE.Vector3(...axis.dir)));
    const dir = s1.sub(s0);
    if (dir.length() < 1e-3) continue;
    const n = dir.clone().normalize();
    const perp = new THREE.Vector2(-n.y, n.x);

    // ребро рамки, параллельное оси (координата по оси от min до max, остальные две фиксированы),
    // самое внешнее в направлении perp — к нему и «цепляем» размер
    const mk = (amin: boolean, o1: number, o2: number): THREE.Vector3 => {
      const c = [0, 0, 0];
      const others = [0, 1, 2].filter((i) => i !== ax);
      c[ax] = amin ? minV[ax] : maxV[ax];
      c[others[0]] = o1 < 0 ? minV[others[0]] : maxV[others[0]];
      c[others[1]] = o2 < 0 ? minV[others[1]] : maxV[others[1]];
      return new THREE.Vector3(c[0], c[1], c[2]);
    };

    let bestScore = -Infinity;
    let cMinP: THREE.Vector2 | null = null;
    let cMaxP: THREE.Vector2 | null = null;
    for (const o1 of [-1, 1])
      for (const o2 of [-1, 1]) {
        const pA = proj(mk(true, o1, o2));
        const pB = proj(mk(false, o1, o2));
        const mid = pA.clone().add(pB).multiplyScalar(0.5);
        const score = perp.dot(mid.clone().sub(center));
        if (score > bestScore) {
          bestScore = score;
          cMinP = pA;
          cMaxP = pB;
        }
      }
    if (!cMinP || !cMaxP) continue;
    if (bestScore < 0) perp.multiplyScalar(-1);

    const off = perp.clone().multiplyScalar(OFFSET);
    const eMin = cMinP.clone().add(off);
    const eMax = cMaxP.clone().add(off);
    const extMin = eMin.clone().add(perp.clone().multiplyScalar(OVERRUN));
    const extMax = eMax.clone().add(perp.clone().multiplyScalar(OVERRUN));

    const tmid = eMin.clone().add(eMax).multiplyScalar(0.5).add(perp.clone().multiplyScalar(TEXT_GAP));
    let rot = (Math.atan2(n.y, n.x) * 180) / Math.PI;
    if (rot > 90 || rot < -90) rot += 180;

    specs.push({
      key: axis.key,
      label: String(Math.round(span(axis))),
      line: [eMin.x, eMin.y, eMax.x, eMax.y],
      ext: [
        [cMinP.x, cMinP.y, extMin.x, extMin.y],
        [cMaxP.x, cMaxP.y, extMax.x, extMax.y],
      ],
      anchors: [
        [cMinP.x, cMinP.y],
        [cMaxP.x, cMaxP.y],
      ],
      tx: tmid.x,
      ty: tmid.y,
      rot,
    });
  }

  return specs;
}
