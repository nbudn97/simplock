import { describe, it, expect } from 'vitest';
import { calcCost, buildCutList } from './cost';
import { DEFAULT_PRICES } from './constants';
import type { Joint, Panel } from './types';

const panel = (id: string, length: number, width: number): Panel => ({
  id,
  actual: { length, width },
  thickness: 16,
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
});

const joint = (id: string, type: 'L' | 'T' | 'X'): Joint => ({
  id,
  type,
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
  plane: 'XY',
  hostEdgeKey: 'p1:e1',
  slots: {},
  edgeT: 0,
});

describe('calcCost', () => {
  it('суммарная площадь в м² и стоимость от цены за м²', () => {
    const panels = [panel('p1', 1000, 1000), panel('p2', 500, 400)];
    const c = calcCost(panels, {}, { ...DEFAULT_PRICES, perSqm: 1000 });
    expect(c.panelAreaSqm).toBeCloseTo(1 + 0.2, 6);
    expect(c.panels).toBeCloseTo(1.2 * 1000, 2);
  });

  it('цена по умолчанию 1000 ₽/м²', () => {
    expect(DEFAULT_PRICES.perSqm).toBe(1000);
  });

  it('стоимость учитывает крепежи и резы', () => {
    const panels = [panel('p1', 500, 400)];
    const joints = { j1: joint('j1', 'L'), j2: joint('j2', 'X') };
    const c = calcCost(panels, joints, DEFAULT_PRICES);
    const expected = 0.2 * 1000 + 100 + 200 + 40;
    expect(c.total).toBeCloseTo(expected, 2);
  });

  it('цены крепежей по умолчанию: L 100, T 150, X 200', () => {
    expect(DEFAULT_PRICES.jointL).toBe(100);
    expect(DEFAULT_PRICES.jointT).toBe(150);
    expect(DEFAULT_PRICES.jointX).toBe(200);
  });
});

describe('buildCutList', () => {
  it('группирует одинаковые размеры', () => {
    const panels = [
      panel('p1', 500, 400),
      panel('p2', 500, 400),
      panel('p3', 300, 200),
    ];
    const list = buildCutList(panels);
    expect(list).toHaveLength(2);
    const five = list.find((x) => x.length === 500 && x.width === 400)!;
    expect(five.qty).toBe(2);
  });
});
