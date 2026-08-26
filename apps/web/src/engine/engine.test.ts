import { describe, it, expect } from 'vitest';
import { qID, v3, quatFromAxisAngle, rotateV, quantize, dot, dist, isParallel } from './math';
import { makeJoint, slotNormal, worldSlots } from './joints';
import { mountJointOnEdge, basisForHost, currentFlip } from './snapping';
import { nearestEdge, panelEdges, panelAxes, edgeKey } from './panelGeometry';
import { JOINT_DEFS } from './constants';
import { panelHidden, visibleDims } from './dimensions';
import type { Joint, JointType, Panel, V3 } from './types';

let counter = 1;
const panel = (length: number, width: number, position = v3(0, 8, 0), rotation = qID()): Panel => ({
  id: `p${counter++}`,
  actual: { length, width },
  thickness: 16,
  position,
  rotation,
});

/** горизонтальная полка: длина по X, ширина (глубина) по Z, толщина по Y */
const shelf = (length = 500, width = 400, position = v3(0, 8, 0)) =>
  panel(length, width, position, quatFromAxisAngle(v3(1, 0, 0), 90));

function mount(type: JointType, host: Panel, edge: number, ctx = { joints: {}, jointsByEdge: {} }, at?: V3) {
  const res = mountJointOnEdge(type, host, edge, ctx, at);
  expect('error' in res).toBe(false);
  if ('error' in res) throw new Error(res.error);
  const j = makeJoint(`j${counter++}`, type, res.joint.position, res.joint.rotation, res.joint.plane, res.joint.hostEdgeKey, host.id, edge, res.joint.edgeT);
  (ctx.joints as Record<string, Joint>)[j.id] = j;
  const list = (ctx.jointsByEdge as Record<string, string[]>)[j.hostEdgeKey] ?? [];
  (ctx.jointsByEdge as Record<string, string[]>)[j.hostEdgeKey] = [...list, j.id];
  return j;
}

const slotOf = (j: Joint, id: string) => worldSlots(j).find((s) => s.def.id === id)!;

describe('геометрия крепежей (public/models/*.glb + img/)', () => {
  it('все пазы идут вдоль ребра панели, крепеж занимает 25 мм ребра', () => {
    for (const def of Object.values(JOINT_DEFS)) {
      expect(def.footprintAlongRun).toBe(25);
      expect(def.size[2]).toBe(25);
      for (const s of def.slots) expect(s.run).toEqual(v3(0, 0, 1));
    }
  });

  it('L — угол куба: панели в пазах перпендикулярны, обе утоплены на 35 мм', () => {
    const [a, b] = JOINT_DEFS.L.slots;
    expect(Math.abs(dot(slotNormal(a), slotNormal(b)))).toBeCloseTo(0, 6);
    expect(a.depth).toBe(35);
    expect(b.depth).toBe(35);
    // 66 − 35 = 31: упор паза A по X, паза B — по Y
    expect(a.snapPoint.x).toBe(31);
    expect(b.snapPoint.y).toBe(35);
  });

  it('T — два соосных паза (зазор 30 мм) + перпендикулярная полка на 33 мм', () => {
    const s = (id: string) => JOINT_DEFS.T.slots.find((x) => x.id === id)!;
    expect(dot(s('L').entry, s('R').entry)).toBeCloseTo(-1, 6);
    expect(dist(s('L').snapPoint, s('R').snapPoint)).toBeCloseTo(30, 6);
    expect(dot(s('L').entry, s('S').entry)).toBeCloseTo(0, 6);
    expect(s('S').depth).toBe(33);
  });

  it('X — крест из четырёх пазов, все упоры на 33 мм от края 96', () => {
    const s = JOINT_DEFS.X.slots;
    expect(s.length).toBe(4);
    for (const sd of s) expect(sd.depth).toBe(33);
    const nx = s.find((x) => x.id === 'NX')!;
    const px = s.find((x) => x.id === 'PX')!;
    expect(nx.snapPoint.x).toBe(33);
    expect(px.snapPoint.x).toBe(96 - 33);
    expect(nx.snapPoint.y).toBe(48);
  });
});

