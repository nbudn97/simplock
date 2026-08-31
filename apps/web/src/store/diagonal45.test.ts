import { describe, it, expect, beforeEach } from 'vitest';
import { useScene, setSuppressAutoInsert } from './sceneStore';
import { v3, quatFromBasis, quatDot, dot, dist, norm, add, mulS } from '../engine/math';
import { panelEdges, panelAxes } from '../engine/panelGeometry';
import { findSnap, seatInSlot, isSeatedIn, jointGripPoint, currentFlip } from '../engine/snapping';
import { worldSlots } from '../engine/joints';
import { JOINT_DEFS } from '../engine/constants';
import type { Joint } from '../engine/types';

const S = Math.SQRT1_2;

/** диагональная стенка (в плане 45°): длина вверх, толщина диагональна */
const WALL45 = quatFromBasis(v3(0, 1, 0), v3(S, 0, S), v3(S, 0, -S));
/** диагональная полка (в плане 45°): толщина вверх, кромки диагональны */
const SHELF45 = quatFromBasis(v3(S, 0, -S), v3(-S, 0, -S), v3(0, 1, 0));

const ctx = () => ({ joints: useScene.getState().joints, jointsByEdge: useScene.getState().jointsByEdge });
const slotOf = (j: Joint, id: string) => worldSlots(j).find((s) => s.def.id === id)!;
const freeSlot = (j: Joint) => worldSlots(j).find((s) => s.def.id !== JOINT_DEFS[j.type].hostSlotId)!;

/** повернуть панель на заданный поворот (тесты работают с чистой геометрией) */
function rotatePanelInStore(pid: string, q: { x: number; y: number; z: number; w: number }) {
  const st = useScene.getState();
  useScene.setState({
    panels: { ...st.panels, [pid]: { ...st.panels[pid], rotation: q } },
  });
}

describe('диагональ 45°: крепёж и посадка панелей', () => {
  beforeEach(() => {
    useScene.getState().clearAll();
  });

  it('mount на диагональное ребро: хост-паз идёт вдоль ребра', () => {
    const s = useScene.getState();
    const pid = s.addPanel(400, 400);
    rotatePanelInStore(pid, WALL45);
    useScene.setState({
      panels: { ...useScene.getState().panels, [pid]: { ...useScene.getState().panels[pid], position: v3(0, 200, 0) } },
    });
    const jid = s.mountJoint('L', pid, 1)!;
    const j = useScene.getState().joints[jid];
    const host = useScene.getState().panels[pid];
    const edge = panelEdges(host)[1];
    const hostSlot = slotOf(j, JOINT_DEFS.L.hostSlotId);
    expect(Math.abs(dot(norm(hostSlot.run), norm(edge.axis)))).toBeCloseTo(1, 4);
  });

  it('диагональный гость садится в диагональный паз (reuse)', () => {
    const s = useScene.getState();
    const pid = s.addPanel(400, 400);
    rotatePanelInStore(pid, WALL45);
    useScene.setState({
      panels: { ...useScene.getState().panels, [pid]: { ...useScene.getState().panels[pid], position: v3(0, 200, 0) } },
    });
    const jid = s.mountJoint('L', pid, 1)!;
    const j = useScene.getState().joints[jid];
    const free = freeSlot(j);
    const pose = seatInSlot(j, free.def.id, 400, null)!;
    // гость на входе паза (его торец у открытия) — снап «доедет» до упора;
    // ориентация гостя — та, что даёт паз (диагональная)
    const near = add(pose.position, mulS(free.entry, free.def.depth));

    // гость добавляется БЕЗ авто-вставки в свободный паз (паз должен остаться свободным для reuse)
    setSuppressAutoInsert(true);
    const gid = s.addPanel(400, 400);
    setSuppressAutoInsert(false);
    useScene.setState({
      panels: {
        ...useScene.getState().panels,
        [gid]: { ...useScene.getState().panels[gid], rotation: pose.rotation, position: near },
      },
    });
    const cand = findSnap(useScene.getState().panels[gid], [useScene.getState().panels[pid]], ctx());
    expect(cand?.kind).toBe('reuse');
    expect(cand?.jointId).toBe(jid);
  });

  it('прямой гость не садится в диагональный паз', () => {
    const s = useScene.getState();
    const pid = s.addPanel(400, 400);
    rotatePanelInStore(pid, WALL45);
    useScene.setState({
      panels: { ...useScene.getState().panels, [pid]: { ...useScene.getState().panels[pid], position: v3(0, 200, 0) } },
    });
    const jid = s.mountJoint('L', pid, 1)!;
    const j = useScene.getState().joints[jid];
    const free = freeSlot(j);
    const pose = seatInSlot(j, free.def.id, 400, null)!;
    const near = add(pose.position, mulS(free.entry, free.def.depth));

    // гость — обычная панель без поворота (кардинальные оси), без авто-вставки в паз
    setSuppressAutoInsert(true);
    const gid = s.addPanel(400, 400);
    setSuppressAutoInsert(false);
    useScene.setState({
      panels: { ...useScene.getState().panels, [gid]: { ...useScene.getState().panels[gid], position: near } },
    });
    const cand = findSnap(useScene.getState().panels[gid], [useScene.getState().panels[pid]], ctx());
    expect(cand).toBeNull();
  });

  it('новый T-крепёж между соосными диагональными панелями', () => {
    const s = useScene.getState();
    const hId = s.addPanel(400, 400);
    rotatePanelInStore(hId, SHELF45);
    useScene.setState({
      panels: { ...useScene.getState().panels, [hId]: { ...useScene.getState().panels[hId], position: v3(0, 8, 0) } },
    });
    const gId = s.addPanel(400, 400);
    const h = useScene.getState().panels[hId];
    // гость продолжает хост в линию: смещение вдоль ДЛИНЫ + зазор (как осевой T-тест)
    const near = add(h.position, mulS(panelAxes(h).len, 400 + 30));
    rotatePanelInStore(gId, SHELF45);
    useScene.setState({
      panels: { ...useScene.getState().panels, [gId]: { ...useScene.getState().panels[gId], position: near } },
    });
    const cand = findSnap(useScene.getState().panels[gId], [h], { joints: {}, jointsByEdge: {} });
    expect(cand?.kind).toBe('newJoint');
    expect(cand?.jointType).toBe('T');
  });

  it('«+ Добавить панель» входит в диагональный паз с диагональной ориентацией', () => {
    const s = useScene.getState();
    const pid = s.addPanel(400, 400);
    rotatePanelInStore(pid, WALL45);
    useScene.setState({
      panels: { ...useScene.getState().panels, [pid]: { ...useScene.getState().panels[pid], position: v3(0, 200, 0) } },
    });
    const jid = s.mountJoint('L', pid, 1)!;
    const gid = s.addPanel(400, 400);
    const st = useScene.getState();
    const slotB = st.joints[jid].slots[JOINT_DEFS.L.slots.find((x) => x.id !== 'A')!.id];
    expect(slotB?.occupiedBy?.panelId).toBe(gid);
    expect(isSeatedIn(st.joints[jid], slotB!.id, st.panels[gid])).toBe(true);
    // новая панель легла диагонально: её кромки диагональны в плане
    const ax = panelAxes(st.panels[gid]);
    expect(Math.abs(ax.wid.x)).toBeGreaterThan(0.5);
  });
});

