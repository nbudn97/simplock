import type { Joint, Panel, PanelHidden } from './types';
import { JOINT_DEFS } from './constants';

export function panelHidden(panelId: string, joints: Record<string, Joint>): PanelHidden {
  const h: PanelHidden = { end0: 0, end1: 0, side0: 0, side1: 0 };
  for (const j of Object.values(joints)) {
    const def = JOINT_DEFS[j.type];
    for (const slot of Object.values(j.slots)) {
      if (!slot.occupiedBy || slot.occupiedBy.panelId !== panelId) continue;
      const sd = def.slots.find((s) => s.id === slot.id)!;
      const e = slot.occupiedBy.edge;
      if (e === 1) h.end0 = Math.max(h.end0, sd.depth);
      else if (e === 3) h.end1 = Math.max(h.end1, sd.depth);
      else if (e === 0) h.side0 = Math.max(h.side0, sd.depth);
      else if (e === 2) h.side1 = Math.max(h.side1, sd.depth);
    }
  }
  return h;
}

export function visibleDims(p: Panel, h: PanelHidden) {
  return {
    length: p.actual.length - h.end0 - h.end1,
    width: p.actual.width - h.side0 - h.side1,
  };
}

export function edgeConnected(panelId: string, edge: number, joints: Record<string, Joint>): boolean {
  for (const j of Object.values(joints)) {
    for (const slot of Object.values(j.slots)) {
      if (slot.occupiedBy && slot.occupiedBy.panelId === panelId && slot.occupiedBy.edge === edge) {
        return true;
      }
    }
  }
  return false;
}
