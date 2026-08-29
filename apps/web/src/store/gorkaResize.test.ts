import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { useScene } from './sceneStore';
import { jointGripPoint, rotateLocal } from '../engine/snapping';
import { worldAabb } from '../three/dimsGeometry';
import { dist } from '../engine/math';
import { JOINT_DEFS } from '../engine/constants';
import type { Joint, Panel } from '../engine/types';

// фикстура = снимок библиотеки; обновлять копированием осознанно, канонические тесты привязаны к моделям внутри
const gorkaData = () => {
  const path = ['src/__fixtures__/library.fixture.json', '__fixtures__/library.fixture.json'].find(existsSync)!;
  const lib = JSON.parse(readFileSync(path, 'utf-8')) as { name: string; panels: unknown[]; joints: unknown[] }[];
  const item = lib.find((x) => x.name === 'Стеллаж Горка 4х4');
  if (!item) throw new Error('Стеллаж Горка 4х4 not found in library.json');
  return { panels: item.panels, joints: item.joints };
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

const size = (id: string) => {
  const p = useScene.getState().panels[id];
  return `${p.actual.length}x${p.actual.width}`;
};

const allGripsOk = () => {
  for (const j of Object.values(useScene.getState().joints)) {
    if (hostGripOnEdge(j) > 0.5) return false;
  }
  return true;
};

describe('Стеллаж Горка 4х4 (из библиотеки)', () => {
  it('загрузка не ломает привязку', () => {
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(gorkaData() as never);
    expect(allGripsOk()).toBe(true);
    const a = worldAabb(useScene.getState().panels)!;
    expect(a.max.x - a.min.x).toBeGreaterThan(1500);
  });

  it('ресайз длины p102 меняет только полки колонны X=-780 (p75/p118/p127)', () => {
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(gorkaData() as never);
    expect(size('p102')).toBe('400x400');

    useScene.getState().resizePanel('p102', 500, 400);
    const st = useScene.getState();
    // сама панель и колонна X=-780
    expect(st.panels['p102'].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels['p75'].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels['p118'].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels['p127'].actual).toEqual({ length: 500, width: 400 });
    // другие горизонтальные панели НЕ меняются
    for (const id of ['p68', 'p79', 'p83', 'p90', 'p99', 'p104', 'p120', 'p116', 'p129', 'p135']) {
      expect(st.panels[id].actual.length, id).toBe(400);
    }
    // гости X-крепежей p102 (p104/p103) не меняют размер
    expect(st.panels['p104'].actual).toEqual({ length: 400, width: 400 });
    expect(st.panels['p103'].actual).toEqual({ length: 400, width: 400 });
    expect(allGripsOk()).toBe(true);
  });

  it('повторный ресайз p102 (400→500→400) возвращает всё на место', () => {
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(gorkaData() as never);
    const before = Object.values(useScene.getState().panels).map((p: Panel) => ({
      id: p.id,
      pos: { ...p.position },
      len: p.actual.length,
      wid: p.actual.width,
    }));

    useScene.getState().resizePanel('p102', 500, 400);
    expect(allGripsOk()).toBe(true);
    useScene.getState().resizePanel('p102', 400, 400);
    expect(allGripsOk()).toBe(true);

    const after = useScene.getState().panels;
    for (const b of before) {
      const p = after[b.id];
      expect(p.actual.length, `len ${b.id}`).toBe(b.len);
      expect(p.actual.width, `wid ${b.id}`).toBe(b.wid);
      expect(dist(p.position, b.pos), `pos ${b.id}`).toBeLessThan(1);
    }
  });

  it('ресайз длины стенки p103 тянет всю секцию (ярус y=653 + колонна X=-565)', () => {
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(gorkaData() as never);
    // p103 — вертикальная стенка на ярусе y=653; p76 (y=223), p117 (y=1083), p128 (y=1513) —
    // та же колонна X=-565, другие ярусы
    expect(size('p103')).toBe('400x400');
    const p117YBefore = useScene.getState().panels['p117'].position.y;
    const p128YBefore = useScene.getState().panels['p128'].position.y;

    useScene.getState().resizePanel('p103', 500, 400);
    const st = useScene.getState();
    // сама панель и весь ярус y=653
    expect(st.panels['p103'].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels['p105'].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels['p101'].actual).toEqual({ length: 500, width: 400 });
    expect(st.panels['p100'].actual).toEqual({ length: 500, width: 400 });
    // вся колонна X=-565 (другие ярусы) ресайзится вместе
    for (const id of ['p76', 'p117', 'p128']) {
      expect(st.panels[id].actual.length, `len ${id}`).toBe(500);
      expect(st.panels[id].actual.width, `wid ${id}`).toBe(400);
    }
    // p117/p128 (продолжения p103 вверх через X-крепежи) ресайзятся сами (+100)
    // и поднимаются: p117 на +200 (свой рост + рост p103), p128 на +300
    expect(st.panels['p117'].position.y - p117YBefore).toBeCloseTo(200, 1);
    expect(st.panels['p128'].position.y - p128YBefore).toBeCloseTo(300, 1);
    // крепежи остались на рёбрах — «отрыва» нет
    expect(allGripsOk()).toBe(true);
  });

  it('повторный ресайз стенки p103 (400→500→400) возвращает всё на место', () => {
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(gorkaData() as never);
    const before = Object.values(useScene.getState().panels).map((p: Panel) => ({
      id: p.id,
      pos: { ...p.position },
      len: p.actual.length,
      wid: p.actual.width,
    }));

    useScene.getState().resizePanel('p103', 500, 400);
    expect(allGripsOk()).toBe(true);
    useScene.getState().resizePanel('p103', 400, 400);
    expect(allGripsOk()).toBe(true);

    const after = useScene.getState().panels;
    for (const b of before) {
      const p = after[b.id];
      expect(p.actual.length, `len ${b.id}`).toBe(b.len);
      expect(p.actual.width, `wid ${b.id}`).toBe(b.wid);
      expect(dist(p.position, b.pos), `pos ${b.id}`).toBeLessThan(1);
    }
  });

  it('ресайз ширины полки p68 (400→600→400) не разворачивает панели и возвращает всё на место', () => {
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(gorkaData() as never);
    const before = Object.values(useScene.getState().panels).map((p: Panel) => ({
      id: p.id,
      pos: { ...p.position },
      rot: { ...p.rotation },
      len: p.actual.length,
      wid: p.actual.width,
    }));

    // p68 — нижняя полка; её ширина тянет всю связанную мебель (Step B)
    useScene.getState().resizePanel('p68', 400, 600);
    expect(allGripsOk()).toBe(true);
    // у всех панелей ширина стала 600, положения конечны (не «улетают»)
    for (const p of Object.values(useScene.getState().panels)) {
      expect(p.actual.width).toBe(600);
      expect(Math.max(Math.abs(p.position.x), Math.abs(p.position.y), Math.abs(p.position.z))).toBeLessThan(1e4);
    }

    // возврат в исходный размер: размеры, позиции И повороты возвращаются
    useScene.getState().resizePanel('p68', 400, 400);
    expect(allGripsOk()).toBe(true);
    const after = useScene.getState().panels;
    for (const b of before) {
      const p = after[b.id];
      expect(p.actual.length, `len ${b.id}`).toBe(b.len);
      expect(p.actual.width, `wid ${b.id}`).toBe(b.wid);
      expect(dist(p.position, b.pos), `pos ${b.id}`).toBeLessThan(1);
      expect(p.rotation.x, `rot.x ${b.id}`).toBeCloseTo(b.rot.x, 8);
      expect(p.rotation.y, `rot.y ${b.id}`).toBeCloseTo(b.rot.y, 8);
      expect(p.rotation.z, `rot.z ${b.id}`).toBeCloseTo(b.rot.z, 8);
      expect(p.rotation.w, `rot.w ${b.id}`).toBeCloseTo(b.rot.w, 8);
    }
  });
});