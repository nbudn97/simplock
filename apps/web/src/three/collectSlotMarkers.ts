import type { Joint, V3 } from '../engine/types';
import { JOINT_DEFS } from '../engine/constants';
import { worldSlots } from '../engine/joints';

export interface SlotMarker {
  jointId: string;
  slotId: string;
  /** точка упора паза в мировых координатах */
  pos: V3;
  /** направление входа паза (куда выходит панель) */
  dir: V3;
}

export interface SlotMarkerSets {
  /** свободные пазы (не хост) — зелёные конусы «сюда можно вставить панель» */
  free: SlotMarker[];
  /** занятые не-хост пазы — мелкие тёмные конусы */
  occupied: SlotMarker[];
}

/**
 * Маркеры состояния пазов всех крепежей сцены. Хост-паз не маркируется:
 * его панель и так видна, а конус на ребре только мешал бы выбору крепежа.
 */
export function collectSlotMarkers(joints: Record<string, Joint>): SlotMarkerSets {
  const out: SlotMarkerSets = { free: [], occupied: [] };
  for (const j of Object.values(joints)) {
    const hostSlotId = JOINT_DEFS[j.type].hostSlotId;
    for (const ws of worldSlots(j)) {
      if (ws.def.id === hostSlotId) continue;
      const slot = j.slots[ws.def.id];
      const marker: SlotMarker = {
        jointId: j.id,
        slotId: ws.def.id,
        pos: ws.snapPoint,
        dir: ws.entry,
      };
      if (slot?.occupiedBy) out.occupied.push(marker);
      else out.free.push(marker);
    }
  }
  return out;
}
