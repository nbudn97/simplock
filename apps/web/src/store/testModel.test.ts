import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { useScene } from './sceneStore';
import { jointGripPoint, rotateLocal } from '../engine/snapping';
import { worldAabb } from '../three/dimsGeometry';
import { dist } from '../engine/math';
import { JOINT_DEFS } from '../engine/constants';
import type { Joint, Panel } from '../engine/types';

// фикстура = снимок библиотеки; обновлять копированием осознанно, канонические тесты привязаны к моделям внутри
const testData = () => {
  const path = ['src/__fixtures__/library.fixture.json', '__fixtures__/library.fixture.json'].find(existsSync)!;
  const lib = JSON.parse(readFileSync(path, 'utf-8')) as { name: string; panels: unknown[]; joints: unknown[] }[];
  const item = lib.find((x) => x.name === 'Тест');
  if (!item) throw new Error('Модель «Тест» не найдена в library.json');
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

const worstGrip = () => {
  let worst = 0;
  for (const j of Object.values(useScene.getState().joints)) worst = Math.max(worst, hostGripOnEdge(j));
  return worst;
};

const panelIds = () => Object.keys(useScene.getState().panels).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

/** снимок всех панелей: размеры и позиции */
const snapshot = () => {
  const st = useScene.getState();
  const out: Record<string, { len: number; wid: number; pos: { x: number; y: number; z: number } }> = {};
  for (const [id, p] of Object.entries(st.panels)) {
    out[id] = { len: p.actual.length, wid: p.actual.width, pos: { ...p.position } };
  }
  return out;
};

/** проверить, что все панели на конечных позициях и крепежи на рёбрах */
const sanity = (): string[] => {
  const problems: string[] = [];
  const st = useScene.getState();
  for (const p of Object.values(st.panels)) {
    const m = Math.max(Math.abs(p.position.x), Math.abs(p.position.y), Math.abs(p.position.z));
    if (m > 1e6) problems.push(`панель ${p.id} «улетела» на ${m.toFixed(0)}`);
  }
  for (const j of Object.values(st.joints)) {
    const g = hostGripOnEdge(j);
    if (g > 0.5) problems.push(`крепёж ${j.id} (${j.hostEdgeKey}) оторван на ${g.toFixed(2)}`);
  }
  return problems;
};

describe('Модель «Тест» из библиотеки', () => {
  it('загрузка не ломает привязку', () => {
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(testData() as never);
    expect(worstGrip()).toBeLessThan(0.1);
    expect(panelIds()).toHaveLength(18);
  });

  it('ресайз длины стенки тянет ярус (Y): панели той же высоты, стенки других ярусов не меняют длину', () => {
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(testData() as never);
    // p6 — стенка яруса y=273; p25 — ярус y=803 (другой)
    useScene.getState().resizePanel('p6', 600, 400);
    const st = useScene.getState();
    expect(st.panels['p6'].actual).toEqual({ length: 600, width: 400 });
    // весь ярус y=273 (соседние колонны по X)
    expect(st.panels['p8'].actual.length).toBe(600);
    expect(st.panels['p12'].actual.length).toBe(600);
    expect(st.panels['p15'].actual.length).toBe(600);
    // стенки других ярусов не трогаются
    for (const id of ['p25', 'p27', 'p29', 'p37', 'p39']) {
      expect(st.panels[id].actual.length, id).toBe(500);
    }
    expect(worstGrip()).toBeLessThan(0.5);
    expect(sanity()).toEqual([]);
  });

  it('ресайз длины полки тянет колонну (X), другие колонны не меняют длину', () => {
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(testData() as never);
    // p1 — полка колонны x=-350
    useScene.getState().resizePanel('p1', 600, 400);
    const st = useScene.getState();
    expect(st.panels['p1'].actual).toEqual({ length: 600, width: 400 });
    for (const id of ['p28', 'p38', 'p48']) {
      expect(st.panels[id].actual.length, id).toBe(600);
    }
    // другие колонны не трогаются
    for (const id of ['p7', 'p11']) {
      expect(st.panels[id].actual.length, id).toBe(500);
    }
    expect(worstGrip()).toBeLessThan(0.5);
    expect(sanity()).toEqual([]);
  });

  it('ресайз ширины полки углубляет всю связанную мебель (Step B)', () => {
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(testData() as never);
    useScene.getState().resizePanel('p1', 500, 500);
    const st = useScene.getState();
    expect(st.panels['p1'].actual).toEqual({ length: 500, width: 500 });
    // полки колонны x=-350
    for (const id of ['p28', 'p38', 'p48']) {
      expect(st.panels[id].actual.width, id).toBe(500);
    }
    expect(worstGrip()).toBeLessThan(0.5);
    expect(sanity()).toEqual([]);
  });

  it('каждая панель × 4 операции (длина/ширина ±100): привязка, идемпотентность', () => {
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile(testData() as never);

    const problems: string[] = [];
    const base = snapshot();

    for (const id of panelIds()) {
      const p = useScene.getState().panels[id];
      const ops: [string, number, number][] = [
        ['len-100', p.actual.length - 100, p.actual.width],
        ['len+100', p.actual.length + 100, p.actual.width],
        ['wid-100', p.actual.length, p.actual.width - 100],
        ['wid+100', p.actual.length, p.actual.width + 100],
      ];
      for (const [op, len, wid] of ops) {
        useScene.getState().resizePanel(id, Math.max(80, len), Math.max(80, wid));
        const after = sanity();
        if (after.length) {
          problems.push(`${id} ${op}: ${after.join('; ')}`);
        }
        // откат в исходный размер — всё должно вернуться
        useScene.getState().resizePanel(id, base[id].len, base[id].wid);
        const back = sanity();
        if (back.length) {
          problems.push(`${id} ${op} (откат): ${back.join('; ')}`);
        }
        const now = snapshot();
        for (const pid of panelIds()) {
          if (dist(now[pid].pos, base[pid].pos) > 1) {
            problems.push(`${id} ${op} (откат): позиция ${pid} не вернулась`);
          }
          if (now[pid].len !== base[pid].len || now[pid].wid !== base[pid].wid) {
            problems.push(`${id} ${op} (откат): размер ${pid} не вернулся`);
          }
        }
      }
    }

    expect(problems).toEqual([]);
  });
});