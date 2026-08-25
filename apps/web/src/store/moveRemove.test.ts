import { describe, it, expect, beforeEach } from 'vitest';
import { useScene } from './sceneStore';
import { jointGripPoint, rotateLocal } from '../engine/snapping';
import { panelEdges } from '../engine/panelGeometry';
import { validateScene } from '../engine/validation';
import { JOINT_DEFS, PANEL_CAP } from '../engine/constants';
import { v3, dist } from '../engine/math';
import type { Joint } from '../engine/types';

/** Синтетические сборки этих тестов держат стык одним крепежом — предупреждение
 *  «стык на одном крепеже» (HISTORY §48–49) здесь ожидаемо и из проверки исключается. */
const issuesNoSingle = (...args: Parameters<typeof validateScene>) =>
  validateScene(...args).filter((i) => i.kind !== 'single-joint-junction');

const worstGrip = () => {
  let worst = 0;
  for (const j of Object.values(useScene.getState().joints)) {
    const hostId = j.hostEdgeKey.split(':')[0];
    const host = useScene.getState().panels[hostId];
    if (!host) return Infinity;
    const def = JOINT_DEFS[j.type];
    const snap = rotateLocal(j.rotation, def.slots.find((s) => s.id === def.hostSlotId)!.snapPoint);
    const grip = jointGripPoint(j, host);
    worst = Math.max(worst, dist(grip, { x: j.position.x + snap.x, y: j.position.y + snap.y, z: j.position.z + snap.z }));
  }
  return worst;
};

/** полка + L на ребре e1 + стенка в свободном пазу B (+ опционально T сверху и продолжение).
 *  Возвращает id полки, стенки, продолжения и L-крепежа. */
function buildShelfWithWall(withTier: boolean): { shelf: string; wall: string; top: string | null; lj: string } {
  const s = useScene.getState();
  const shelf = s.addPanel(500, 400);
  s.mountJoint('L', shelf, 1);
  const lj = Object.keys(useScene.getState().joints)[0];
  const wall = s.addPanel(400, 400); // встаёт в свободный паз B
  expect(useScene.getState().joints[lj].slots.B.occupiedBy?.panelId).toBe(wall);
  let top: string | null = null;
  if (withTier) {
    useScene.getState().mountJoint('T', wall, 1); // хост-паз L держит стенку
    const tj = Object.keys(useScene.getState().joints).find((k) => k !== lj)!;
    expect(useScene.getState().joints[tj].type).toBe('T');
    top = s.addPanel(500, 400); // продолжение в свободном пазу T
    const tjFinal = useScene.getState().joints[tj];
    expect(Object.values(tjFinal.slots).some((sl) => sl.occupiedBy?.panelId === top)).toBe(true);
  }
  return { shelf, wall, top, lj };
}

describe('перетаскивание панели несёт соединённое (физическая модель)', () => {
  beforeEach(() => {
    useScene.getState().clearAll();
  });

  it('перемещение полки тянет стенку и верхний ярус транзитивно, заявки и валидация чисты', () => {
    const { shelf, wall, top } = buildShelfWithWall(true);
    const st0 = useScene.getState();
    const before = {
      wall: { ...st0.panels[wall].position },
      top: top ? { ...st0.panels[top].position } : null,
    };

    useScene.getState().movePanel(shelf, { ...st0.panels[shelf].position, y: st0.panels[shelf].position.y + 50 });
    const st1 = useScene.getState();

    expect(st1.panels[wall].position.y - before.wall.y).toBeCloseTo(50, 4);
    expect(st1.panels[wall].position.x).toBeCloseTo(before.wall.x, 4);
    if (top && before.top) {
      expect(st1.panels[top].position.y - before.top.y).toBeCloseTo(50, 4);
      expect(st1.panels[top].position.x).toBeCloseTo(before.top.x, 4);
    }
    // все крепежи остались на рёбрах, заявки целы
    expect(worstGrip()).toBeLessThan(0.5);
    expect(issuesNoSingle(st1.panels, st1.joints)).toEqual([]);
  });

  it('скольжение гостя вдоль паза сохраняет заявку; оттаскивание в сторону снимает её', () => {
    const { wall, lj } = buildShelfWithWall(false);
    const j = useScene.getState().joints[lj];
    const sdB = JOINT_DEFS.L.slots.find((x) => x.id === 'B')!;
    const run = rotateLocal(j.rotation, sdB.run);

    // вдоль паза панель свободна — посадка не рвётся
    const pos = useScene.getState().panels[wall].position;
    useScene.getState().movePanel(wall, { x: pos.x + run.x * 60, y: pos.y + run.y * 60, z: pos.z + run.z * 60 });
    let st = useScene.getState();
    expect(st.joints[lj].slots.B.occupiedBy?.panelId).toBe(wall);
    expect(issuesNoSingle(st.panels, st.joints)).toEqual([]);

    // прочь от крепежа — заявка честно снимается, конфликтов нет
    useScene.getState().movePanel(wall, v3(2000, 8, 2000));
    st = useScene.getState();
    expect(st.joints[lj].slots.B.occupiedBy).toBeNull();
    expect(validateScene(st.panels, st.joints).filter((i) => i.kind === 'seat-conflict')).toEqual([]);
    // полка с крепежом на месте
    expect(worstGrip()).toBeLessThan(0.5);
  });

  it('undo после перетаскивания возвращает всю сборку', () => {
    const { shelf, wall } = buildShelfWithWall(false);
    const st0 = useScene.getState();
    const wallBefore = JSON.stringify(st0.panels[wall]);
    const jointsBefore = JSON.stringify(st0.joints);

    // как applyPendingMove: ленивая точка отката перед первой мутацией перетаскивания
    useScene.getState().markHistoryPoint();
    useScene.getState().movePanel(shelf, { ...st0.panels[shelf].position, x: st0.panels[shelf].position.x + 120 });
    useScene.getState().undo();

    const st2 = useScene.getState();
    expect(JSON.stringify(st2.panels[wall])).toBe(wallBefore);
    expect(JSON.stringify(st2.joints)).toBe(jointsBefore);
  });
});

