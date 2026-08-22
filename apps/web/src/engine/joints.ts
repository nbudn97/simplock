import type { Joint, JointType, SlotDef, V3 } from './types';
import { JOINT_DEFS } from './constants';
import { add, cross, rotateV } from './math';

export interface WorldSlot {
  def: SlotDef;
  run: V3;
  entry: V3;
  snapPoint: V3;
  /** нормаль панели в этом пазу (у каждого паза своя: L — угол куба) */
  normal: V3;
}

export function jointDef(type: JointType) {
  return JOINT_DEFS[type];
}

export const slotNormal = (s: SlotDef): V3 => cross(s.run, s.entry);

export function worldSlots(j: Joint): WorldSlot[] {
  const def = JOINT_DEFS[j.type];
  return def.slots.map((s) => ({
    def: s,
    run: rotateV(j.rotation, s.run),
    entry: rotateV(j.rotation, s.entry),
    snapPoint: add(j.position, rotateV(j.rotation, s.snapPoint)),
    normal: rotateV(j.rotation, slotNormal(s)),
  }));
}

export function freeSlots(j: Joint): string[] {
  return Object.values(j.slots)
    .filter((s) => !s.occupiedBy)
    .map((s) => s.id);
}

export function occupancyCount(j: Joint): number {
  return Object.values(j.slots).filter((s) => s.occupiedBy).length;
}

export function makeJoint(
  id: string,
  type: JointType,
  position: V3,
  rotation: { x: number; y: number; z: number; w: number },
  plane: 'XY' | 'XZ' | 'YZ',
  hostEdgeKey: string,
  hostPanelId: string,
  hostEdge: number,
  edgeT: number,
): Joint {
  const def = JOINT_DEFS[type];
  const slots: Joint['slots'] = {};
  for (const s of def.slots) {
    slots[s.id] = { id: s.id, occupiedBy: null };
  }
  slots[def.hostSlotId].occupiedBy = { panelId: hostPanelId, edge: hostEdge };
  return { id, type, position, rotation, plane, hostEdgeKey, slots, edgeT };
}