describe('поворот панели/изделия под 45°: крепёж следует за панелью', () => {
  beforeEach(() => {
    useScene.getState().clearAll();
  });

  /** полка + L на ребре e1 + стенка в свободном пазу B */
  function build(): { shelf: string; wall: string; lj: string; slotB: string } {
    const s = useScene.getState();
    const shelf = s.addPanel(500, 400);
    const lj = s.mountJoint('L', shelf, 1)!;
    const wall = s.addPanel(400, 400);
    const slotB = Object.values(JOINT_DEFS.L.slots).find((x) => x.id !== 'A')!.id;
    expect(useScene.getState().joints[lj].slots[slotB].occupiedBy?.panelId).toBe(wall);
    return { shelf, wall, lj, slotB };
  }

  it('rotatePanel 45°: крепёж и гость поворачиваются вместе, посадка сохранена', () => {
    const { shelf, wall, lj, slotB } = build();
    useScene.getState().rotatePanel(shelf, 'Z', 45);
    const st = useScene.getState();
    const j = st.joints[lj];
    expect(j).toBeDefined();
    expect(j.slots[slotB].occupiedBy?.panelId).toBe(wall);
    expect(isSeatedIn(j, slotB, st.panels[wall])).toBe(true);
    // хост-паз снова обнимает ребро полки
    const grip = jointGripPoint(j, st.panels[shelf]);
    const hostSlot = slotOf(j, 'A').snapPoint;
    expect(dist(grip, hostSlot)).toBeCloseTo(0, 4);
    // полка действительно повернулась: её длина ушла в диагональ плана
    expect(Math.abs(panelAxes(st.panels[shelf]).len.x)).toBeGreaterThan(0.5);
  });

  it('rotatePanel 45°: посадка в крепеже другой панели освобождается', () => {
    const { wall, lj, slotB } = build();
    // поворот вокруг Y уводит ребро стенки из паза (wid уходит в диагональ плана)
    useScene.getState().rotatePanel(wall, 'Y', 45);
    const st = useScene.getState();
    // крепёж остался на полке, но паз, где сидела стенка, освобождён
    expect(st.joints[lj]).toBeDefined();
    expect(st.joints[lj].slots[slotB].occupiedBy).toBeNull();
  });

  it('rotatePanel 180° вокруг Z: панель разворачивается в пазу, посадка сохраняется', () => {
    const { wall, lj, slotB } = build();
    useScene.getState().rotatePanel(wall, 'Z', 180);
    const st = useScene.getState();
    expect(st.joints[lj].slots[slotB].occupiedBy?.panelId).toBe(wall);
    expect(isSeatedIn(st.joints[lj], slotB, st.panels[wall])).toBe(true);
  });

  it('rotatePanel 90°: крепёж следует за панелью (единообразно с 45°)', () => {
    const { shelf, wall, lj, slotB } = build();
    useScene.getState().rotatePanel(shelf, 'Z', 90);
    const st = useScene.getState();
    expect(st.joints[lj]).toBeDefined();
    expect(st.joints[lj].slots[slotB].occupiedBy?.panelId).toBe(wall);
    expect(isSeatedIn(st.joints[lj], slotB, st.panels[wall])).toBe(true);
  });

  it('rotateProduct 45°: посадки сохранены, крепёж на ребре', () => {
    const { shelf, wall, lj, slotB } = build();
    useScene.getState().rotateProduct('Z', 45);
    const st = useScene.getState();
    expect(st.joints[lj].slots[slotB].occupiedBy?.panelId).toBe(wall);
    expect(isSeatedIn(st.joints[lj], slotB, st.panels[wall])).toBe(true);
    const grip = jointGripPoint(st.joints[lj], st.panels[shelf]);
    const hostSlot = slotOf(st.joints[lj], 'A').snapPoint;
    expect(dist(grip, hostSlot)).toBeCloseTo(0, 4);
  });
});