describe('удаление панели не уничтожает чужой крепёж', () => {
  beforeEach(() => {
    useScene.getState().clearAll();
  });

  it('удаление гостя сохраняет крепёж на ребре хозяина со свободным пазом', () => {
    const { shelf, wall, lj } = buildShelfWithWall(false);
    useScene.getState().removePanel(wall);
    const st = useScene.getState();
    expect(st.joints[lj], 'крепёж остался на ребре полки').toBeDefined();
    expect(st.joints[lj].slots.A.occupiedBy?.panelId).toBe(shelf);
    expect(st.joints[lj].slots.B.occupiedBy).toBeNull();
    expect(st.jointsByEdge[`${shelf}:e1`]).toContain(lj);
    expect(validateScene(st.panels, st.joints)).toEqual([]);
  });

  it('удаление хоста уносит его крепежи, гости остаются на местах без заявок', () => {
    const { shelf, wall, lj } = buildShelfWithWall(false);
    useScene.getState().removePanel(shelf);
    const st = useScene.getState();
    expect(st.joints[lj]).toBeUndefined();
    expect(st.panels[wall]).toBeDefined();
    // стенка осталась одна на сцене — это чистый старт, не предупреждение
    expect(validateScene(st.panels, st.joints)).toEqual([]);
  });

  it('удаление одной панели из X-креста сохраняет крепёж и остальных гостей', () => {
    const s = useScene.getState();
    const shelf = s.addPanel(500, 400);
    const jid = s.mountJoint('X', shelf, 1)!;
    const j = useScene.getState().joints[jid];
    const defX = JOINT_DEFS.X;

    // три синтетических гостя по каноническим упорам свободных пазов
    const guests: Record<string, { position: { x: number; y: number; z: number } }> = {};
    const claims: Record<string, { id: string; occupiedBy: { panelId: string; edge: number } | null }> = {};
    let n = 0;
    for (const sd of defX.slots) {
      if (sd.id === defX.hostSlotId) continue;
      n += 1;
      const id = `px${n}`;
      const stopW = rotateLocal(j.rotation, sd.snapPoint);
      const entryW = rotateLocal(j.rotation, sd.entry);
      guests[id] = {
        position: {
          x: j.position.x + stopW.x + entryW.x * 150,
          y: j.position.y + stopW.y + entryW.y * 150,
          z: j.position.z + stopW.z + entryW.z * 150,
        },
      };
      claims[sd.id] = { id: sd.id, occupiedBy: { panelId: id, edge: 3 } };
    }
    const ids = Object.keys(guests);

    useScene.setState((st) => ({
      panels: {
        ...st.panels,
        ...Object.fromEntries(
          ids.map((id) => [
            id,
            { id, actual: { length: 300, width: 300 }, thickness: 16, position: guests[id].position, rotation: st.panels[shelf].rotation },
          ]),
        ),
      },
      joints: { ...st.joints, [jid]: { ...j, slots: { ...j.slots, ...claims } } },
    }));

    useScene.getState().removePanel(ids[0]);
    const st2 = useScene.getState();
    expect(st2.joints[jid], 'крест жив').toBeDefined();
    expect(st2.joints[jid].slots.NX.occupiedBy).toBeNull();
    expect(st2.joints[jid].slots.PY.occupiedBy?.panelId).toBe(ids[1]);
    expect(st2.joints[jid].slots.NY.occupiedBy?.panelId).toBe(ids[2]);
    expect(st2.joints[jid].slots.PX.occupiedBy?.panelId).toBe(shelf);
    const issues = issuesNoSingle(st2.panels, st2.joints);
    expect(issues.filter((i) => i.kind !== 'floating-panel').map((i) => i.message)).toEqual([]);
  });
});

