import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { buildAssembly } from './assembly';
import type { Joint, Panel } from './types';

// фикстура = снимок библиотеки; обновлять копированием осознанно, канонические тесты привязаны к моделям внутри
const libData = () => {
  const path = ['src/__fixtures__/library.fixture.json', '__fixtures__/library.fixture.json'].find(existsSync)!;
  return JSON.parse(readFileSync(path, 'utf-8')) as { name: string; panels: unknown[]; joints: unknown[] }[];
};

const asRecords = (item: { panels: unknown[]; joints: unknown[] }) => ({
  panels: Object.fromEntries((item.panels as Panel[]).map((p) => [p.id, p])),
  joints: Object.fromEntries((item.joints as Joint[]).map((j) => [j.id, j])),
});

describe('buildAssembly — пошаговая сборка «как у мебельщика»', () => {
  it('Стеллаж 2х2: ровно 8 шагов (ярусы полок, группы стенок, без стыковочных)', () => {
    const item = libData().find((m) => m.name.includes('2х2'))!;
    const { panels, joints } = asRecords(item);
    const { steps } = buildAssembly(panels, joints);

    expect(steps.map((s) => s.kind)).toEqual([
      'panel', 'panel', 'group',
      'panel', 'panel', 'group',
      'panel', 'panel',
    ]);

    // новые панели по шагам
    expect(steps.map((s) => [...s.newPanels].sort())).toEqual([
      ['p1'], ['p7'], ['p11', 'p6', 'p8'],
      ['p21'], ['p19'], ['p18', 'p20', 'p22'],
      ['p27'], ['p28'],
    ].map((a) => [...a].sort()));

    // оранжевые крепежи: панель + все связанные с ней крепежи шага
    expect(steps[0].newJoints.sort()).toEqual(['j2', 'j3', 'j4', 'j5']);
    expect(steps[1].newJoints.sort()).toEqual(['j10', 'j9']);
    expect(steps[3].newJoints.sort()).toEqual(['j14', 'j15', 'j16', 'j17']);
    expect(steps[4].newJoints.sort()).toEqual(['j12', 'j13', 'j16', 'j17']);
    expect(steps[6].newJoints.sort()).toEqual(['j23', 'j24']);
    expect(steps[5].newJoints).toEqual([]);
    expect(steps[7].newJoints.sort()).toEqual(['j25', 'j26']);

    // зелёные маркеры только на группах стенок
    const slotsOf = (i: number) => steps[i].greenSlots.map((g) => `${g.jointId}:${g.slotId}`).sort();
    expect(slotsOf(2)).toEqual(['j10:B', 'j2:B', 'j3:B', 'j4:S', 'j5:S', 'j9:B']);
    expect(slotsOf(5)).toEqual(['j12:R', 'j13:R', 'j14:R', 'j15:R', 'j16:NX', 'j17:NX']);
    for (const i of [0, 1, 3, 4, 6, 7]) expect(steps[i].greenSlots).toEqual([]);

    // тексты шагов заполнены
    for (const s of steps) expect(s.text.length).toBeGreaterThan(5);
  });

  it('регресс по всем моделям библиотеки: каждая панель покрыта ровно одним шагом', () => {
    for (const item of libData()) {
      const { panels, joints } = asRecords(item);
      const { steps } = buildAssembly(panels, joints);
      const covered = steps.flatMap((s) => s.newPanels);
      const uniq = new Set(covered);
      expect(
        covered.length,
        `${item.name}: панелей ${Object.keys(panels).length}, покрыто ${covered.length}`,
      ).toBe(Object.keys(panels).length);
      expect(uniq.size).toBe(covered.length);
      // у каждого шага есть новые панели (стыковочных шагов больше нет)
      for (const s of steps) {
        expect(s.newPanels.length, `${item.name}: ${s.text}`).toBeGreaterThan(0);
      }
    }
  });
});