describe('flipJoint на диагональных рёбрах (45°)', () => {
  beforeEach(() => {
    useScene.getState().clearAll();
  });

  /** диагональная стенка с крепежом на ребре e1; возвращает панель, крепёж и реальные векторы ребра */
  function mountOnDiag(type: 'L' | 'T'): { host: string; jid: string } {
    const s = useScene.getState();
    const host = s.addPanel(400, 400);
    rotatePanelInStore(host, WALL45);
    useScene.setState({
      panels: { ...useScene.getState().panels, [host]: { ...useScene.getState().panels[host], position: v3(0, 200, 0) } },
    });
    const jid = s.mountJoint(type, host, 1)!;
    return { host, jid };
  }

  function edgeVectors(pid: string, edge: number) {
    const qg = panelEdges(useScene.getState().panels[pid])[edge];
    return { u: qg.axis, slideQ: qg.slideDir };
  }

  it('L: flip переключает сторону относительно диагонали, пазы остаются вдоль ребра', () => {
    const { host, jid } = mountOnDiag('L');
    const { u, slideQ } = edgeVectors(host, 1);
    const j0 = useScene.getState().joints[jid];
    const before = currentFlip(j0, u, slideQ);

    useScene.getState().flipJoint(jid);
    const j1 = useScene.getState().joints[jid];
    // сторона переключилась
    expect(currentFlip(j1, u, slideQ)).toBe(before === 1 ? -1 : 1);
    // свободный паз по-прежнему идёт вдоль диагонального ребра (не кардинальной оси)
    const free = worldSlots(j1).find((w) => w.def.id !== JOINT_DEFS.L.hostSlotId)!;
    expect(Math.abs(dot(norm(free.run), norm(u)))).toBeCloseTo(1, 4);
    // хост-паз обнимает ребро
    const hostSlot = worldSlots(j1).find((w) => w.def.id === JOINT_DEFS.L.hostSlotId)!;
    expect(Math.abs(dot(norm(hostSlot.run), norm(u)))).toBeCloseTo(1, 4);

    // повторный flip — возврат к исходному повороту
    useScene.getState().flipJoint(jid);
    const j2 = useScene.getState().joints[jid];
    expect(Math.abs(quatDot(j2.rotation, j0.rotation))).toBeCloseTo(1, 6);
  });

  it('T: flip на 45°-ребре переключает перпендикулярный паз, round-trip возвращает', () => {
    const { host, jid } = mountOnDiag('T');
    const { u, slideQ } = edgeVectors(host, 1);
    const j0 = useScene.getState().joints[jid];
    const before = currentFlip(j0, u, slideQ);

    useScene.getState().flipJoint(jid);
    const j1 = useScene.getState().joints[jid];
    expect(currentFlip(j1, u, slideQ)).toBe(before === 1 ? -1 : 1);
    // перпендикулярный паз S смотрит вдоль диагонального ребра
    const sSlot = worldSlots(j1).find((w) => w.def.id === 'S')!;
    expect(Math.abs(dot(norm(sSlot.run), norm(u)))).toBeCloseTo(1, 4);
    // соосная пара L/R при флипе не двигается (entry не меняется)
    const lRun = worldSlots(j1).find((w) => w.def.id === 'L')!;
    const lRunBefore = worldSlots(j0).find((w) => w.def.id === 'L')!;
    expect(Math.abs(dot(norm(lRun.run), norm(lRunBefore.run)))).toBeCloseTo(1, 6);

    useScene.getState().flipJoint(jid);
    const j2 = useScene.getState().joints[jid];
    expect(Math.abs(quatDot(j2.rotation, j0.rotation))).toBeCloseTo(1, 6);
  });
});