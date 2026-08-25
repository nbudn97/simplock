import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { useScene } from './sceneStore';
import { guestEdgeAt, jointGripPoint, rotateLocal } from '../engine/snapping';
import { worldSlots } from '../engine/joints';
import { validateScene } from '../engine/validation';
import { JOINT_DEFS } from '../engine/constants';
import { dist } from '../engine/math';
import type { Joint } from '../engine/types';

// фикстура = снимок библиотеки; обновлять копированием осознанно, канонические тесты привязаны к моделям внутри
const libData = () => {
  const path = ['src/__fixtures__/library.fixture.json', '__fixtures__/library.fixture.json'].find(existsSync)!;
  return JSON.parse(readFileSync(path, 'utf-8')) as { name: string; panels: unknown[]; joints: unknown[] }[];
};

const hostGripOnEdge = (j: Joint) => {
  const hostId = j.hostEdgeKey.split(':')[0];
  const host = useScene.getState().panels[hostId];
  if (!host) return Infinity;
  const grip = jointGripPoint(j, host);
  const def = JOINT_DEFS[j.type];
  const hostSlot = def.slots.find((s) => s.id === def.hostSlotId)!;
  const snap = rotateLocal(j.rotation, hostSlot.snapPoint);
  return dist(grip, { x: j.position.x + snap.x, y: j.position.y + snap.y, z: j.position.z + snap.z });
};

const worstGrip = () => {
  let worst = 0;
  for (const j of Object.values(useScene.getState().joints)) worst = Math.max(worst, hostGripOnEdge(j));
  return worst;
};