describe('посадка крепежа на торец панели', () => {
  it('L садится на торец полки: паз обнимает панель, свободный паз смотрит вверх', () => {
    const p = shelf(500, 400, v3(0, 8, 0));
    const j = mount('L', p, 1);
    const host = slotOf(j, 'A');
    const free = slotOf(j, 'B');
    const edge = panelEdges(p)[1];

    // торец полки — на упоре хост-паза, ровно на линии ребра
    expect(host.snapPoint.x).toBeCloseTo(edge.start.x, 6);
    expect(host.snapPoint.y).toBeCloseTo(8, 6);
    // канал паза лежит в плоскости панели: нормаль паза ∥ нормали панели
    expect(isParallel(host.normal, panelAxes(p).thk)).toBe(true);
    // свободный паз перпендикулярен полке и открыт вверх
    expect(dot(free.entry, v3(0, 1, 0))).toBeCloseTo(1, 6);
    expect(Math.abs(dot(free.normal, panelAxes(p).thk))).toBeCloseTo(0, 6);
    // тело крепежа: 31 мм за торцом полки и 8 мм над её пластью (66 − 58)
    expect(j.position.x).toBeCloseTo(edge.start.x + 31, 6);
    expect(j.position.y).toBeCloseTo(16 + 42, 6);
  });

  it('стенка из свободного паза стоит на 7 мм выше пласти полки (сборка через крепеж)', () => {
    const p = shelf();
    const j = mount('L', p, 1);
    const free = slotOf(j, 'B');
    expect(free.snapPoint.y).toBeCloseTo(23, 6);
    expect(free.snapPoint.x).toBeCloseTo(panelEdges(p)[1].start.x + 15, 6);
  });

  it('Cube Rule: два L на одном торце стоят в 25 мм друг от друга', () => {
    const p = shelf();
    const ctx = { joints: {}, jointsByEdge: {} };
    const j1 = mount('L', p, 1, ctx);
    const j2 = mount('L', p, 1, ctx);
    expect(j1.hostEdgeKey).toBe(edgeKey(p.id, 1));
    expect(j2.hostEdgeKey).toBe(edgeKey(p.id, 1));
    expect(Math.abs(j1.edgeT - j2.edgeT)).toBeCloseTo(25, 6);
    expect(dist(slotOf(j1, 'A').snapPoint, slotOf(j2, 'A').snapPoint)).toBeCloseTo(25, 6);
  });

  it('T на верхнем торце стенки: R продолжает её вверх, S уходит вбок под полку', () => {
    const wall = panel(400, 400, v3(0, 200, 0));
    const j = mount('T', wall, 1);
    const host = slotOf(j, 'L');
    const up = slotOf(j, 'R');
    const shelfSlot = slotOf(j, 'S');
    const ax = panelAxes(wall);

    expect(isParallel(host.normal, ax.thk)).toBe(true);
    expect(dot(up.entry, host.entry)).toBeCloseTo(-1, 6);
    expect(isParallel(up.normal, ax.thk)).toBe(true);
    // зазор между торцом стенки и торцом следующей панели — 30 мм
    expect(dist(host.snapPoint, up.snapPoint)).toBeCloseTo(30, 6);
    expect(Math.abs(dot(shelfSlot.normal, ax.thk))).toBeCloseTo(0, 6);
  });

  it('X на торце панели оставляет три свободных паза', () => {
    const p = shelf();
    const j = mount('X', p, 1);
    const free = Object.values(j.slots).filter((s) => !s.occupiedBy);
    expect(free.length).toBe(3);
    const dirs = free.map((s) => quantize(slotOf(j, s.id).entry));
    // один паз соосен полке, два — перпендикулярны ей
    const along = dirs.filter((d) => Math.abs(dot(d, panelAxes(p).len)) > 0.9);
    expect(along.length).toBe(1);
  });

  it('крепеж на нижнем торце (e3) разворачивается зеркально', () => {
    const p = shelf();
    const j1 = mount('L', p, 1);
    const j3 = mount('L', p, 3);
    expect(dot(slotOf(j1, 'B').entry, v3(0, 1, 0))).toBeCloseTo(1, 6);
    expect(dot(slotOf(j3, 'B').entry, v3(0, 1, 0))).toBeCloseTo(1, 6);
    expect(dot(slotOf(j1, 'A').entry, slotOf(j3, 'A').entry)).toBeCloseTo(-1, 6);
  });
});

