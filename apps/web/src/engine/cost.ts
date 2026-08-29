import type { CostBreakdown, CutListPanel, Joint, Panel, Prices } from './types';

export function calcCost(panels: Panel[], joints: Record<string, Joint>, prices: Prices): CostBreakdown {
  let areaCost = 0;
  let areaSqm = 0;
  const unique: Map<string, { l: number; w: number }> = new Map();

  for (const p of panels) {
    const sqm = (p.actual.length * p.actual.width) / 1e6;
    areaSqm += sqm;
    areaCost += sqm * prices.perSqm;
    unique.set(`${p.actual.length}x${p.actual.width}`, { l: p.actual.length, w: p.actual.width });
  }

  const counts = { L: 0, T: 0, X: 0 };
  for (const j of Object.values(joints)) counts[j.type]++;

  const cuts = unique.size * prices.perCut;
  const jointsCost = counts.L * prices.jointL + counts.T * prices.jointT + counts.X * prices.jointX;
  const total = areaCost + jointsCost + cuts;

  return {
    panels: round2(areaCost),
    panelAreaSqm: round2(areaSqm),
    jointsL: counts.L,
    jointsT: counts.T,
    jointsX: counts.X,
    cuts: round2(cuts),
    total: round2(total),
  };
}

export interface SpecPanel {
  id: string;
  length: number;
  width: number;
  qty: number;
  areaSqm: number;
  cost: number;
}

export interface SpecData {
  panels: SpecPanel[];
  jointsL: number;
  jointsT: number;
  jointsX: number;
  cuts: number;
  areaSqm: number;
  panelCost: number;
  jointsCost: number;
  cutsCost: number;
  total: number;
}

/** Спецификация деталей для производства: уникальные типоразмеры + крепежи + резы + смета. */
export function buildSpec(panels: Panel[], joints: Record<string, Joint>, prices: Prices): SpecData {
  const map = new Map<string, SpecPanel>();
  for (const p of panels) {
    const key = `${p.actual.length}x${p.actual.width}`;
    const sqm = (p.actual.length * p.actual.width) / 1e6;
    const ex = map.get(key);
    if (ex) {
      ex.qty += 1;
      ex.areaSqm += sqm;
      ex.cost += sqm * prices.perSqm;
    } else {
      map.set(key, {
        id: p.id,
        length: p.actual.length,
        width: p.actual.width,
        qty: 1,
        areaSqm: sqm,
        cost: sqm * prices.perSqm,
      });
    }
  }
  const counts = { L: 0, T: 0, X: 0 };
  for (const j of Object.values(joints)) counts[j.type]++;
  const cuts = map.size;
  const cutsCost = cuts * prices.perCut;
  const jointsCost = counts.L * prices.jointL + counts.T * prices.jointT + counts.X * prices.jointX;
  const panelCost = [...map.values()].reduce((a, s) => a + s.cost, 0);
  return {
    panels: [...map.values()],
    jointsL: counts.L,
    jointsT: counts.T,
    jointsX: counts.X,
    cuts,
    areaSqm: round2([...map.values()].reduce((a, s) => a + s.areaSqm, 0)),
    panelCost: round2(panelCost),
    jointsCost: round2(jointsCost),
    cutsCost: round2(cutsCost),
    total: round2(panelCost + jointsCost + cutsCost),
  };
}

export function buildCutList(panels: Panel[]): CutListPanel[] {
  const map = new Map<string, CutListPanel>();
  for (const p of panels) {
    const key = `${p.actual.length}x${p.actual.width}`;
    const ex = map.get(key);
    if (ex) ex.qty += 1;
    else {
      map.set(key, {
        id: p.id,
        length: p.actual.length,
        width: p.actual.width,
        qty: 1,
      });
    }
  }
  return [...map.values()];
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}