describe('регрессия всех моделей библиотеки', () => {
  const lib = libData();
  for (const item of lib) {
    it(`${item.name}: загрузка + ресайз стенки и полки не разваливают привязку`, () => {
      const s = useScene.getState();
      s.clearAll();
      s.loadFromFile({ panels: item.panels, joints: item.joints } as never);
      const panels = Object.values(useScene.getState().panels) as { id: string; actual: { length: number; width: number }; position: { x: number; y: number; z: number }; rotation: { x: number; y: number; w: number } }[];
      expect(worstGrip()).toBeLessThan(0.1);

      // валидация сохранённой модели: ни одной конфликтной посадки
      const st = useScene.getState();
      const conflicts = validateScene(st.panels, st.joints).filter((i) => i.kind === 'seat-conflict');
      expect(conflicts.map((i) => i.message), `${item.name}: ${conflicts.map((c) => c.message).join('; ')}`).toEqual([]);

      // вертикальная стенка (толщина по X) — ресайз длины
      const wall = panels.find((p) => Math.abs(rotateLocal(p.rotation as never, { x: 1, y: 0, z: 0 }).y) < 0.1 && p.actual.length === 400 && p.position.y > 100);
      if (wall) {
        useScene.getState().resizePanel(wall.id, 500, 400);
        expect(worstGrip(), `стенка ${wall.id}`).toBeLessThan(0.5);
      }

      // горизонтальная полка — ресайз длины
      const shelf = Object.values(useScene.getState().panels).find((p) => {
        const ax = rotateLocal(p.rotation as never, { x: 0, y: 1, z: 0 });
        return Math.abs(ax.y) > 0.9 && p.actual.length === 400 && p.position.y < 500;
      }) as { id: string } | undefined;
      if (shelf) {
        useScene.getState().resizePanel(shelf.id, 500, 400);
        expect(worstGrip(), `полка ${shelf.id}`).toBeLessThan(0.5);
      }
    });
  }

  it('все модели: записанное ребро паза совпадает с геометрией упора', () => {
    const bad: string[] = [];
    for (const item of lib) {
      const s = useScene.getState();
      s.clearAll();
      s.loadFromFile({ panels: item.panels, joints: item.joints } as never);
      const st = useScene.getState();
      for (const j of Object.values(st.joints)) {
        const hostSlotId = JOINT_DEFS[j.type].hostSlotId;
        for (const ws of worldSlots(j)) {
          const slot = j.slots[ws.def.id];
          if (ws.def.id === hostSlotId || !slot?.occupiedBy) continue;
          const g = st.panels[slot.occupiedBy.panelId];
          if (!g) continue;
          const edge = guestEdgeAt(g, ws.snapPoint);
          // null — панель не на упоре («замороженная» ручная посадка), ребро не проверяем
          if (edge === null || edge === slot.occupiedBy.edge) continue;
          bad.push(`${item.name} ${j.id}.${ws.def.id} (${g.id}): записано e${slot.occupiedBy.edge}, геометрия e${edge}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('Стеллаж 2х2: ремонт при загрузке — верхние T занимают пазы стоящими p28/p22', () => {
    const item = lib.find((i) => i.name.includes('2х2'));
    expect(item).toBeDefined();
    const s = useScene.getState();
    s.clearAll();
    s.loadFromFile({ panels: item!.panels, joints: item!.joints } as never);
    const st = useScene.getState();

    for (const jid of ['j29', 'j30']) {
      const j = st.joints[jid];
      expect(j, jid).toBeDefined();
      expect(j.type).toBe('T');
      // до фикса в сохранённой модели R/S были пусты при стоящих панелях
      expect(j.slots.R.occupiedBy?.panelId, `${jid}.R`).toBe('p28');
      expect(j.slots.S.occupiedBy?.panelId, `${jid}.S`).toBe('p22');
    }

    // и валидация после ремонта чистая (без конфликтных посадок)
    const conflicts = validateScene(st.panels, st.joints).filter((i) => i.kind === 'seat-conflict');
    expect(conflicts.map((i) => i.message)).toEqual([]);
  });

  it('Тумба 2х1: ремонт при загрузке — j56–j59 занимают паз B боковым захватом p55', () => {
    const item = lib.find((i) => i.name.includes('2х1'));
    expect(item).toBeDefined();
    const s = useScene.getState();
    s.clearAll();
    const posBefore = JSON.stringify((item!.panels as { id: string }[]).find((p) => p.id === 'p55'));
    s.loadFromFile({ panels: item!.panels, joints: item!.joints } as never);
    const st = useScene.getState();

    for (const jid of ['j56', 'j57', 'j58', 'j59']) {
      const j = st.joints[jid];
      expect(j, jid).toBeDefined();
      // до фикса B был пуст: упор лежит на продольной кромке p55, а не на торце
      expect(j.slots.B.occupiedBy?.panelId, `${jid}.B`).toBe('p55');
    }

    // валидация чиста и панель не сдвинулась ремонтом
    const issues = validateScene(st.panels, st.joints);
    expect(issues.map((i) => i.message)).toEqual([]);
    expect(JSON.stringify(st.panels['p55'])).toBe(posBefore);

    // ресайз полки p44 туда-обратно: боковой захват не телепортирует p55,
    // все крепежи остаются на рёбрах
    useScene.getState().resizePanel('p44', 600, 400);
    expect(worstGrip()).toBeLessThan(0.5);
    const mid = JSON.stringify(useScene.getState().panels['p55']);
    void mid;
    useScene.getState().resizePanel('p44', 500, 400);
    expect(worstGrip()).toBeLessThan(0.5);
    const after = useScene.getState().panels['p55'];
    expect(after.actual.width, 'ширина p55 возвращается').toBe(500);
    const dist2 = Math.hypot(
      after.position.x - (-350),
      after.position.y - 703,
      after.position.z - 215,
    );
    expect(dist2, 'p55 возвращается на место').toBeLessThan(1);
    const conflicts2 = validateScene(useScene.getState().panels, useScene.getState().joints).filter((i) => i.kind === 'seat-conflict');
    expect(conflicts2.map((i) => i.message)).toEqual([]);
  });
});