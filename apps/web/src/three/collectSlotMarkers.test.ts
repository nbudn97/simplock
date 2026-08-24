import { describe, it, expect, beforeEach } from 'vitest';
import { collectSlotMarkers } from './collectSlotMarkers';
import { useScene } from '../store/sceneStore';
import { JOINT_DEFS } from '../engine/constants';
import { rotateLocal } from '../engine/snapping';

describe('collectSlotMarkers — конусы состояния пазов', () => {
  beforeEach(() => {
    useScene.getState().clearAll();
  });

  it('полка + L без гостей: свободен только паз B, хост-паз не маркируется', () => {
    const s = useScene.getState();
    const shelf = s.addPanel(500, 400);
    useScene.getState().mountJoint('L', shelf, 1);
    const st = useScene.getState();

    const { free, occupied } = collectSlotMarkers(st.joints);
    expect(free.map((m) => m.slotId)).toEqual(['B']);
    expect(occupied).toEqual([]);
    // упор лежит на ребре-хозяине: точка из данных крепежа
    const j = Object.values(st.joints)[0];
    const def = JOINT_DEFS.L;
    const stopW = rotateLocal(j.rotation, def.slots.find((x) => x.id === 'B')!.snapPoint);
    const free0 = free[0];
    expect(Math.hypot(free0.pos.x - (j.position.x + stopW.x), free0.pos.y - (j.position.y + stopW.y), free0.pos.z - (j.position.z + stopW.z))).toBeLessThan(1e-6);
  });

  it('после вставки стенки в паз B: маркер переезжает из свободных в занятые', () => {
    const s = useScene.getState();
    const shelf = s.addPanel(500, 400);
    useScene.getState().mountJoint('L', shelf, 1);
    s.addPanel(400, 400); // встаёт в B
    const st = useScene.getState();
    const wallId = Object.keys(st.panels).find((id) => id !== shelf)!;

    const { free, occupied } = collectSlotMarkers(st.joints);
    expect(free).toEqual([]);
    expect(occupied.length).toBe(1);
    expect(occupied[0].slotId).toBe('B');
    void wallId;
  });
});
