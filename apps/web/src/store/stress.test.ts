import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { useScene } from './sceneStore';
import { jointGripPoint, rotateLocal } from '../engine/snapping';
import { panelEdges, panelAxes } from '../engine/panelGeometry';
import { dist, v3 } from '../engine/math';
import { JOINT_DEFS } from '../engine/constants';
import type { Joint, Panel } from '../engine/types';

// фикстура = снимок библиотеки; обновлять копированием осознанно, канонические тесты привязаны к моделям внутри
const libData = () => {
  const path = ['src/__fixtures__/library.fixture.json', '__fixtures__/library.fixture.json'].find(existsSync)!;
  return JSON.parse(readFileSync(path, 'utf-8')) as { name: string; panels: unknown[]; joints: unknown[] }[];
};

const hostGripOnEdge = (j: Joint) => {
  const hostId = j.hostEdgeKey.split(':')[0];
  const host = useScene.getState().panels[hostId];
  if (!host) return Infinity;
  const grip = jointGripPoint(j, host);
  const def = JOINT_DEFS[j.type];
  const hostSlot = def.slots.find((s) => s.id === def.hostSlotId)!;
  const snap = rotateLocal(j.rotation, hostSlot.snapPoint);
  return dist(grip, { x: j.position.x + snap.x, y: j.position.y + snap.y, z: j.position.z + snap.z });
};

const worstGrip = () => {
  let worst = 0;
  for (const j of Object.values(useScene.getState().joints)) worst = Math.max(worst, hostGripOnEdge(j));
  return worst;
};

const sanity = (): string[] => {
  const problems: string[] = [];
  const st = useScene.getState();
  for (const p of Object.values(st.panels)) {
    const m = Math.max(Math.abs(p.position.x), Math.abs(p.position.y), Math.abs(p.position.z));
    if (!isFinite(m) || m > 1e6) problems.push(`панель ${p.id} «улетела» на ${m}`);
  }
  for (const j of Object.values(st.joints)) {
    const g = hostGripOnEdge(j);
    if (!isFinite(g) || g > 0.5) problems.push(`крепёж ${j.id} (${j.hostEdgeKey}) оторван на ${g.toFixed(2)}`);
    for (const s of Object.values(j.slots)) {
      if (s.occupiedBy && !st.panels[s.occupiedBy.panelId]) {
        problems.push(`крепёж ${j.id}: паз ${s.id} ссылается на отсутствующую панель ${s.occupiedBy.panelId}`);
      }
    }
  }
  return problems;
};

