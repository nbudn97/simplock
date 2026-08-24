import { describe, it, expect } from 'vitest';
import { assemblyStepFocus, buildAssembly } from './assembly';
import type { Joint, Panel } from './types';

const panel = (id: string): Panel => ({
  id,
  actual: { length: 400, width: 400 },
  thickness: 16,
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
});

/** L-крепёж с занятым хостом A и одним гостем B (позиции задаются явно) */
const lJoint = (id: string, hostId: string, guestId: string | null, y: number): Joint => ({
  id,
  type: 'L',
  position: { x: 0, y, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
  plane: 'XZ',
  hostEdgeKey: `${hostId}:e1`,
  slots: {
    A: { id: 'A', occupiedBy: { panelId: hostId, edge: 1 } },
    B: { id: 'B', occupiedBy: guestId ? { panelId: guestId, edge: 3 } : null },
  },
  edgeT: 30,
});

describe('assemblyStepFocus — подсветка шага', () => {
  it('шаги идут снизу-вверх; фокус = крепеж шага и его панели (без дублей)', () => {
    const panels: Record<string, Panel> = {
      p1: panel('p1'), // нижняя полка
      p2: panel('p2'), // стенка на нижнем крепеже
      p3: panel('p3'), // верхняя полка
    };
    const joints: Record<string, Joint> = {
      // верхний крепеж объявлен первым — сортировка по Y должна перевернуть порядок
      jTop: lJoint('jTop', 'p2', 'p3', 500),
      jBottom: lJoint('jBottom', 'p1', 'p2', 8),
    };

    const data = buildAssembly(Object.values(panels), joints);
    expect(data.steps.map((s) => s.jointId)).toEqual(['jBottom', 'jTop']);

    const f0 = assemblyStepFocus(data, 0)!;
    expect(f0.jointId).toBe('jBottom');
    expect(f0.panelIds.sort()).toEqual(['p1', 'p2']);

    const f1 = assemblyStepFocus(data, 1)!;
    expect(f1.jointId).toBe('jTop');
    expect(f1.panelIds.sort()).toEqual(['p2', 'p3']);
  });

  it('крайние индексы клампятся, пустая сборка даёт null', () => {
    const panels: Record<string, Panel> = { p1: panel('p1') };
    const joints: Record<string, Joint> = { j1: lJoint('j1', 'p1', null, 8) };
    const data = buildAssembly(Object.values(panels), joints);

    expect(assemblyStepFocus(data, -5)!.jointId).toBe('j1');
    expect(assemblyStepFocus(data, 99)!.jointId).toBe('j1');
    expect(assemblyStepFocus({ steps: [] }, 0)).toBeNull();
  });
});
