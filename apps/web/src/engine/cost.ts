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