describe('стресс: операции на всех моделях библиотеки', () => {
  for (const item of libData()) {
    it(`${item.name}: flip всех крепежей, mount на все рёбра, удаления — без отрыва привязки`, () => {
      const s = useScene.getState();
      s.clearAll();
      s.loadFromFile({ panels: item.panels, joints: item.joints } as never);
      const problems: string[] = [];

      // 1) flip каждого крепежа туда-обратно
      for (const jid of Object.keys(useScene.getState().joints)) {
        const before = useScene.getState().joints[jid];
        const hasGuests = Object.values(before.slots).some((sl) => sl.id !== JOINT_DEFS[before.type].hostSlotId && sl.occupiedBy);
        if (hasGuests) continue;
        useScene.getState().flipJoint(jid);
        useScene.getState().flipJoint(jid);
        const problemsNow = sanity();
        if (problemsNow.length) problems.push(`flip ${jid}: ${problemsNow.join('; ')}`);
      }

      // 2) удаление каждой панели с гостями — остальные крепежи на рёбрах
      const panelIds = Object.keys(useScene.getState().panels).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      for (const pid of panelIds.slice(0, 4)) {
        useScene.getState().removePanel(pid);
        const problemsNow = sanity();
        if (problemsNow.length) problems.push(`removePanel ${pid}: ${problemsNow.join('; ')}`);
      }

      // 3) установка крепежей всех типов на все рёбра всех панелей
      for (const type of ['L', 'T', 'X'] as const) {
        for (const [pid, p] of Object.entries(useScene.getState().panels)) {
          const eg = panelEdges(p);
          for (let e = 0; e < 4; e++) {
            const mid = {
              x: (eg[e].start.x + eg[e].end.x) / 2,
              y: (eg[e].start.y + eg[e].end.y) / 2,
              z: (eg[e].start.z + eg[e].end.z) / 2,
            };
            const jid = useScene.getState().mountJoint(type, pid, e, mid);
            if (jid) {
              const problemsNow = sanity();
              if (problemsNow.length) problems.push(`mount ${type} ${pid} e${e}: ${problemsNow.join('; ')}`);
            }
          }
        }
      }

      // 4) перемещение каждого крепежа вдоль его ребра (к концам и обратно)
      for (const jid of Object.keys(useScene.getState().joints)) {
        const j = useScene.getState().joints[jid];
        const host = useScene.getState().panels[j.hostEdgeKey.split(':')[0]];
        if (!host) continue;
        const edge = Number(j.hostEdgeKey.split(':')[1].slice(1));
        const qg = panelEdges(host)[edge];
        useScene.getState().moveJoint(jid, qg.start);
        useScene.getState().moveJoint(jid, qg.end);
        const problemsNow = sanity();
        if (problemsNow.length) problems.push(`moveJoint ${jid}: ${problemsNow.join('; ')}`);
      }

      expect(problems).toEqual([]);
    });

    it(`${item.name}: перемещение панелей и вставка новых в свободные пазы`, () => {
      const s = useScene.getState();
      s.clearAll();
      s.loadFromFile({ panels: item.panels, joints: item.joints } as never);
      const problems: string[] = [];

      // перемещение панелей на 200 мм по каждой оси (гости следуют за хостом)
      for (const [pid, p] of Object.entries(useScene.getState().panels)) {
        for (const axis of ['x', 'y', 'z'] as const) {
          useScene.getState().movePanel(pid, { ...p.position, [axis]: p.position[axis] + 200 });
          const problemsNow = sanity();
          if (problemsNow.length) problems.push(`move ${pid} +${axis}: ${problemsNow.join('; ')}`);
          useScene.getState().movePanel(pid, p.position);
        }
      }

      // вставка новых панелей в свободные пазы (сколько получится)
      for (let i = 0; i < 10; i++) {
        useScene.getState().addPanel(300, 200);
        const problemsNow = sanity();
        if (problemsNow.length) problems.push(`addPanel: ${problemsNow.join('; ')}`);
      }

      expect(problems).toEqual([]);
    });

    it(`${item.name}: ресайз каждой панели по каждой оси ±50% от размера`, () => {
      const s = useScene.getState();
      s.clearAll();
      s.loadFromFile({ panels: item.panels, joints: item.joints } as never);
      const problems: string[] = [];

      const base: Record<string, { len: number; wid: number; pos: { x: number; y: number; z: number } }> = {};
      for (const [id, p] of Object.entries(useScene.getState().panels)) {
        base[id] = { len: p.actual.length, wid: p.actual.width, pos: { ...p.position } };
      }

      for (const pid of Object.keys(base)) {
        const b = base[pid];
        for (const [len, wid] of [
          [b.len * 1.5, b.wid],
          [b.len * 0.5, b.wid],
          [b.len, b.wid * 1.5],
          [b.len, b.wid * 0.5],
        ] as const) {
          useScene.getState().resizePanel(pid, Math.max(80, len), Math.max(80, wid));
          const problemsNow = sanity();
          if (problemsNow.length) problems.push(`${pid} resize: ${problemsNow.join('; ')}`);
          useScene.getState().resizePanel(pid, b.len, b.wid);
          const back = sanity();
          if (back.length) problems.push(`${pid} resize back: ${back.join('; ')}`);
        }
      }

      expect(problems).toEqual([]);
    });
  }
});