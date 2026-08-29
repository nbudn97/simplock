import { describe, it, expect, beforeEach } from 'vitest';
import { useScene } from './sceneStore';
import { qID, v3, quatFromBasis, dot, dist, closestPointOnSeg, lerp } from '../engine/math';
import { panelEdges, panelAxes } from '../engine/panelGeometry';
import { findSnap, jointGripPoint, rotateLocal, isSeatedIn } from '../engine/snapping';
import { worldSlots } from '../engine/joints';
import { worldAabb } from '../three/dimsGeometry';
import { JOINT_DEFS } from '../engine/constants';
import type { Joint, Panel, V3 } from '../engine/types';

const ctx = () => ({ joints: useScene.getState().joints, jointsByEdge: useScene.getState().jointsByEdge });
const slotOf = (j: Joint, id: string) => worldSlots(j).find((s) => s.def.id === id)!;
/** торец панели сидит на упоре паза: точка упора лежит на линии торцевого ребра */
const seatedOn = (p: Panel, edge: number, point: V3) => {
  const eg = panelEdges(p)[edge];
  return dist(point, closestPointOnSeg(point, eg.start, eg.end));
};
/** вертикальная стенка: длина вверх (Y), ширина по Z, толщина по X */
const WALL_ROT = quatFromBasis(v3(0, 1, 0), v3(0, 0, 1), v3(1, 0, 0));

