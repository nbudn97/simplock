import type { V3, Quat } from './math';

export type { V3, Quat };

export type JointType = 'L' | 'T' | 'X';
export type PlaneName = 'XY' | 'XZ' | 'YZ';

export interface SlotDef {
  id: string;
  /** направление паза = направление ребра панели (в локальном кадре всегда +Z) */
  run: V3;
  /** куда панель выходит из паза */
  entry: V3;
  /** на сколько мм торец панели утоплен в крепеж */
  depth: number;
  /** центр торца вставленной до упора панели */
  snapPoint: V3;
}

export interface JointDef {
  type: JointType;
  size: [number, number, number];
  thickness: number;
  footprintAlongRun: number;
  hostSlotId: string;
  slots: SlotDef[];
}

export interface Slot {
  id: string;
  occupiedBy: { panelId: string; edge: number } | null;
}

export interface Joint {
  id: string;
  type: JointType;
  position: V3;
  rotation: Quat;
  plane: PlaneName;
  hostEdgeKey: string;
  slots: Record<string, Slot>;
  edgeT: number;
}

export interface Panel {
  id: string;
  actual: { length: number; width: number };
  thickness: number;
  position: V3;
  rotation: Quat;
}

export type EdgeKey = `${string}:e${0 | 1 | 2 | 3}`;

export interface SnapCandidate {
  kind: 'newJoint' | 'reuse';
  jointType: JointType;
  jointId?: string;
  slotId?: string;
  newJoint?: {
    type: JointType;
    position: V3;
    rotation: Quat;
    plane: PlaneName;
    hostEdgeKey: EdgeKey;
  };
  guestEdge: 1 | 3;
  guestPosition: V3;
  distance: number;
  error?: string;
}

export interface PanelHidden {
  end0: number;
  end1: number;
  side0: number;
  side1: number;
}

export interface CostBreakdown {
  panels: number;
  /** суммарная площадь панелей, м² */
  panelAreaSqm: number;
  jointsL: number;
  jointsT: number;
  jointsX: number;
  cuts: number;
  total: number;
}

export interface Prices {
  perSqm: number;
  jointL: number;
  jointT: number;
  jointX: number;
  perCut: number;
}

export interface CutListPanel {
  id: string;
  length: number;
  width: number;
  qty: number;
}
