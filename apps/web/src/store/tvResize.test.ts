import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { useScene } from './sceneStore';
import { panelAxes } from '../engine/panelGeometry';
import { jointGripPoint, rotateLocal } from '../engine/snapping';
import { worldAabb } from '../three/dimsGeometry';
import { dist } from '../engine/math';
import { JOINT_DEFS } from '../engine/constants';
import type { Joint, Panel } from '../engine/types';

// фикстура = снимок библиотеки; обновлять копированием осознанно, канонические тесты привязаны к моделям внутри
const tvData = () => {
  const path = ['src/__fixtures__/library.fixture.json', '__fixtures__/library.fixture.json'].find(existsSync)!;
  const lib = JSON.parse(readFileSync(path, 'utf-8')) as { name: string; panels: unknown[]; joints: unknown[] }[];
  const tv = lib.find((x) => x.name === 'TV2');
  if (!tv) throw new Error('TV2 item not found in library.json');
  return { panels: tv.panels, joints: tv.joints };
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

const panel = (id: string): Panel => useScene.getState().panels[id];
const size = (id: string) => `${panel(id).actual.length}x${panel(id).actual.width}`;

describe('TV2-изделие из библиотеки', () => {
  it('загрузка не ломает привязку крепежей', () => {
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(tvData() as never);
    const st = useScene.getState();
    const aabb = worldAabb(st.panels)!;
    expect(aabb.max.x - aabb.min.x).toBeGreaterThan(1200);
    expect(aabb.max.y - aabb.min.y).toBeGreaterThan(650);
    for (const j of Object.values(st.joints)) {
      expect(hostGripOnEdge(j)).toBeLessThan(0.1);
    }
  });

  it('ресайз центральной нижней панели p65 по длине: p71 (600×300) тоже растёт, правый блок едет', () => {
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(tvData() as never);
    // p65 — центральная нижняя 600×300, p71 — центральная верхняя 600×300
    expect(size('p65')).toBe('600x300');
    expect(size('p71')).toBe('600x300');
    const rightXBefore = panel('p74').position.x;

    useScene.getState().resizePanel('p65', 700, 300);
    const st = useScene.getState();
    // обе центральные полки выросли
    expect(st.panels['p65'].actual).toEqual({ length: 700, width: 300 });
    expect(st.panels['p71'].actual).toEqual({ length: 700, width: 300 });
    // правый блок сдвинулся (p65 соединена с ним X-крепежами)
    expect(Math.abs(st.panels['p74'].position.x - rightXBefore)).toBeGreaterThan(10);
    for (const j of Object.values(st.joints)) {
      expect(hostGripOnEdge(j)).toBeLessThan(0.5);
    }
  });

  it('ресайз p65 по ширине: вся соединённая мебель углубляется до 400', () => {
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(tvData() as never);
    useScene.getState().resizePanel('p65', 600, 400);
    const st = useScene.getState();
    expect(st.panels['p65'].actual).toEqual({ length: 600, width: 400 });
    expect(st.panels['p71'].actual).toEqual({ length: 600, width: 400 });
    // левая башня и правый блок (соединены крепежами) углубились
    for (const id of ['p51', 'p56', 'p57', 'p62', 'p63', 'p64', 'p68', 'p74', 'p75', 'p76', 'p79', 'p82', 'p85', 'p88']) {
      expect(st.panels[id].actual.width, `width ${id}`).toBe(400);
    }
    for (const j of Object.values(st.joints)) {
      expect(hostGripOnEdge(j)).toBeLessThan(0.5);
    }
    const aabb = worldAabb(st.panels)!;
    expect(aabb.max.z - aabb.min.z).toBeCloseTo(400, 1);
  });

  it('ресайз стенки тянет всю секцию (ярус + колонны), полки не перекашиваются', () => {
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(tvData() as never);
    // p56 — вертикальная стенка на ярусе y=173 (левая башня); p75/p82 — тот же ярус
    // (правая башня), p76/p85 — другой ярус y=503, но та же колонна p56
    useScene.getState().resizePanel('p56', 500, 300);
    const st = useScene.getState();
    expect(st.panels['p56'].actual.length).toBe(500);
    // тот же ярус y=173 → ресайзится вместе (в т.ч. правая башня)
    expect(st.panels['p57'].actual.length).toBe(500);
    expect(st.panels['p75'].actual.length).toBe(500);
    expect(st.panels['p82'].actual.length).toBe(500);
    // та же колонна p56 → другой ярус y=503 тоже ресайзится
    expect(st.panels['p76'].actual.length).toBe(500);
    expect(st.panels['p85'].actual.length).toBe(500);
    for (const j of Object.values(st.joints)) {
      expect(hostGripOnEdge(j)).toBeLessThan(0.5);
    }
  });
});