describe('sceneStore', () => {
  beforeEach(() => {
    useScene.getState().clearAll();
  });

  it('adds two panels (ids differ, positions differ)', () => {
    const s = useScene.getState();
    const id1 = s.addPanel(500, 400);
    const id2 = s.addPanel(500, 400);
    expect(id1).not.toBe(id2);
    const p1 = useScene.getState().panels[id1];
    const p2 = useScene.getState().panels[id2];
    expect(dist(p1.position, p2.position)).toBeGreaterThan(10);
  });

  it('addPanel spawns a horizontal panel lying on the grid', () => {
    const s = useScene.getState();
    const pid = s.addPanel(500, 400);
    const p = useScene.getState().panels[pid];
    const ax = panelAxes(p);
    expect(Math.abs(ax.thk.y)).toBeCloseTo(1, 6);
    expect(p.position.y).toBeCloseTo(8, 6);
  });

  it('duplicatePanel: копия тех же размеров рядом, выделение на копии, undo возвращает', () => {
    const s = useScene.getState();
    const id = s.addPanel(500, 400);
    const src = useScene.getState().panels[id];
    src.position = v3(1000, 8, 0);

    const copyId = s.duplicatePanel(id)!;
    const st = useScene.getState();
    expect(copyId).not.toBe(id);
    expect(st.selection).toEqual({ type: 'panel', id: copyId });

    const copy = st.panels[copyId];
    expect(copy.actual).toEqual(src.actual);
    expect(copy.rotation).toEqual(src.rotation);
    // сдвиг вдоль мировой ширины (Z для горизонтальной панели), не внахлёст
    expect(copy.position.x).toBeCloseTo(src.position.x, 4);
    expect(copy.position.y).toBeCloseTo(src.position.y, 4);
    expect(Math.abs(copy.position.z - src.position.z)).toBeCloseTo(src.actual.width + 40, 3);

    s.undo();
    expect(useScene.getState().panels[copyId]).toBeUndefined();
    s.redo();
    expect(useScene.getState().panels[copyId]).toBeDefined();
  });

  it('duplicatePanel: если с обеих сторон занято — уходит на сетку спавна без пересечений', () => {
    const s = useScene.getState();
    const id = s.addPanel(500, 400, v3(1000, 8, 0));
    const src = useScene.getState().panels[id];
    // соседи с обеих сторон по Z
    const left = s.addPanel(500, 400, v3(1000, 8, -(src.actual.width + 40)));
    const right = s.addPanel(500, 400, v3(1000, 8, src.actual.width + 40));
    void left;
    void right;

    const copyId = s.duplicatePanel(id)!;
    const copy = useScene.getState().panels[copyId];
    expect(dist(copy.position, src.position)).toBeGreaterThan(src.actual.width);
    // дистанция до всех существующих панелей больше половины диагонали исходника
    const minDist = Math.min(
      ...Object.values(useScene.getState().panels)
        .filter((p) => p.id !== copyId)
        .map((p) => dist(p.position, copy.position)),
    );
    expect(minDist).toBeGreaterThan(200);
  });

  it('mountJoint: крепёж, поставленный кликом, сразу занимает пазы стоящих панелей', () => {
    const s = useScene.getState();
    // стенка w1 и её продолжение w2: зазор 30 мм между торцами (стандартный ярус),
    // центр w2 = верх w1 (400) + зазор (30) + полудлина (200)
    const w1 = s.addPanel(400, 400, v3(0, 200, 0), WALL_ROT);
    const w2 = s.addPanel(400, 400, v3(0, 630, 0), WALL_ROT);

    // T на верхнем торце w1 ставится ПОСЛЕ того, как w2 уже стоит напротив паза R
    const jid = useScene.getState().mountJoint('T', w1, 1)!;
    const st = useScene.getState();
    expect(st.joints[jid].slots.L.occupiedBy?.panelId).toBe(w1);
    expect(st.joints[jid].slots.R.occupiedBy?.panelId, 'R должен заняться стоящим w2').toBe(w2);
  });

  it('mountJoint places the joint at the click point on the edge', () => {
    const s = useScene.getState();
    const pid = s.addPanel(500, 400, undefined, qID());
    const host = useScene.getState().panels[pid];
    s.mountJoint('L', pid, 0, v3(-200, -40, 20));
    const j = Object.values(useScene.getState().joints)[0];
    const grip = jointGripPoint(j, host);
    const edge = panelEdges(host)[0];
    expect(grip.x).toBeCloseTo(-200, 2);
    expect(grip.y).toBeCloseTo(edge.start.y, 2);
    expect(useScene.getState().jointsByEdge[`${pid}:e0`]).toContain(j.id);
  });

  it('+ Добавить панель: новая панель встаёт в свободный паз L перпендикулярно полке', () => {
    const s = useScene.getState();
    const shelfId = s.addPanel(500, 400);
    const shelf = useScene.getState().panels[shelfId];
    const jid = s.mountJoint('L', shelfId, 1)!;

    const wallId = s.addPanel(400, 400);
    const st = useScene.getState();
    const j = st.joints[jid];
    const wall = st.panels[wallId];
    const free = slotOf(j, 'B');

    expect(j.slots.B.occupiedBy).toEqual({ panelId: wallId, edge: 3 });
    // стенка стоит вертикально, торцом на упоре паза
    const ax = panelAxes(wall);
    expect(dot(ax.len, free.entry)).toBeCloseTo(1, 6);
    expect(Math.abs(dot(ax.thk, panelAxes(shelf).thk))).toBeCloseTo(0, 6);
    expect(seatedOn(wall, 3, free.snapPoint)).toBeCloseTo(0, 4);
    // вдоль паза панель центрируется по ребру полки, а не по крепежу
    expect(wall.position.z).toBeCloseTo(panelEdges(shelf)[1].mid.z, 4);
    expect(wall.position.y).toBeGreaterThan(shelf.position.y);
  });

  it('одна стенка занимает пазы обоих крепежей своего торца', () => {
    const s = useScene.getState();
    const shelfId = s.addPanel(500, 400);
    const e1 = panelEdges(useScene.getState().panels[shelfId])[1];
    const j1 = s.mountJoint('L', shelfId, 1, e1.start)!;
    const j2 = s.mountJoint('L', shelfId, 1, e1.end)!;

    const wallId = s.addPanel(400, 400);
    const st = useScene.getState();
    expect(st.joints[j1].slots.B.occupiedBy?.panelId).toBe(wallId);
    expect(st.joints[j2].slots.B.occupiedBy?.panelId).toBe(wallId);
    // следующая панель уже не лезет в занятый торец — уходит на противоположный
    const secondId = s.addPanel(400, 400);
    const second = useScene.getState().panels[secondId];
    expect(second.id).not.toBe(wallId);
    expect(dist(second.position, st.panels[wallId].position)).toBeGreaterThan(100);
  });

  it('+ Добавить панель: свободный паз T продолжает стенку вверх с зазором 30 мм', () => {
    const s = useScene.getState();
    const wallId = s.addPanel(400, 400, v3(0, 200, 0), WALL_ROT);
    const jid = s.mountJoint('T', wallId, 1)!;
    const nextId = s.addPanel(400, 400);

    const st = useScene.getState();
    const j = st.joints[jid];
    const wall = st.panels[wallId];
    const next = st.panels[nextId];
    expect(j.slots.R.occupiedBy?.panelId).toBe(nextId);
    const ax = panelAxes(next);
    expect(Math.abs(dot(ax.len, panelAxes(wall).len))).toBeCloseTo(1, 6);
    expect(seatedOn(next, 3, slotOf(j, 'R').snapPoint)).toBeCloseTo(0, 4);
    expect(dist(panelEdges(wall)[1].mid, panelEdges(next)[3].mid)).toBeCloseTo(30, 4);
  });

  it('перетаскивание перпендикулярной панели к торцу ставит L-крепеж', () => {
    const s = useScene.getState();
    const shelfId = s.addPanel(500, 400);
    const shelf = useScene.getState().panels[shelfId];
    const end = panelEdges(shelf)[1].start.x;
    const wallId = s.addPanel(400, 400, v3(end + 15, 225, 0), WALL_ROT);
    const wall = useScene.getState().panels[wallId];

    const cand = findSnap(wall, [shelf], ctx());
    expect(cand?.kind).toBe('newJoint');
    expect(cand?.jointType).toBe('L');
    expect(cand?.slotId).toBe('B');
    expect(cand?.guestEdge).toBe(3);

    s.applySnapCandidate(wallId, cand!);
    const st = useScene.getState();
    const j = Object.values(st.joints)[0];
    expect(j.hostEdgeKey).toBe(`${shelfId}:e1`);
    expect(j.slots.A.occupiedBy?.panelId).toBe(shelfId);
    expect(j.slots.B.occupiedBy?.panelId).toBe(wallId);
    expect(seatedOn(st.panels[wallId], 3, slotOf(j, 'B').snapPoint)).toBeCloseTo(0, 4);
  });

  it('перетаскивание соосной панели за торец ставит T-крепеж', () => {
    const s = useScene.getState();
    const aId = s.addPanel(500, 400);
    const a = useScene.getState().panels[aId];
    const bId = s.addPanel(500, 400, v3(a.position.x + 500 + 30, 8, 0));
    const b = useScene.getState().panels[bId];

    const cand = findSnap(b, [a], ctx());
    expect(cand?.kind).toBe('newJoint');
    expect(cand?.jointType).toBe('T');
    expect(cand?.slotId).toBe('R');

    s.applySnapCandidate(bId, cand!);
    const st = useScene.getState();
    const j = Object.values(st.joints)[0];
    expect(j.type).toBe('T');
    expect(j.slots.L.occupiedBy?.panelId).toBe(aId);
    expect(j.slots.R.occupiedBy?.panelId).toBe(bId);
    expect(j.slots.S.occupiedBy).toBeNull();
  });

  it('перетаскивание к уже стоящему крепежу занимает его свободный паз', () => {
    const s = useScene.getState();
    const shelfId = s.addPanel(500, 400);
    const wallId = s.addPanel(400, 400, v3(2000, 200, 0), WALL_ROT);
    const jid = s.mountJoint('L', shelfId, 1)!;
    const free = slotOf(useScene.getState().joints[jid], 'B');
    s.movePanel(wallId, v3(free.snapPoint.x, free.snapPoint.y + 205, free.snapPoint.z));
    const wall = useScene.getState().panels[wallId];

    const cand = findSnap(wall, [useScene.getState().panels[shelfId]], ctx());
    expect(cand?.kind).toBe('reuse');
    expect(cand?.jointId).toBe(jid);
    expect(cand?.slotId).toBe('B');
    s.applySnapCandidate(wallId, cand!);
    expect(useScene.getState().joints[jid].slots.B.occupiedBy?.panelId).toBe(wallId);
  });

  it('крепежи едут за панелью при перемещении', () => {
    const s = useScene.getState();
    const pid = s.addPanel(500, 400, undefined, qID());
    s.mountJoint('L', pid, 3);
    s.mountJoint('T', pid, 3);
    const before = Object.values(useScene.getState().joints).map((j) => ({ ...j.position, edgeT: j.edgeT }));

    useScene.getState().movePanel(pid, v3(120, -80, 40));
    const host = useScene.getState().panels[pid];
    const after = Object.values(useScene.getState().joints);
    expect(after.length).toBe(2);
    for (let i = 0; i < 2; i++) {
      expect(after[i].edgeT).toBe(before[i].edgeT);
      expect(after[i].position.x).not.toBe(before[i].x);
      const edge = panelEdges(host)[3];
      const grip = jointGripPoint(after[i], host);
      expect(grip.x).toBeCloseTo(edge.start.x, 6);
      expect(grip.y).toBeCloseTo(edge.start.y + (edge.end.y - edge.start.y) * (after[i].edgeT / edge.length), 6);
    }
  });

  it('re-attaches joints to the host edge on project load', () => {
    const s = useScene.getState();
    s.loadFromFile({
      version: 1,
      panels: [
        {
          id: 'p1',
          actual: { length: 500, width: 400 },
          thickness: 16,
          position: { x: -357.57, y: 199.57, z: 16.88 },
          rotation: { x: 0.5, y: 0.5, z: -0.4999999999999999, w: 0.5000000000000001 },
        },
      ],
      joints: [
        {
          id: 'j2', type: 'L', position: { x: -194, y: 215, z: 131 },
          rotation: { x: 0.7071067811865475, y: 0, z: 0, w: 0.7071067811865476 },
          plane: 'XZ', hostEdgeKey: 'p1:e3', edgeT: 33,
          slots: { A: { id: 'A', occupiedBy: { panelId: 'p1', edge: 3 } }, B: { id: 'B', occupiedBy: null } },
        },
        {
          id: 'j3', type: 'T', position: { x: -287, y: 249, z: 234 },
          rotation: { x: 0.5, y: -0.5, z: 0.5, w: 0.5 },
          plane: 'XZ', hostEdgeKey: 'p1:e3', edgeT: 98,
          slots: {
            L: { id: 'L', occupiedBy: { panelId: 'p1', edge: 3 } },
            R: { id: 'R', occupiedBy: null },
            S: { id: 'S', occupiedBy: null },
          },
        },
      ],
    } as unknown as Parameters<typeof s.loadFromFile>[0]);

    const st = useScene.getState();
    const host = st.panels['p1'];
    const edge = panelEdges(host)[3];
    // хост-паз каждого крепежа снова сидит на линии ребра
    for (const [id, t] of [['j2', 33], ['j3', 98]] as const) {
      const j = st.joints[id];
      const grip = jointGripPoint(j, host);
      expect(dist(grip, slotOf(j, JOINT_HOST[j.type]).snapPoint)).toBeCloseTo(0, 4);
      expect(dist(grip, edge.start)).toBeCloseTo(t, 4);
    }
  });

  it('dragging a joint keeps it on the host edge and updates edgeT', () => {
    const s = useScene.getState();
    const pid = s.addPanel(500, 400, undefined, qID());
    const jid = s.mountJoint('L', pid, 1)!;
    const host = useScene.getState().panels[pid];
    const j = useScene.getState().joints[jid];
    const along = jointGripPoint(j, host).y + 120;

    useScene.getState().moveJoint(jid, v3(j.position.x + 40, j.position.y + 120, j.position.z - 20));
    const moved = useScene.getState().joints[jid];
    expect(moved.edgeT).toBeCloseTo(along - panelEdges(host)[1].start.y, 6);
    expect(jointGripPoint(moved, host).y).toBeCloseTo(along, 6);
  });

  it('addPanel falls back to the spawn pattern when no free slots exist', () => {
    const s = useScene.getState();
    const id1 = s.addPanel(500, 400);
    const p1 = useScene.getState().panels[id1];
    s.mountJoint('L', id1, 1);
    for (const j of Object.values(useScene.getState().joints)) {
      j.slots.B.occupiedBy = { panelId: 'fake', edge: 1 };
    }
    const p2id = s.addPanel(500, 400);
    const p2 = useScene.getState().panels[p2id];
    expect(p2.position.x).toBeCloseTo(p1.position.x + 140, 6);
    expect(p2.position.y).toBeCloseTo(8, 6);
  });

  it('moveProduct сдвигает все панели и крепежи одинаково', () => {
    const s = useScene.getState();
    const pid = s.addPanel(500, 400);
    const pid2 = s.addPanel(400, 400);
    const jid = s.mountJoint('L', pid, 1)!;
    const st = useScene.getState();
    const bP = { ...st.panels[pid].position };
    const bP2 = { ...st.panels[pid2].position };
    const bJ = { ...st.joints[jid].position };
    const delta = { x: 120, y: -30, z: 55 };
    useScene.getState().moveProduct(delta);
    const after = useScene.getState();
    const shifted = (p: V3, b: V3) => {
      expect(p.x).toBeCloseTo(b.x + delta.x, 6);
      expect(p.y).toBeCloseTo(b.y + delta.y, 6);
      expect(p.z).toBeCloseTo(b.z + delta.z, 6);
    };
    shifted(after.panels[pid].position, bP);
    shifted(after.panels[pid2].position, bP2);
    shifted(after.joints[jid].position, bJ);
  });

  it('rotateProduct вращает изделие вокруг центра рамки, крепеж остаётся на ребре', () => {
    const s = useScene.getState();
    const pid = s.addPanel(500, 400);
    const jid = s.mountJoint('L', pid, 1)!;
    const beforeP = { ...useScene.getState().panels[pid].position };
    const beforeEdgeT = useScene.getState().joints[jid].edgeT;

    useScene.getState().rotateProduct('Z');
    const st = useScene.getState();
    const afterP = st.panels[pid].position;
    const host = st.panels[pid];
    const j = st.joints[jid];

    // одна панель → её центр и есть центр вращения, позиция панели не меняется
    expect(dist(afterP, beforeP)).toBeCloseTo(0, 5);
    // edgeT не изменился
    expect(j.edgeT).toBeCloseTo(beforeEdgeT, 6);
    // крепеж остался «надетым» на ребро e1: хост-паз снова обнимает линию ребра
    const grip = jointGripPoint(j, host);
    const hostSlot = slotOf(j, 'A').snapPoint;
    expect(dist(grip, hostSlot)).toBeCloseTo(0, 4);
    const edge = panelEdges(host)[1];
    expect(dist(grip, edge.start)).toBeCloseTo(beforeEdgeT, 4);
  });

  it('resizePanel: несвязная панель той же ориентации НЕ меняется (ресайз локальный)', () => {
    const s = useScene.getState();
    const a = s.addPanel(500, 400);
    const b = s.addPanel(500, 400);
    const beforeA = { ...useScene.getState().panels[a].position };
    useScene.getState().resizePanel(a, 700, 300);
    const st = useScene.getState();
    expect(st.panels[a].actual).toEqual({ length: 700, width: 300 });
    // b не соединена с a через крепежи — это отдельная панель, размер не меняется
    expect(st.panels[b].actual).toEqual({ length: 500, width: 400 });
    expect(dist(st.panels[a].position, beforeA)).toBeCloseTo(0, 6);
  });

  it('resizePanel: вертикальные стенки одного яруса (Y/Z) ресайзятся вместе, разных ярусов — нет', () => {
    const s = useScene.getState();
    // две стенки на одной высоте y=200 (один ярус), третья — на y=500 (другой ярус)
    const w1 = s.addPanel(400, 400, v3(0, 200, 0), WALL_ROT);
    const w2 = s.addPanel(400, 400, v3(1000, 200, 0), WALL_ROT);
    const w3 = s.addPanel(400, 400, v3(2000, 500, 0), WALL_ROT);
    useScene.getState().resizePanel(w1, 600, 300);
    const st = useScene.getState();
    expect(st.panels[w1].actual).toEqual({ length: 600, width: 300 });
    // тот же ярус → ресайзится вместе
    expect(st.panels[w2].actual).toEqual({ length: 600, width: 300 });
    // другой ярус → не трогается
    expect(st.panels[w3].actual).toEqual({ length: 400, width: 400 });
  });

  it('resizePanel: полки одной колонны (X/Z) ресайзятся вместе, в других колоннах — нет', () => {
    const s = useScene.getState();
    // три горизонтальные полки друг над другом в одной колонне X=-350 (как в горке)
    const a = s.addPanel(400, 400, v3(-350, 8, 0));
    const b = s.addPanel(400, 400, v3(-350, 438, 0));
    const c = s.addPanel(400, 400, v3(-350, 868, 0));
    // полка в другой колонне
    const other = s.addPanel(400, 400, v3(-780, 438, 0));

    useScene.getState().resizePanel(b, 500, 400);
    const st = useScene.getState();
    expect(st.panels[a].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels[b].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels[c].actual).toEqual({ length: 500, width: 400 });
    // другая колонна не трогается
    expect(st.panels[other].actual).toEqual({ length: 400, width: 400 });
  });

  it('resizePanel: вертикальные стенки одного яруса (та же высота Y) ресайзятся вместе, другие ярусы — нет', () => {
    const s = useScene.getState();
    // ярус y=223: две соседние колонны (X=-185 и X=185)
    const w1 = s.addPanel(300, 300, v3(-185, 223, 0), WALL_ROT);
    const w3 = s.addPanel(300, 300, v3(185, 223, 0), WALL_ROT);
    // другой ярус y=523, та же колонна X=-185
    const w2 = s.addPanel(300, 300, v3(-185, 523, 0), WALL_ROT);
    useScene.getState().markHistoryPoint();
    useScene.getState().resizePanel(w1, 500, 300);
    const st = useScene.getState();
    expect(st.panels[w1].actual).toEqual({ length: 500, width: 300 });
    // соседняя колонна на том же ярусе → ресайзится вместе
    expect(st.panels[w3].actual).toEqual({ length: 500, width: 300 });
    // та же колонна, другой ярус → не ресайзится
    expect(st.panels[w2].actual).toEqual({ length: 300, width: 300 });
    // откат возвращает всё в исходное состояние
    useScene.getState().undo();
    const back = useScene.getState();
    expect(back.panels[w1].actual).toEqual({ length: 300, width: 300 });
    expect(back.panels[w3].actual).toEqual({ length: 300, width: 300 });
  });

  it('resizePanel: куб — нижняя полка тянет ширину стенок и двигает их вместе с крепежом', () => {
    const s = useScene.getState();
    const shelfId = s.addPanel(300, 300);
    const jid = s.mountJoint('L', shelfId, 1)!;
    const wallId = s.addPanel(300, 300);
    const st = useScene.getState();
    const wallBefore = { ...st.panels[wallId].position };
    const wallLenBefore = st.panels[wallId].actual.length;

    useScene.getState().resizePanel(shelfId, 400, 400);
    const after = useScene.getState();
    expect(after.panels[shelfId].actual).toEqual({ length: 400, width: 400 });
    // стенка по ширине (вдоль паза) стала 400, высота не изменилась
    expect(after.panels[wallId].actual.width).toBe(400);
    expect(after.panels[wallId].actual.length).toBe(wallLenBefore);
    // торец ушёл на Δ/2 = 50 по X, стенка поехала вместе с крепежом
    expect(after.panels[wallId].position.x - wallBefore.x).toBeCloseTo(50, 1);
    // и осталась в пазу крепежа
    const j = after.joints[jid];
    const free = slotOf(j, 'B');
    expect(seatedOn(after.panels[wallId], 3, free.snapPoint)).toBeCloseTo(0, 4);
  });

  it('resizePanel: undo возвращает размеры группы', () => {
    const s = useScene.getState();
    const a = s.addPanel(500, 400);
    const b = s.addPanel(500, 400);
    s.resizePanel(a, 700, 700);
    useScene.getState().undo();
    const st = useScene.getState();
    expect(st.panels[a].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels[b].actual).toEqual({ length: 500, width: 400 });
  });

  it('resizePanel: увеличение высоты стенки тянет T-крепежи вверх и не проседает в полку', () => {
    const s = useScene.getState();
    s.loadDemo();
    const st = useScene.getState();
    // вертикальная стенка (толщина по X)
    const wallId = Object.keys(st.panels).find((id) => {
      const ax = panelAxes(st.panels[id]);
      return Math.abs(ax.thk.x) > 0.9;
    })!;
    const wall = st.panels[wallId];
    const bottomBefore = wall.position.y - wall.actual.length / 2;
    const topBefore = wall.position.y + wall.actual.length / 2;
    const tJoints = Object.values(st.joints).filter((j) => j.hostEdgeKey.startsWith(`${wallId}:`));
    const gripYBefore = tJoints.map((j) => jointGripPoint(j, wall).y);

    useScene.getState().resizePanel(wallId, 600, 400);
    const after = useScene.getState();
    const w = after.panels[wallId];
    // стенка стала выше, нижний торец остался на полу (на месте полки)
    expect(w.actual.length).toBe(600);
    expect(w.position.y - w.actual.length / 2).toBeCloseTo(bottomBefore, 2);
    expect(w.position.y + w.actual.length / 2).toBeCloseTo(topBefore + 200, 2);
    // T-крепежи остались на верхнем торце
    const gripYAfter = tJoints.map((j) => jointGripPoint(j, w).y);
    for (let i = 0; i < gripYAfter.length; i++) {
      expect(gripYAfter[i]).toBeCloseTo(gripYBefore[i] + 200, 2);
    }
  });

  it('Демо: 4 T-крепежа развёрнуты центральным пазом (S) внутрь конструкции', () => {
    const s = useScene.getState();
    s.loadDemo();
    const st = useScene.getState();

    const tJoints = Object.values(st.joints).filter((j) => j.type === 'T');
    expect(tJoints.length).toBe(4);

    // базовая полка — единственная 500×400
    const shelf = Object.values(st.panels).find((p) => p.actual.length === 500)!;
    const sdS = JOINT_DEFS.T.slots.find((x) => x.id === 'S')!;

    for (const j of tJoints) {
      const entryW = rotateLocal(j.rotation, sdS.entry);
      // «внутрь конструкции» = горизонтально, перпендикулярно плоскости стенки,
      // в сторону полки: чистая ось X без вертикальной и продольной составляющих
      expect(Math.abs(entryW.x)).toBeGreaterThan(0.99);
      expect(Math.abs(entryW.y)).toBeLessThan(0.05);
      expect(Math.abs(entryW.z)).toBeLessThan(0.05);
      // знак — в сторону центра полки
      expect(Math.sign(entryW.x)).toBe(Math.sign(shelf.position.x - j.position.x));
    }
  });

  it('resizePanel: панель-продолжение в T-крепеже не тянет высоту стенок (разный размер → не группа)', () => {
    const s = useScene.getState();
    s.loadDemo();
    s.addPanel(500, 400); // встаёт в свободный паз R T-крепежа — продолжение стенки вверх
    const st0 = useScene.getState();
    const topId = Object.keys(st0.panels).reduce((a, b) =>
      st0.panels[b].position.y > st0.panels[a].position.y ? b : a,
    );
    const wallsBefore = Object.values(st0.panels)
      .filter((p) => {
        const ax = panelAxes(p);
        return Math.abs(ax.thk.x) > 0.9 && p.position.y < 500;
      })
      .map((p) => p.actual.length);

    useScene.getState().resizePanel(topId, 700, 400);
    const after = useScene.getState();
    // верхняя панель выросла, но стенки не тронуты (они 400×400, панель 500×400)
    expect(after.panels[topId].actual.length).toBe(700);
    const wallsAfter = Object.values(after.panels)
      .filter((p) => {
        const ax = panelAxes(p);
        return Math.abs(ax.thk.x) > 0.9 && p.position.y < 500;
      })
      .map((p) => p.actual.length);
    expect(wallsAfter).toEqual(wallsBefore);
    // и верхняя панель осталась в пазах (нижний торец на месте)
    const topBefore = st0.panels[topId];
    const bottomBefore = topBefore.position.y - topBefore.actual.length / 2;
    const afterTop = after.panels[topId];
    expect(afterTop.position.y - afterTop.actual.length / 2).toBeCloseTo(bottomBefore, 2);
    // габарит по Y вырос на Δ = 200 (стенки не участвуют)
    const aabbAfter = worldAabb(after.panels)!;
    const aabbBefore = worldAabb(st0.panels)!;
    expect(aabbAfter.max.y - aabbAfter.min.y - (aabbBefore.max.y - aabbBefore.min.y)).toBeCloseTo(200, 1);
  });

  it('resizePanel: изменение ширины панели-продолжения не меняет высоту изделия', () => {
    const s = useScene.getState();
    s.loadDemo();
    s.addPanel(500, 400);
    const st0 = useScene.getState();
    const topId = Object.keys(st0.panels).reduce((a, b) =>
      st0.panels[b].position.y > st0.panels[a].position.y ? b : a,
    );
    const aabbYBefore = worldAabb(st0.panels)!.max.y - worldAabb(st0.panels)!.min.y;

    useScene.getState().resizePanel(topId, 500, 600);
    const after = useScene.getState();
    expect(after.panels[topId].actual.width).toBe(600);
    const aabbYAfter = worldAabb(after.panels)!.max.y - worldAabb(after.panels)!.min.y;
    expect(aabbYAfter).toBeCloseTo(aabbYBefore, 1);
  });

  it('демо-сцена: полка, две стенки, T-крепежи под следующий ярус', () => {
    const s = useScene.getState();
    s.loadDemo();
    const st = useScene.getState();
    expect(Object.keys(st.panels).length).toBe(3);
    const types = Object.values(st.joints).map((j) => j.type).sort();
    expect(types.filter((t) => t === 'L').length).toBe(4);
    expect(types.filter((t) => t === 'T').length).toBe(4);
    // все L заняты полностью, у T свободны верхний паз и полка
    for (const j of Object.values(st.joints)) {
      const free = Object.values(j.slots).filter((x) => !x.occupiedBy).length;
      expect(free).toBe(j.type === 'L' ? 0 : 2);
    }
  });

  it('undo возвращает сцену к состоянию до действия, redo — восстанавливает', () => {
    const s = useScene.getState();
    const id = s.addPanel(500, 400);
    expect(Object.keys(useScene.getState().panels)).toContain(id);

    useScene.getState().undo();
    expect(Object.keys(useScene.getState().panels)).not.toContain(id);
    expect(useScene.getState().selection).toBeNull();

    useScene.getState().redo();
    expect(Object.keys(useScene.getState().panels)).toContain(id);
  });

  it('undo отменяет монтаж крепежа одним шагом', () => {
    const s = useScene.getState();
    const pid = s.addPanel(500, 400);
    const jid = s.mountJoint('L', pid, 1)!;
    expect(useScene.getState().joints[jid]).toBeDefined();

    useScene.getState().undo();
    expect(useScene.getState().joints[jid]).toBeUndefined();
    // панель на месте — откатился именно монтаж
    expect(useScene.getState().panels[pid]).toBeDefined();
  });

  it('flipJoint разворачивает свободный паз вниз', () => {
    const s = useScene.getState();
    const pid = s.addPanel(500, 400);
    const jid = s.mountJoint('L', pid, 1)!;
    const before = slotOf(useScene.getState().joints[jid], 'B').entry;
    expect(dot(before, v3(0, 1, 0))).toBeCloseTo(1, 6);

    useScene.getState().flipJoint(jid);
    const after = slotOf(useScene.getState().joints[jid], 'B').entry;
    expect(dot(after, v3(0, 1, 0))).toBeCloseTo(-1, 6);
  });

  it('flipJoint туда-обратно возвращает исходную ориентацию (и для крепежа, созданного с flip=-1)', () => {
    const s = useScene.getState();
    const pid = s.addPanel(500, 400);
    const jid = s.mountJoint('L', pid, 1)!;
    const rot0 = useScene.getState().joints[jid].rotation;
    const pos0 = useScene.getState().joints[jid].position;
    // первый разворот: flip 1 → -1 (паз вниз)
    useScene.getState().flipJoint(jid);
    const rot1 = useScene.getState().joints[jid].rotation;
    expect(rot1).not.toEqual(rot0);
    // второй разворот: -1 → 1 — крепёж, «уже развёрнутый», переключается обратно
    useScene.getState().flipJoint(jid);
    const rot2 = useScene.getState().joints[jid].rotation;
    expect(rot2.x).toBeCloseTo(rot0.x, 8);
    expect(rot2.y).toBeCloseTo(rot0.y, 8);
    expect(rot2.z).toBeCloseTo(rot0.z, 8);
    expect(rot2.w).toBeCloseTo(rot0.w, 8);
    const pos2 = useScene.getState().joints[jid].position;
    expect(dist(pos2, pos0)).toBeLessThan(1e-6);
  });

  it('flipJoint отклоняется, пока в пазах есть гости', () => {
    const s = useScene.getState();
    const shelfId = s.addPanel(500, 400);
    const jid = s.mountJoint('L', shelfId, 1)!;
    const wallId = s.addPanel(400, 400);
    expect(useScene.getState().joints[jid].slots.B.occupiedBy?.panelId).toBe(wallId);

    const rotBefore = useScene.getState().joints[jid].rotation;
    useScene.getState().flipJoint(jid);
    expect(useScene.getState().joints[jid].rotation).toEqual(rotBefore);
  });

  it('resizePanelFrom: якорный угол неподвижен, размеры обновлены, undo — единый откат', () => {
    const s = useScene.getState();
    const id = s.addPanel(500, 400);
    const st = useScene.getState();
    const p = st.panels[id];
    const ax = panelAxes(p);
    const cornerBefore = {
      x: p.position.x + ax.len.x * 250 + ax.wid.x * 200,
      y: p.position.y + ax.len.y * 250 + ax.wid.y * 200,
      z: p.position.z + ax.len.z * 250 + ax.wid.z * 200,
    };
    const pastLen = st.past.length;
    useScene.getState().markHistoryPoint();
    useScene.getState().resizePanelFrom(id, 700, 600, { sx: 1, sy: 1 });
    const after = useScene.getState();
    expect(after.panels[id].actual).toEqual({ length: 700, width: 600 });
    const ax2 = panelAxes(after.panels[id]);
    const cornerAfter = {
      x: after.panels[id].position.x + ax2.len.x * 350 + ax2.wid.x * 300,
      y: after.panels[id].position.y + ax2.len.y * 350 + ax2.wid.y * 300,
      z: after.panels[id].position.z + ax2.len.z * 350 + ax2.wid.z * 300,
    };
    expect(dist(cornerBefore, cornerAfter)).toBeLessThan(1e-3);

    // вся операция — одна запись отката (история капится на 50): undo возвращает и размеры, и позицию
    const expectedPast = pastLen >= 50 ? 50 : pastLen + 1;
    expect(after.past.length).toBe(expectedPast);
    after.undo();
    const back = useScene.getState().panels[id];
    expect(back.actual).toEqual({ length: 500, width: 400 });
    expect(dist(back.position, p.position)).toBeLessThan(1e-3);
  });

  it('resizePanelFrom: гости в пазах остаются посаженными (скольжение вдоль паза допустимо)', () => {
    const s = useScene.getState();
    s.loadDemo();
    const st = useScene.getState();
    const shelfId = Object.keys(st.panels).find((id) => st.panels[id].actual.length === 500)!;
    // якорь в дальнем углу — полка растёт в ширину
    useScene.getState().markHistoryPoint();
    useScene.getState().resizePanelFrom(shelfId, 500, 600, { sx: -1, sy: -1 });
    const after = useScene.getState();
    expect(after.panels[shelfId].actual.width).toBe(600);

    const walls = Object.values(after.panels).filter((q) => q.id !== shelfId);
    expect(walls.length).toBe(2);
    for (const w of walls) {
      // стенка всё ещё сидит в пазу крепежа полки (позиционный критерий движка)
      const j = Object.values(after.joints).find(
        (jj) =>
          jj.hostEdgeKey.startsWith(`${shelfId}:`) &&
          Object.values(jj.slots).some((sl) => sl.occupiedBy?.panelId === w.id),
      )!;
      const slot = Object.values(j.slots).find((sl) => sl.occupiedBy?.panelId === w.id)!;
      expect(isSeatedIn(j, slot.id, w)).toBe(true);
    }
    // откат возвращает всё изделие в исходное состояние
    after.undo();
    const back = useScene.getState();
    expect(back.panels[shelfId].actual).toEqual({ length: 500, width: 400 });
    expect(Object.values(back.panels).filter((q) => q.id !== shelfId).length).toBe(2);
  });

  it('Общее правило ресайза: крепёж держит отступ от ближайшего края (edgeT 50/350 → 50/450)', () => {
    const s = useScene.getState();
    const pid = s.addPanel(400, 400);
    const p = useScene.getState().panels[pid];
    const eg = panelEdges(p)[1]; // торцевое ребро вдоль wid (Z), длина = ширина 400
    const j1 = s.mountJoint('L', pid, 1, lerp(eg.start, eg.end, 50 / 400))!;
    const j2 = s.mountJoint('L', pid, 1, lerp(eg.start, eg.end, 350 / 400))!;
    const st = useScene.getState();
    expect(st.joints[j1].edgeT).toBeCloseTo(50, 3);
    expect(st.joints[j2].edgeT).toBeCloseTo(350, 3);

    useScene.getState().resizePanel(pid, 400, 500);
    const after = useScene.getState();
    // крепёж в первой половине ребра — отступ от начала сохранён
    expect(after.joints[j1].edgeT).toBeCloseTo(50, 3);
    // крепёж во второй половине — отступ от КОНЦА сохранён: 450 = 500 - 50
    expect(after.joints[j2].edgeT).toBeCloseTo(450, 3);
    // в мировой геометрии оба крепежа в 50 мм от своих торцов
    const eg2 = panelEdges(after.panels[pid])[1];
    for (const jid of [j1, j2]) {
      const grip = jointGripPoint(after.joints[jid], after.panels[pid]);
      const dStart = dist(grip, eg2.start);
      const dEnd = dist(grip, eg2.end);
      expect(Math.min(dStart, dEnd)).toBeCloseTo(50, 2);
    }
  });

  it('resizePanelFrom: вся колонна полок растёт синхронно в сторону ручки (левый край ровный)', () => {
    const s = useScene.getState();
    const a = s.addPanel(500, 400);
    const b = s.addPanel(500, 400);
    const pa = useScene.getState().panels[a];
    // ставим обе полки в одну колонну (разные ярусы, общий X/Z)
    useScene.getState().movePanel(b, v3(pa.position.x, pa.position.y + 320, pa.position.z));
    const st = useScene.getState();
    const leftBefore = pa.position.x - 250;
    const dxBefore = st.panels[b].position.x - st.panels[a].position.x;

    useScene.getState().markHistoryPoint();
    useScene.getState().resizePanelFrom(a, 700, 400, { sx: -1, sy: 1 });
    const after = useScene.getState();
    expect(after.panels[a].actual.length).toBe(700);
    // вся колонна получила новый размер
    expect(after.panels[b].actual.length).toBe(700);
    // якорь слева: левые края обеих полок на месте, колонна ровная
    expect(after.panels[a].position.x - 350).toBeCloseTo(leftBefore, 3);
    expect(after.panels[b].position.x - 350).toBeCloseTo(leftBefore, 3);
    // относительное положение полок не изменилось (сдвиг группы единый)
    expect(after.panels[b].position.x - after.panels[a].position.x).toBeCloseTo(dxBefore, 3);
  });

  it('resizePanelFrom: вертикальная стенка растёт вверх — нижний торец держит нижний упор', () => {
    const s = useScene.getState();
    s.loadDemo();
    const st = useScene.getState();
    // вертикальная стенка демо (толщина по X, стоит на полке в L-пазу)
    const wallId = Object.keys(st.panels).find((id) => {
      const ax = panelAxes(st.panels[id]);
      return Math.abs(ax.thk.x) > 0.9;
    })!;
    const wall = st.panels[wallId];
    const bottomBefore = wall.position.y - wall.actual.length / 2;
    const shelfId = Object.keys(st.panels).find((id) => st.panels[id].actual.length === 500)!;
    const shelf = st.panels[shelfId];
    const j = Object.values(st.joints).find(
      (jj) =>
        jj.hostEdgeKey.startsWith(`${shelfId}:`) &&
        Object.values(jj.slots).some((sl) => sl.occupiedBy?.panelId === wallId),
    )!;
    const slot = Object.values(j.slots).find((sl) => sl.occupiedBy?.panelId === wallId)!;
    expect(isSeatedIn(j, slot.id, wall)).toBe(true);

    // ручка верхнего торца (len +Y), якорь — низ
    useScene.getState().markHistoryPoint();
    useScene.getState().resizePanelFrom(wallId, 500, 400, { sx: -1, sy: 1 });
    const after = useScene.getState();
    const w = after.panels[wallId];
    expect(w.actual.length).toBe(500);
    // нижний торец остался на упоре полки — не «уехал за» нижние крепежи
    expect(w.position.y - w.actual.length / 2).toBeCloseTo(bottomBefore, 2);
    expect(isSeatedIn(after.joints[j.id], slot.id, w)).toBe(true);
    // откат возвращает стенку на исходное место
    after.undo();
    const back = useScene.getState();
    expect(back.panels[wallId].actual.length).toBe(400);
  });

  it('resizePanelFrom: при изменении ширины вся связанная конструкция едет за ручкой — разъезда нет', () => {
    const s = useScene.getState();
    s.loadDemo();
    const st = useScene.getState();
    const shelfId = Object.keys(st.panels).find((id) => st.panels[id].actual.length === 500)!;
    const walls = Object.values(st.panels).filter((q) => q.id !== shelfId);
    const shelfZ0 = st.panels[shelfId].position.z;
    const wallsZ0 = walls.map((w) => w.position.z);

    // ширина 400→500, якорь sy=-1 (фиксируется сторона -Z): полка растёт в +Z
    useScene.getState().markHistoryPoint();
    useScene.getState().resizePanelFrom(shelfId, 500, 500, { sx: -1, sy: -1 });
    const after = useScene.getState();
    expect(after.panels[shelfId].actual.width).toBe(500);
    const shelfDz = after.panels[shelfId].position.z - shelfZ0;
    expect(shelfDz).toBeCloseTo(50, 2);
    // стены (компонента связности) едут на ту же дельту — колонны не разъезжаются
    for (const w of walls) {
      expect(after.panels[w.id].position.z - wallsZ0[walls.indexOf(w)]).toBeCloseTo(shelfDz, 2);
    }
    // стены остались в пазах полки
    for (const w of walls) {
      const j = Object.values(after.joints).find(
        (jj) =>
          jj.hostEdgeKey.startsWith(`${shelfId}:`) &&
          Object.values(jj.slots).some((sl) => sl.occupiedBy?.panelId === w.id),
      )!;
      const slot = Object.values(j.slots).find((sl) => sl.occupiedBy?.panelId === w.id)!;
      expect(isSeatedIn(j, slot.id, after.panels[w.id])).toBe(true);
    }
  });
});

const JOINT_HOST: Record<string, string> = { L: 'A', T: 'L', X: 'PX' };

/** ошибка привязки хост-паза крепежа к ребру панели-хозяина */
function hostGripOnEdge(j: Joint): number {
  const hostId = j.hostEdgeKey.split(':')[0];
  const host = useScene.getState().panels[hostId];
  if (!host) return Infinity;
  const grip = jointGripPoint(j, host);
  const def = JOINT_DEFS[j.type];
  const hostSlot = def.slots.find((s) => s.id === def.hostSlotId)!;
  const snap = rotateLocal(j.rotation, hostSlot.snapPoint);
  return dist(grip, { x: j.position.x + snap.x, y: j.position.y + snap.y, z: j.position.z + snap.z });
}
