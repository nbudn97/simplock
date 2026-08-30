import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { useScene } from './sceneStore';
import { v3, dist, quatFromBasis } from '../engine/math';
import { jointGripPoint, rotateLocal, isSeatedIn } from '../engine/snapping';
import { JOINT_DEFS } from '../engine/constants';
import type { Joint } from '../engine/types';

// фикстура = снимок библиотеки: модель «Test» (32 панели, 70 крепежей) хранится
// в НЕпочиненном виде — S-пазы j274/j275 пусты, это регрессионный сценарий фикса
const testData = () => {
  const path = ['src/__fixtures__/library.fixture.json', '__fixtures__/library.fixture.json'].find(existsSync)!;
  const lib = JSON.parse(readFileSync(path, 'utf-8')) as { name: string; panels: unknown[]; joints: unknown[] }[];
  const item = lib.find((x) => x.name === 'Test');
  if (!item) throw new Error('Test item not found in library fixture');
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

const load = () => {
  useScene.getState().clearAll();
  useScene.getState().loadFromFile(testData() as never);
};

/** вертикальная стенка: длина вверх (Y), ширина по Z, толщина по X */
const WALL_ROT = quatFromBasis(v3(0, 1, 0), v3(0, 0, 1), v3(1, 0, 0));

describe('flipJoint: разворот T с занятыми соосными пазами (L/R)', () => {
  it('T с гостем в R флипуется: посадки L/R целы, разворот туда-обратно возвращает ориентацию', () => {
    const s = useScene.getState();
    // стенки-продолжения: w2 стоит напротив R-паза будущего T (зазор 30 мм)
    const w1 = s.addPanel(400, 400, v3(0, 200, 0), WALL_ROT);
    const w2 = s.addPanel(400, 400, v3(0, 630, 0), WALL_ROT);
    const jid = s.mountJoint('T', w1, 1)!;
    const st = useScene.getState();
    const j0 = st.joints[jid];
    expect(j0.slots.R.occupiedBy?.panelId).toBe(w2);

    const rot0 = j0.rotation;
    const pos0 = j0.position;
    useScene.getState().flipJoint(jid);
    const j1 = useScene.getState().joints[jid];
    expect(j1.rotation).not.toEqual(rot0);
    // соосная пара не «уехала»: хост и гость остались на своих упорах
    expect(j1.slots.L.occupiedBy?.panelId).toBe(w1);
    expect(j1.slots.R.occupiedBy?.panelId).toBe(w2);
    expect(isSeatedIn(j1, 'L', useScene.getState().panels[w1])).toBe(true);
    expect(isSeatedIn(j1, 'R', useScene.getState().panels[w2])).toBe(true);

    // обратный разворот возвращает исходную ориентацию и позицию
    useScene.getState().flipJoint(jid);
    const j2 = useScene.getState().joints[jid];
    expect(j2.rotation.x).toBeCloseTo(rot0.x, 8);
    expect(j2.rotation.y).toBeCloseTo(rot0.y, 8);
    expect(j2.rotation.z).toBeCloseTo(rot0.z, 8);
    expect(j2.rotation.w).toBeCloseTo(rot0.w, 8);
    expect(dist(j2.position, pos0)).toBeLessThan(1e-6);
  });

  it('X с занятым перпендикулярным пазом флип отклоняет (регрессия guard, модель Test)', () => {
    load();
    const s = useScene.getState();
    // j157: X на верхнем ребре p145, PY занят p165 — разворот увёл бы PY/NY
    const jid = 'j157';
    const rotBefore = s.joints[jid].rotation;
    expect(s.joints[jid].slots.PY.occupiedBy?.panelId).toBe('p165');
    useScene.getState().flipJoint(jid);
    expect(useScene.getState().joints[jid].rotation).toEqual(rotBefore);
  });
});

describe('модель «Test» из библиотеки: j274/j275 должны держать p145 в S', () => {
  it('загрузка не ломает привязку; S j274/j275 свободны (регрессионное состояние)', () => {
    load();
    const st = useScene.getState();
    expect(st.panels['p145']).toBeDefined();
    expect(st.joints['j274']).toBeDefined();
    expect(st.joints['j275']).toBeDefined();
    for (const j of Object.values(st.joints)) {
      expect(hostGripOnEdge(j), `hostGripOnEdge(${j.id})`).toBeLessThan(0.1);
    }
    expect(st.joints['j274'].slots.S.occupiedBy).toBeNull();
    expect(st.joints['j275'].slots.S.occupiedBy).toBeNull();
  });

  it('флип j274: соосные p225/p264 сидят дальше, S заявляет стоящую p145 (задняя кромка)', () => {
    load();
    const s = useScene.getState();
    const j0 = s.joints['j274'];
    const rot0 = j0.rotation;
    expect(j0.position.z).toBeCloseTo(199, 1);
    expect(j0.slots.S.occupiedBy).toBeNull();

    useScene.getState().flipJoint('j274');
    const j1 = useScene.getState().joints['j274'];
    expect(j1.rotation).not.toEqual(rot0);
    // флип двигает тело на +32 по Z: S-упор встаёт на заднюю кромку p145 (z=200)
    expect(j1.position.z).toBeCloseTo(231, 1);
    // соосная пара цела
    expect(j1.slots.L.occupiedBy?.panelId).toBe('p225');
    expect(j1.slots.R.occupiedBy?.panelId).toBe('p264');
    expect(isSeatedIn(j1, 'R', s.panels['p264'])).toBe(true);
    // центральный паз занялся p145 (ребро 2 = задняя кромка z=200)
    expect(j1.slots.S.occupiedBy).toEqual({ panelId: 'p145', edge: 2 });
    expect(isSeatedIn(j1, 'S', s.panels['p145'])).toBe(true);
  });

  it('оба крепежа j274/j275 после флипа держат p145 — пара на заднюю кромку', () => {
    load();
    useScene.getState().flipJoint('j274');
    useScene.getState().flipJoint('j275');
    const st = useScene.getState();
    for (const jid of ['j274', 'j275']) {
      const j = st.joints[jid];
      expect(j.slots.S.occupiedBy).toEqual({ panelId: 'p145', edge: 2 });
      expect(isSeatedIn(j, 'S', st.panels['p145'])).toBe(true);
      expect(isSeatedIn(j, 'R', st.panels['p264'])).toBe(true);
      expect(hostGripOnEdge(j)).toBeLessThan(0.1);
    }
  });

  it('флип с занятым S блокируется; undo — единый откат к загруженному состоянию', () => {
    load();
    const s = useScene.getState();
    useScene.getState().flipJoint('j274');
    expect(useScene.getState().joints['j274'].slots.S.occupiedBy).toEqual({ panelId: 'p145', edge: 2 });

    // обратный разворот увёл бы S от p145 — guard блокирует (паз занят)
    const rot = useScene.getState().joints['j274'].rotation;
    useScene.getState().flipJoint('j274');
    expect(useScene.getState().joints['j274'].rotation).toEqual(rot);

    // undo: один шаг истории — возврат к загруженному состоянию (S свободен)
    useScene.getState().undo();
    expect(useScene.getState().joints['j274'].slots.S.occupiedBy).toBeNull();
    expect(useScene.getState().joints['j274'].position.z).toBeCloseTo(199, 1);
  });

  it('T с занятым перпендикулярным пазом S по-прежнему блокирует разворот', () => {
    load();
    const s = useScene.getState();
    // j141: T на нижней полке, S держит p145 (нижняя кромка) — разворот увёл бы паз
    const jid = 'j141';
    const rotBefore = s.joints[jid].rotation;
    expect(s.joints[jid].slots.S.occupiedBy?.panelId).toBe('p145');
    useScene.getState().flipJoint(jid);
    expect(useScene.getState().joints[jid].rotation).toEqual(rotBefore);
  });
});