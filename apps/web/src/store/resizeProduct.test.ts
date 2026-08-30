import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { useScene } from './sceneStore';
import { dist } from '../engine/math';
import { jointGripPoint, rotateLocal, isSeatedIn } from '../engine/snapping';
import { validateScene } from '../engine/validation';
import { aabbOf, minAllowedTarget } from '../engine/resize';
import { JOINT_DEFS } from '../engine/constants';
import type { Joint } from '../engine/types';

// фикстура = снимок библиотеки; модели с парными крепежами, щитами и разными ярусами
const fixtureItem = (name: string) => {
  const path = ['src/__fixtures__/library.fixture.json', '__fixtures__/library.fixture.json'].find(existsSync)!;
  const lib = JSON.parse(readFileSync(path, 'utf-8')) as { name: string; panels: unknown[]; joints: unknown[] }[];
  const item = lib.find((x) => x.name === name);
  if (!item) throw new Error(`модель ${name} не найдена в фикстуре`);
  return { panels: item.panels, joints: item.joints };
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

const extent = (axis: 'X' | 'Y' | 'Z') => {
  const b = aabbOf(useScene.getState().panels);
  const idx = axis === 'X' ? 0 : axis === 'Y' ? 1 : 2;
  return b.max[idx] - b.min[idx];
};

const centerOf = (axis: 'X' | 'Y' | 'Z') => {
  const b = aabbOf(useScene.getState().panels);
  const idx = axis === 'X' ? 0 : axis === 'Y' ? 1 : 2;
  return (b.min[idx] + b.max[idx]) / 2;
};

const load = (name: string) => {
  useScene.getState().clearAll();
  useScene.getState().loadFromFile(fixtureItem(name) as never);
};

/** инварианты после изменения габарита: привязки, посадки, валидация */
const assertBindingsIntact = (jointsBefore: Record<string, Joint>) => {
  const st = useScene.getState();
  const seen = new Set<string>();
  for (const [jid, j] of Object.entries(st.joints)) {
    expect(hostGripOnEdge(j), `hostGripOnEdge(${jid})`).toBeLessThan(0.1);
    const def = JOINT_DEFS[j.type];
    for (const [slotId, slot] of Object.entries(j.slots)) {
      if (slotId === def.hostSlotId || !slot.occupiedBy) continue;
      const g = st.panels[slot.occupiedBy.panelId];
      if (!g) continue;
      // гость, сидевший до операции, обязан сидеть и после
      const before = jointsBefore[jid]?.slots[slotId];
      if (before?.occupiedBy?.panelId === slot.occupiedBy.panelId && isSeatedIn(jointsBefore[jid], slotId, g, 8)) {
        expect(isSeatedIn(j, slotId, g), `isSeatedIn(${jid}:${slotId} → ${g.id})`).toBe(true);
        seen.add(`${jid}:${slotId}`);
      }
    }
  }
  expect(seen.size).toBeGreaterThan(0);
  expect(validateScene(st.panels, st.joints), 'валидация чиста').toEqual([]);
};

describe('resizeProductAxis — редактируемые габаритные размеры (§73)', () => {
  it('Test2: X +200 — точный габарит, симметрия от центра, привязки целы, Y/Z не тронуты', () => {
    load('Test2');
    const exX = extent('X');
    const exY = extent('Y');
    const exZ = extent('Z');
    const cx = centerOf('X');
    const maxBefore = aabbOf(useScene.getState().panels).max[0];
    const minBefore = aabbOf(useScene.getState().panels).min[0];
    const jointsBefore = JSON.parse(JSON.stringify(useScene.getState().joints)) as Record<string, Joint>;

    useScene.getState().resizeProductAxis('X', exX + 200);

    expect(extent('X')).toBeCloseTo(exX + 200, 0); // точное значение (±0.5)
    expect(extent('Y')).toBeCloseTo(exY, 0);
    expect(extent('Z')).toBeCloseTo(exZ, 0);
    // симметрия: центр неподвижен, края на ±100
    expect(centerOf('X')).toBeCloseTo(cx, 0);
    const b = aabbOf(useScene.getState().panels);
    expect(b.max[0] - maxBefore).toBeCloseTo(100, 0);
    expect(b.min[0] - minBefore).toBeCloseTo(-100, 0);
    assertBindingsIntact(jointsBefore);
  });

  it('Test2: X −200 (уменьшение) — те же инварианты', () => {
    load('Test2');
    const exX = extent('X');
    const maxBefore = aabbOf(useScene.getState().panels).max[0];
    const jointsBefore = JSON.parse(JSON.stringify(useScene.getState().joints)) as Record<string, Joint>;

    useScene.getState().resizeProductAxis('X', exX - 200);

    expect(extent('X')).toBeCloseTo(exX - 200, 0);
    const b = aabbOf(useScene.getState().panels);
    expect(b.max[0] - maxBefore).toBeCloseTo(-100, 0);
    assertBindingsIntact(jointsBefore);
  });

  it('Test2: Y +200 и Z +150 — вертикаль и глубина', () => {
    load('Test2');
    const exY = extent('Y');
    const jointsBefore = JSON.parse(JSON.stringify(useScene.getState().joints)) as Record<string, Joint>;
    useScene.getState().resizeProductAxis('Y', exY + 200);
    expect(extent('Y')).toBeCloseTo(exY + 200, 0);
    assertBindingsIntact(jointsBefore);

    load('Test2');
    const exZ = extent('Z');
    const jointsBefore2 = JSON.parse(JSON.stringify(useScene.getState().joints)) as Record<string, Joint>;
    useScene.getState().resizeProductAxis('Z', exZ + 150);
    expect(extent('Z')).toBeCloseTo(exZ + 150, 0);
    assertBindingsIntact(jointsBefore2);
  });

  it('Test2: пропорциональность — панели вдоль оси × одинаковый коэффициент, толщина 16 не меняется', () => {
    load('Test2');
    const exX = extent('X');
    // p265 — задняя панель 600×400, len ∥ X; p228 — 400×400
    const p265 = useScene.getState().panels['p265'];
    const p228 = useScene.getState().panels['p228'];
    expect(p265.actual.length).toBe(600);
    expect(p228.actual.length).toBe(400);
    useScene.getState().resizeProductAxis('X', exX + 300);
    const after265 = useScene.getState().panels['p265'];
    const after228 = useScene.getState().panels['p228'];
    // единый коэффициент растяжимой части: обе панели выросли в одной пропорции
    // (допуск 1e-5: размеры округляются до 0.001 мм — §74)
    const r265 = after265.actual.length / 600;
    const r228 = after228.actual.length / 400;
    expect(r265).toBeCloseTo(r228, 5);
    // коэффициент больше «наивного» target/extent (жёсткие зазоры не тянутся)
    expect(r265).toBeGreaterThan((exX + 300) / exX);
    // p190 — вертикальная стенка, thk ∥ X: толщина остаётся 16, длина (∥ Y) не меняется
    const p190 = useScene.getState().panels['p190'];
    expect(p190.thickness).toBe(16);
    expect(p190.actual.length).toBe(400);
    // позиция p190 масштабируется тем же коэффициентом от центра (гость — точное
    // положение даёт посадка в пазы S, поэтому допуск до 6 мм на возврат зазоров)
    const cx = centerOf('X');
    const before190 = -1195;
    const expectedX = cx + (before190 - cx) * r265;
    expect(Math.abs(p190.position.x - expectedX)).toBeLessThan(6);
  });

  it('Стеллаж_3х3_ЗС2: X +300 — щиты и полки столбцов масштабируются согласованно', () => {
    load('Стеллаж_3х3_ЗС2');
    const exX = extent('X');
    const jointsBefore = JSON.parse(JSON.stringify(useScene.getState().joints)) as Record<string, Joint>;
    useScene.getState().resizeProductAxis('X', exX + 300);
    expect(extent('X')).toBeCloseTo(exX + 300, 0);
    assertBindingsIntact(jointsBefore);
  });

  it('Тумба 2х1: Y +150 — опорные щиты/стенки', () => {
    load('Тумба 2х1');
    const exY = extent('Y');
    const jointsBefore = JSON.parse(JSON.stringify(useScene.getState().joints)) as Record<string, Joint>;
    useScene.getState().resizeProductAxis('Y', exY + 150);
    expect(extent('Y')).toBeCloseTo(exY + 150, 0);
    assertBindingsIntact(jointsBefore);
  });

  it('Стеллаж 3х2: глубина Z 300→400 — панели по ширине ровно 400 (без шума float)', () => {
    load('Стеллаж 3х2');
    const st = useScene.getState();
    // панели с шириной вдоль Z (экстент модели по Z ≈ 300)
    const wideIds = Object.entries(st.panels)
      .filter(([, p]) => {
        const ax = p.rotation;
        // wid ∥ Z — упрощённо по результату масштабирования: у модели все
        // широкие панели 300; проверим по факту после ресайза
        return Math.abs(p.actual.width - 300) < 1e-6;
      })
      .map(([id]) => id);
    expect(wideIds.length).toBeGreaterThan(5);

    const exZ = extent('Z');
    expect(exZ).toBeCloseTo(300, 0);
    const jointsBefore = JSON.parse(JSON.stringify(st.joints)) as Record<string, Joint>;
    useScene.getState().resizeProductAxis('Z', 400);

    expect(extent('Z')).toBeCloseTo(400, 0);
    for (const id of wideIds) {
      expect(useScene.getState().panels[id].actual.width, `ширина ${id} без float-шума`).toBe(400);
    }
    // толщина 16 не тронута
    for (const p of Object.values(useScene.getState().panels)) expect(p.thickness).toBe(16);
    assertBindingsIntact(jointsBefore);
  });

  it('ввод меньше минимального отклоняется — сцена не меняется, сообщение есть', () => {
    load('Test2');
    const before = JSON.stringify(useScene.getState().panels) + '|' + JSON.stringify(useScene.getState().joints);
    const minT = minAllowedTarget(useScene.getState().panels, 'X');
    const v0 = useScene.getState().version;
    useScene.getState().resizeProductAxis('X', minT - 1);
    const after = JSON.stringify(useScene.getState().panels) + '|' + JSON.stringify(useScene.getState().joints);
    expect(after).toBe(before);
    expect(useScene.getState().version).toBe(v0);
    expect(useScene.getState().message).toContain('минимум');
  });

  it('undo — единый откат к исходному состоянию', () => {
    load('Test2');
    const before = JSON.stringify(useScene.getState().panels);
    const exX = extent('X');
    useScene.getState().resizeProductAxis('X', exX + 250);
    expect(extent('X')).toBeCloseTo(exX + 250, 0);
    useScene.getState().undo();
    expect(JSON.stringify(useScene.getState().panels)).toBe(before);
  });
});