describe('габариты', () => {
  it('видимая длина = факт − глубины пазов на торцах', () => {
    const p = shelf(500, 400);
    const ctx = { joints: {}, jointsByEdge: {} };
    mount('L', p, 1, ctx);
    mount('X', p, 3, ctx);
    const h = panelHidden(p.id, ctx.joints);
    expect(h.end0).toBe(35);
    expect(h.end1).toBe(33);
    expect(visibleDims(p, h).length).toBeCloseTo(500 - 35 - 33, 6);
  });
});

describe('nearestEdge — ближайшее ребро для установки крепежа кликом', () => {
  it('выбирает торец/длинное ребро по точке', () => {
    const p = shelf(500, 400, v3(0, 8, 0));
    expect(nearestEdge(p, v3(300, 8, 0)).index).toBe(1);
    expect(nearestEdge(p, v3(-260, 8, 0)).index).toBe(3);
    expect(nearestEdge(p, v3(0, 8, -250)).index).toBe(0);
    expect(nearestEdge(p, v3(0, 8, 250)).index).toBe(2);
  });

  it('точка внутри панели проецируется на ближайшее ребро', () => {
    const p = shelf(500, 400, v3(0, 8, 0));
    // (240,8,10) ближе всего к торцу e1 (x=+250)
    expect(nearestEdge(p, v3(240, 8, 10)).index).toBe(1);
  });
});

describe('quatFromBasis / quantize', () => {
  it('rotates basis axes back onto themselves', () => {
    const q = quatFromAxisAngle(v3(0, 0, 1), 90);
    expect(rotateV(q, v3(1, 0, 0)).y).toBeCloseTo(1, 6);
  });

  it('quantize snaps to cardinal axes', () => {
    expect(quantize(v3(1.2, 0.1, 0)).x).toBeCloseTo(1, 6);
    expect(quantize(v3(-0.1, -2, 0.2)).y).toBeCloseTo(-1, 6);
  });
});

describe('currentFlip — текущая сторона крепежа на ребре', () => {
  const p = shelf(500, 400);
  const qg = panelEdges(p)[1];
  const u = quantize(qg.axis);
  const slideQ = quantize(qg.slideDir);

  it('распознаёт обе стороны по rotation (L и T)', () => {
    for (const type of ['L', 'T'] as const) {
      const hostSlot = JOINT_DEFS[type].slots.find((s) => s.id === JOINT_DEFS[type].hostSlotId)!;
      expect(currentFlip({ type, rotation: basisForHost(hostSlot, u, slideQ, 1) } as Joint, u, slideQ)).toBe(1);
      expect(currentFlip({ type, rotation: basisForHost(hostSlot, u, slideQ, -1) } as Joint, u, slideQ)).toBe(-1);
    }
  });

  it('развёрнутый на 180° крепёж — та же сторона (q и −q эквивалентны)', () => {
    const hostSlot = JOINT_DEFS.L.slots.find((s) => s.id === JOINT_DEFS.L.hostSlotId)!;
    const q = basisForHost(hostSlot, u, slideQ, 1);
    const flipped = { x: -q.x, y: -q.y, z: -q.z, w: -q.w };
    expect(currentFlip({ type: 'L', rotation: flipped } as Joint, u, slideQ)).toBe(1);
  });
});