describe('история и лимиты', () => {
  beforeEach(() => {
    useScene.getState().clearAll();
  });

  it('неудачный mountJoint не оставляет точку отката', () => {
    const s = useScene.getState();
    s.addPanel(500, 400);
    const pastAfterAdd = useScene.getState().past.length;
    expect(useScene.getState().mountJoint('L', 'ghost', 0)).toBeNull();
    expect(useScene.getState().past.length).toBe(pastAfterAdd);
    expect(s.mountJoint('L', Object.keys(useScene.getState().panels)[0], 0)).not.toBeNull();
    expect(useScene.getState().past.length).toBe(pastAfterAdd + 1);
  });

  it('очистку сцены отменяет undo — панели и крепежи возвращаются', () => {
    const s = useScene.getState();
    s.loadDemo();
    const demo = JSON.stringify({ panels: useScene.getState().panels, joints: useScene.getState().joints });
    expect(Object.keys(useScene.getState().joints).length).toBeGreaterThan(0);

    useScene.getState().clearAll();
    expect(Object.keys(useScene.getState().panels)).toEqual([]);

    useScene.getState().undo();
    const st = useScene.getState();
    expect(JSON.stringify({ panels: st.panels, joints: st.joints })).toBe(demo);
  });

  it('loadDemo — один шаг истории (clearAll внутри не пишет свою запись)', () => {
    const s = useScene.getState();
    s.addPanel(500, 400);
    const before = JSON.stringify(useScene.getState().panels);
    s.loadDemo();
    expect(JSON.stringify(useScene.getState().panels)).not.toBe(before);

    useScene.getState().undo();
    expect(JSON.stringify(useScene.getState().panels)).toBe(before);
  });

  it('addPanel останавливается на PANEL_CAP и ничего не добавляет', () => {
    const s = useScene.getState();
    while (Object.keys(useScene.getState().panels).length < PANEL_CAP) {
      if (!s.addPanel(100, 100)) break;
    }
    expect(Object.keys(useScene.getState().panels).length).toBe(PANEL_CAP);
    const res = s.addPanel(100, 100);
    expect(res).toBe('');
    expect(Object.keys(useScene.getState().panels).length).toBe(PANEL_CAP);
    expect(useScene.getState().message).toContain('Лимит панелей');
  });

  it('крепежи едут за панелью при перемещении (регресс §5), ровно на дельту', () => {
    const s = useScene.getState();
    const pid = s.addPanel(500, 400);
    s.mountJoint('L', pid, 3);
    s.mountJoint('T', pid, 3);
    const st0 = useScene.getState();
    const before = new Map(Object.entries(st0.joints).map(([id, j]) => [id, { ...j.position }]));
    const start = { ...st0.panels[pid].position };
    const target = v3(120, -80, 40);
    const delta = { x: target.x - start.x, y: target.y - start.y, z: target.z - start.z };

    useScene.getState().movePanel(pid, target);
    const st1 = useScene.getState();
    expect(Object.keys(st1.joints).length).toBe(2);
    const host = st1.panels[pid];
    for (const [id, j] of Object.entries(st1.joints)) {
      const edgeIdx = Number(j.hostEdgeKey.split(':')[1].slice(1));
      const eg = panelEdges(host)[edgeIdx];
      const grip = jointGripPoint(j as Joint, host);
      // хост-паз сидит на ребре
      expect(dist(grip, eg.start)).toBeLessThan(eg.length + 1e-6);
      // и весь крепеж сместился ровно на дельту панели
      const b = before.get(id)!;
      expect(j.position.x - b.x).toBeCloseTo(delta.x, 4);
      expect(j.position.y - b.y).toBeCloseTo(delta.y, 4);
      expect(j.position.z - b.z).toBeCloseTo(delta.z, 4);
    }
  });
});
