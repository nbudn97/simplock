import { describe, it, expect, beforeEach } from 'vitest';
import { qID, v3, quatFromAxisAngle, dot } from './math';
import { worldSlots } from './joints';
import { mountJointOnEdge, type MountHint } from './snapping';
import { panelEdges } from './panelGeometry';
import { useScene } from '../store/sceneStore';
import type { Joint, JointType, Panel, V3 } from './types';

let counter = 1;
const panel = (length: number, width: number, position = v3(0, 8, 0), rotation = qID()): Panel => ({
  id: `p${counter++}`,
  actual: { length, width },
  thickness: 16,
  position,
  rotation,
});

/** горизонтальная полка: длина по X, ширина (глубина) по Z, толщина по Y */
const shelf = (length = 500, width = 400, position = v3(0, 8, 0)) =>
  panel(length, width, position, quatFromAxisAngle(v3(1, 0, 0), 90));

function mount(type: JointType, host: Panel, edge: number, hint?: MountHint) {
  const res = mountJointOnEdge(type, host, edge, { joints: {}, jointsByEdge: {} }, undefined, hint);
  expect('error' in res).toBe(false);
  if ('error' in res) throw new Error(res.error);
  return res.joint;
}

/** мировое направление entry свободного паза B у L-крепежа с данным поворотом */
const freeBEntryWorld = (rotation: Joint['rotation']): V3 =>
  worldSlots({
    id: 'jT',
    type: 'L',
    position: v3(),
    rotation,
    plane: 'XY',
    hostEdgeKey: 'p:e1',
    slots: {},
    edgeT: 0,
  }).find((s) => s.def.id === 'B')!.entry;

describe('умная сторона свободных пазов при ручной установке крепежа', () => {
  it('пустая сцена — прежнее поведение: свободный паз вверх, причина не указана', () => {
    const p = shelf();
    const j = mount('L', p, 1, { panels: [] });
    expect(dot(freeBEntryWorld(j.rotation), v3(0, 1, 0))).toBeCloseTo(1, 6);
    expect(j.flipReason).toBeNull();

    const j2 = mount('L', p, 1);
    expect(dot(freeBEntryWorld(j2.rotation), v3(0, 1, 0))).toBeCloseTo(1, 6);
    expect(j2.flipReason).toBeNull();
  });

  it('над торцом уже стоит стенка — крепеж автоматически разворачивается пазами вниз', () => {
    const p = shelf();
    const edge = panelEdges(p)[1];
    // стенка над местом установки перекрывает пробу места вверх от упора свободного паза
    const wall = panel(
      400,
      100,
      v3(edge.start.x + 15, 300, edge.start.z + 12.5),
      quatFromAxisAngle(v3(0, 0, 1), 90),
    );
    const j = mount('L', p, 1, { panels: [p, wall] });
    expect(j.flipReason).toBe('blocked');
    expect(dot(freeBEntryWorld(j.rotation), v3(0, 1, 0))).toBeCloseTo(-1, 6);
  });

  it('камера снизу — свободные пазы смотрят на зрителя (вниз)', () => {
    const p = shelf();
    const edge = panelEdges(p)[1];
    const viewFrom = v3(edge.start.x - 500, -800, edge.start.z);
    const j = mount('L', p, 1, { viewFrom, panels: [p] });
    expect(['blocked', 'camera']).toContain(j.flipReason);
    expect(dot(freeBEntryWorld(j.rotation), v3(0, 1, 0))).toBeCloseTo(-1, 6);
  });

  it('камера сверху — пазы вверх даже с подсказкой', () => {
    const p = shelf();
    const edge = panelEdges(p)[1];
    const viewFrom = v3(edge.start.x - 300, 900, edge.start.z);
    const j = mount('L', p, 1, { viewFrom, panels: [p] });
    expect(dot(freeBEntryWorld(j.rotation), v3(0, 1, 0))).toBeCloseTo(1, 6);
  });

  it('занятое место важнее стороны зрителя: камера снизу, но и стенка снизу — пазы вверх', () => {
    const p = shelf();
    const edge = panelEdges(p)[1];
    // зеркальная стенка ПОД местом установки перекрывает вставку вниз
    const wall = panel(
      400,
      100,
      v3(edge.start.x + 15, -250, edge.start.z + 12.5),
      quatFromAxisAngle(v3(0, 0, 1), 90),
    );
    // камера тоже снизу — но туда места нет, побеждает проверка занятости
    const viewFrom = v3(edge.start.x - 500, -800, edge.start.z);
    const j = mount('L', p, 1, { viewFrom, panels: [p, wall] });
    expect(j.flipReason).toBe('blocked');
    expect(dot(freeBEntryWorld(j.rotation), v3(0, 1, 0))).toBeCloseTo(1, 6);
  });
});

describe('sceneStore.mountJoint — интеграция умного разворота', () => {
  beforeEach(() => {
    useScene.getState().clearAll();
  });

  function addShelfAtOrigin(): string {
    const id = useScene.getState().addPanel(500, 400);
    useScene.setState((st) => ({
      panels: { ...st.panels, [id]: { ...st.panels[id], position: v3(0, 8, 0) } },
    }));
    return id;
  }

  it('стенка сверху над торцом — тост о зеркальном развороте, паз смотрит вниз', () => {
    const sid = addShelfAtOrigin();
    const edge = panelEdges(useScene.getState().panels[sid])[1];
    useScene.getState().addPanel(
      400,
      100,
      v3(edge.start.x + 15, 300, edge.start.z + 12.5),
      quatFromAxisAngle(v3(0, 0, 1), 90),
    );

    const jid = useScene.getState().mountJoint('L', sid, 1);
    expect(jid).not.toBeNull();
    const st = useScene.getState();
    expect(st.message).toContain('развернут');
    expect(dot(freeBEntryWorld(st.joints[jid!].rotation), v3(0, 1, 0))).toBeCloseTo(-1, 6);
  });

  it('на пустой сцене поведение не меняется: паз вверх, без тоста о развороте', () => {
    const shelfId = addShelfAtOrigin();
    const jid = useScene.getState().mountJoint('L', shelfId, 1);
    expect(jid).not.toBeNull();
    const st = useScene.getState();
    expect(st.message ?? '').not.toContain('развернут');
    expect(dot(freeBEntryWorld(st.joints[jid!].rotation), v3(0, 1, 0))).toBeCloseTo(1, 6);
  });
});
