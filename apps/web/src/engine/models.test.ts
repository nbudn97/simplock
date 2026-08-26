import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { useScene } from '../store/sceneStore';
import { panelAxes, panelEdges } from './panelGeometry';
import { rotateV, sub, dot } from './math';
import { JOINT_DEFS } from './constants';
import type { Panel, V3 } from './types';

// --- минимальный парсер .glb (только POSITION + indices) ---
function glbPoints(name: string): V3[] {
  const path = ['public/models', 'apps/web/public/models', '../public/models'].map((d) => `${d}/${name}.glb`).find(existsSync)!;
  const buf = readFileSync(path);
  const total = buf.readUInt32LE(8);
  let off = 12;
  let json: any = null;
  let bin: Buffer | null = null;
  while (off < total) {
    const cLen = buf.readUInt32LE(off);
    const cType = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + cLen);
    if (cType === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(data));
    else if (cType === 0x004e4942) bin = data;
    off += 8 + cLen + ((4 - (cLen % 4)) % 4);
  }
  const out: V3[] = [];
  const nodeMatrix = (nd: any): number[] => {
    if (nd.matrix) return nd.matrix.slice();
    const t = nd.translation ?? [0, 0, 0];
    const [x, y, z, w] = nd.rotation ?? [0, 0, 0, 1];
    const s = nd.scale ?? [1, 1, 1];
    return [
      (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
      2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
      2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
      t[0], t[1], t[2], 1,
    ];
  };
  const mul = (a: number[], b: number[]) => {
    const o = new Array(16).fill(0);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
    return o;
  };
  const walk = (ni: number, parent: number[]) => {
    const nd = json.nodes[ni];
    const m = mul(parent, nodeMatrix(nd));
    if (nd.mesh !== undefined) {
      for (const prim of json.meshes[nd.mesh].primitives) {
        const acc = json.accessors[prim.attributes.POSITION];
        const bv = json.bufferViews[acc.bufferView];
        const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
        for (let i = 0; i < acc.count; i++) {
          const o = base + i * (bv.byteStride ?? 12);
          const v = [bin!.readFloatLE(o), bin!.readFloatLE(o + 4), bin!.readFloatLE(o + 8)];
          out.push({
            x: (m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12]) * 1000,
            y: (m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13]) * 1000,
            z: (m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]) * -1000, // нормализация как в jointModels.ts
          });
        }
      }
    }
    for (const c of nd.children ?? []) walk(c, m);
  };
  for (const n of json.scenes[json.scene ?? 0].nodes) walk(n, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  return out;
}

function deepestPenetration(p: Panel, pts: V3[]): number {
  const ax = panelAxes(p);
  const half = [p.actual.length / 2, p.actual.width / 2, p.thickness / 2];
  let worst = 0;
  for (const q of pts) {
    const d = sub(q, p.position);
    const inside = [dot(d, ax.len), dot(d, ax.wid), dot(d, ax.thk)].map((c, i) => half[i] - Math.abs(c));
    const pen = Math.min(...inside);
    if (pen > worst) worst = pen;
  }
  return worst;
}

describe('модели .glb сходятся с пазами движка', () => {
  const bboxOf = (pts: V3[]) =>
    pts.reduce(
      (a, q) => ({
        min: { x: Math.min(a.min.x, q.x), y: Math.min(a.min.y, q.y), z: Math.min(a.min.z, q.z) },
        max: { x: Math.max(a.max.x, q.x), y: Math.max(a.max.y, q.y), z: Math.max(a.max.z, q.z) },
      }),
      { min: { x: 1e9, y: 1e9, z: 1e9 }, max: { x: -1e9, y: -1e9, z: -1e9 } },
    );

  for (const [type, guests] of [['L', 1], ['T', 2], ['X', 3]] as const) {
    it(`${type}: панели сидят в пазах, тело крепежа их не режет`, () => {
      useScene.getState().clearAll();
      const s = useScene.getState();
      const hostId = s.addPanel(500, 400);
      const jid = s.mountJoint(type, hostId, 1)!;
      const ids = [hostId];
      for (let i = 0; i < guests; i++) ids.push(s.addPanel(400, 400));

      const st = useScene.getState();
      const j = st.joints[jid];
      const world = glbPoints(type).map((q) => {
        const r = rotateV(j.rotation, q);
        return { x: r.x + j.position.x, y: r.y + j.position.y, z: r.z + j.position.z };
      });
      const bb = bboxOf(world);

      // все пазы крепежа заняты — панели встали в них при «+ Добавить панель»
      expect(Object.values(j.slots).filter((sl) => !sl.occupiedBy).length).toBe(0);

      for (const id of ids) {
        const p = st.panels[id];
        // тело крепежа не заходит внутрь панели (пазы там, где панель)
        expect(deepestPenetration(p, world)).toBeLessThan(1);
        // а торец панели — внутри габарита крепежа
        const occupied = Object.values(j.slots).find((sl) => sl.occupiedBy?.panelId === id)!;
        const e = panelEdges(p)[occupied.occupiedBy!.edge];
        expect(e.mid.x).toBeGreaterThan(bb.min.x - 1);
        expect(e.mid.x).toBeLessThan(bb.max.x + 1);
        expect(e.mid.y).toBeGreaterThan(bb.min.y - 1);
        expect(e.mid.y).toBeLessThan(bb.max.y + 1);
      }

      const size = JOINT_DEFS[type].size;
      expect(bb.max.x - bb.min.x + (bb.max.y - bb.min.y)).toBeCloseTo(size[0] + size[1], 0);
    });
  }
});
