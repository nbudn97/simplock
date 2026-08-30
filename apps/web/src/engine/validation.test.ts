import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { validateScene } from './validation';
import { useScene } from '../store/sceneStore';
import { add as vadd, mulS, v3 } from './math';
import { seatInSlot, rotateLocal } from './snapping';
import { panelEdges } from './panelGeometry';
import { JOINT_DEFS } from './constants';
import type { Joint, Panel } from './types';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

describe('validateScene', () => {
  beforeEach(() => {
    useScene.getState().clearAll();
  });

  it('пустая сцена — проблем нет', () => {
    expect(validateScene({}, {})).toEqual([]);
  });

  it('одиночная панель без крепежей — не предупреждение (нормальный старт)', () => {
    const s = useScene.getState();
    s.addPanel(500, 400);
    const st = useScene.getState();
    expect(validateScene(st.panels, st.joints)).toEqual([]);
  });

  it('висящая панель при наличии соединённых объектов — warn', () => {
    const s = useScene.getState();
    const shelfId = s.addPanel(500, 400);
    s.mountJoint('L', shelfId, 1);
    const st = useScene.getState();
    // чистая сцена из полки с крепежом
    expect(validateScene(st.panels, st.joints)).toEqual([]);

    // «висящая» панель в стороне (в данные напрямую — addPanel вставил бы её в паз)
    const floating: Panel = { ...clone(st.panels[shelfId]), id: 'pX', position: v3(5000, 8, 5000) };
    const issues = validateScene({ ...st.panels, pX: floating }, st.joints);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      level: 'warn',
      kind: 'floating-panel',
      target: { type: 'panel', id: 'pX' },
    });
  });

  it('конфликтная посадка: панель заявлена в двух крепежах торца с противоположным базисом', () => {
    const s = useScene.getState();
    const shelfId = s.addPanel(500, 400);
    const e1 = panelEdges(useScene.getState().panels[shelfId])[1];
    useScene.getState().mountJoint('L', shelfId, 1, e1.start)!;
    useScene.getState().mountJoint('L', shelfId, 1, e1.end)!;
    const jointsBefore = clone(useScene.getState().joints);
    const [j1, j2] = Object.keys(jointsBefore);
    // разворачиваем второй крепёж — его свободный паз смотрит в другую сторону
    useScene.getState().flipJoint(j2);

    // стенку сажаем по базису j1.B и заявляем её же гостем j2.B (как делает claimSlots)
    const seat = seatInSlot(jointsBefore[j1], 'B', 400, null)!;
    const wall: Panel = {
      id: 'pW',
      actual: { length: 400, width: 400 },
      thickness: 16,
      position: seat.position,
      rotation: seat.rotation,
    };
    const panels = { ...clone(useScene.getState().panels), pW: wall };

    const jointsFlipped = clone(useScene.getState().joints);
    jointsFlipped[j2].slots.B.occupiedBy = { panelId: 'pW', edge: 3 };
    const conflicts = validateScene(panels, jointsFlipped).filter((i) => i.kind === 'seat-conflict');
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].level).toBe('warn');
    expect(conflicts[0].message).toContain('pW');
    expect([j1, j2]).toContain(conflicts[0].target.id);

    // те же данные без разворота j2 — базисы согласованы, конфликта нет
    const jointsOk = clone(jointsBefore);
    jointsOk[j2].slots.B.occupiedBy = { panelId: 'pW', edge: 3 };
    expect(validateScene(panels, jointsOk).filter((i) => i.kind === 'seat-conflict')).toEqual([]);
  });

  it('боковой захват (§32): панель сидит продольной кромкой — не конфликт (регресс «стол-стеллаж»)', () => {
    // неквадратная панель 600×320: при посадке длинным краем экстент вдоль
    // входа = ШИРИНА/2 (160), а не длина/2 (300) — старый критерий валидации
    // давал ложный конфликт, маскировавшийся только квадратными панелями
    const s = useScene.getState();
    const shelfId = s.addPanel(500, 400);
    useScene.getState().mountJoint('L', shelfId, 1);
    const st = useScene.getState();
    const jid = Object.keys(st.joints)[0];
    const j = st.joints[jid];
    const sdB = JOINT_DEFS.L.slots.find((x) => x.id === 'B')!;
    const stop = vadd(j.position, rotateLocal(j.rotation, sdB.snapPoint));
    const entryW = rotateLocal(j.rotation, sdB.entry);
    const runW = rotateLocal(j.rotation, sdB.run);
    // центр панели: от упора вдоль входа на ширину/2 (320/2), сдвиг вдоль паза для определённости
    const pos = vadd(vadd(stop, mulS(entryW, 160)), mulS(runW, -40));
    const back: Panel = {
      id: 'pBack',
      actual: { length: 600, width: 320 },
      thickness: 16,
      position: pos,
      rotation: j.rotation,
    };
    const joints = clone(st.joints);
    joints[jid].slots.B.occupiedBy = { panelId: 'pBack', edge: 0 };
    expect(
      validateScene({ ...clone(st.panels), pBack: back }, joints).filter((i) => i.kind === 'seat-conflict'),
    ).toEqual([]);

    // панель отодвинута вдоль входа на 100 мм — настоящий конфликт возвращается
    const far: Panel = { ...back, position: vadd(pos, mulS(entryW, 100)) };
    const conflicts = validateScene({ ...clone(st.panels), pBack: far }, joints).filter(
      (i) => i.kind === 'seat-conflict',
    );
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].message).toContain('pBack');
  });

  it('битые ссылки после порчи данных — error', () => {
    const s = useScene.getState();
    const shelfId = s.addPanel(500, 400);
    useScene.getState().mountJoint('L', shelfId, 1);
    const st = useScene.getState();

    // гость удалён из данных, но остался в пазах
    const joints = clone(st.joints);
    const jid = Object.keys(joints)[0];
    joints[jid].slots.B.occupiedBy = { panelId: 'ghost', edge: 3 };
    const issues1 = validateScene(st.panels, joints);
    expect(issues1).toHaveLength(1);
    expect(issues1[0]).toMatchObject({ level: 'error', kind: 'dangling-ref' });

    // хост удалён целиком
    const panels = clone(st.panels);
    delete panels[shelfId];
    const issues2 = validateScene(panels, clone(st.joints));
    expect(issues2.some((i) => i.kind === 'dangling-ref' && i.level === 'error')).toBe(true);
  });

  it('панель на одном крепеже (полка + L + стенка в свободном пазу) — warn на обе панели', () => {
    const s = useScene.getState();
    const shelfId = s.addPanel(500, 400);
    s.mountJoint('L', shelfId, 1);
    const wallId = s.addPanel(400, 400); // вставляется в свободный паз L
    const st = useScene.getState();
    expect(Object.keys(st.joints).length).toBe(1);
    const issues = validateScene(st.panels, st.joints).filter((i) => i.kind === 'single-joint-junction');
    // панель не должна висеть на одном уголке: предупреждение на каждую из двух
    expect(issues).toHaveLength(2);
    const jid = Object.keys(st.joints)[0];
    for (const iss of issues) {
      expect(iss).toMatchObject({ level: 'warn', kind: 'single-joint-junction', target: { type: 'joint', id: jid } });
      expect(iss.message).toContain('Панель');
    }
    expect(issues.map((i) => i.message)).toEqual([
      `Панель ${shelfId} держится на одном крепеже — добавьте второй`,
      `Панель ${wallId} держится на одном крепеже — добавьте второй`,
    ]);
  });

  it('тот же стык на паре крепежей одного ребра — предупреждения нет', () => {
    const s = useScene.getState();
    const shelfId = s.addPanel(500, 400);
    const e1 = panelEdges(useScene.getState().panels[shelfId])[1];
    // оба крепежа ДО стенки: иначе умный разворот (§23) отвернёт второй от неё
    const j1 = useScene.getState().mountJoint('L', shelfId, 1, e1.start)!;
    const j2 = useScene.getState().mountJoint('L', shelfId, 1, e1.end)!;
    const wallId = s.addPanel(400, 400); // садится в паз j1, claimSlots заявляет j2

    const st = useScene.getState();
    expect(st.joints[j1].slots.B.occupiedBy?.panelId).toBe(wallId);
    expect(st.joints[j2].slots.B.occupiedBy?.panelId).toBe(wallId);
    expect(validateScene(st.panels, st.joints)).toEqual([]);
  });

  it('пять пресетов библиотеки — 0 issues (стыки держат пары крепежей)', () => {
    // фикстура = снимок библиотеки (см. store/regressAll.test.ts) — не живой пользовательский файл
    const libPath = ['src/__fixtures__/library.fixture.json', '__fixtures__/library.fixture.json'].find(existsSync);
    expect(libPath, 'library.fixture.json не найден').toBeDefined();
    const lib = JSON.parse(readFileSync(libPath!, 'utf-8')) as { name: string; panels: unknown[]; joints: unknown[] }[];
    for (const name of ['Стол письменный', 'Журнальный столик', 'Кровать 1400×2000', 'ТВ-тумба', 'Шкаф']) {
      const item = lib.find((x) => x.name === name);
      expect(item, name).toBeDefined();
      useScene.getState().loadFromFile({ panels: item!.panels, joints: item!.joints } as never);
      const st = useScene.getState();
      expect(validateScene(st.panels, st.joints).map((i) => i.message), name).toEqual([]);
    }
  });

  it('Test2 из библиотеки: пара T с разными хостами (j280 на p265, j281 на p228) держит p190 двумя крепежами — без ложных предупреждений', () => {
    // фикстура = снимок библиотеки; Test2 — регрессия §72: пара-счёт дробил один
    // физический стык (кромка p190 у зазора p265↔p228) на две «одиночные» пары
    const libPath = ['src/__fixtures__/library.fixture.json', '__fixtures__/library.fixture.json'].find(existsSync);
    const lib = JSON.parse(readFileSync(libPath!, 'utf-8')) as { name: string; panels: unknown[]; joints: unknown[] }[];
    const item = lib.find((x) => x.name === 'Test2');
    expect(item, 'Test2 в фикстуре').toBeDefined();
    useScene.getState().loadFromFile({ panels: item!.panels, joints: item!.joints } as never);
    const st = useScene.getState();
    // кромка p190 держится двумя T (j280.S + j281.S), стык p265↔p228 — тоже двумя
    const issues = validateScene(st.panels, st.joints);
    expect(issues).toEqual([]);
  });

  it('стенка между полками: верхний торец в подвесном крепеже под верхней полкой — НЕ конфликт', () => {
    const s = useScene.getState();
    const bottomId = s.addPanel(500, 400);
    useScene.getState().mountJoint('L', bottomId, 1); // свободный паз вверх
    const wallId = s.addPanel(400, 400); // стенка садится в него

    // верхняя полка + L на её ребре, развёрнутый пазами вниз (как подвесной монтаж)
    const topId = s.addPanel(500, 400);
    const st1 = useScene.getState();
    const wall = st1.panels[wallId];
    const wallTopY = wall.position.y + wall.actual.length / 2;
    useScene.setState((st) => ({
      panels: {
        ...st.panels,
        [topId]: { ...st.panels[topId], position: { ...st.panels[topId].position, y: wallTopY + 8 } },
      },
    }));
    const e1 = panelEdges(useScene.getState().panels[topId])[1];
    const jH = useScene.getState().mountJoint('L', topId, 1, e1.mid)!;
    useScene.getState().flipJoint(jH); // свободный паз смотрит вниз

    // стенка сидит в пазу до упора: центр = упор + entry·(длина/2), поворот панели
    // сохраняется за ней (вертикальный), как при реальном снаппинге
    const st2 = useScene.getState();
    const sdB = JOINT_DEFS.L.slots.find((x) => x.id === 'B')!;
    const jHd = st2.joints[jH];
    const stop = vadd(jHd.position, rotateLocal(jHd.rotation, sdB.snapPoint));
    const entryW = rotateLocal(jHd.rotation, sdB.entry);
    const hanging: Panel = {
      ...clone(st2.panels[wallId]),
      id: 'pW',
      position: vadd(stop, mulS(entryW, 200)), // 200 = длина/2
    };

    const joints: Record<string, Joint> = clone(st2.joints);
    joints[jH].slots.B.occupiedBy = { panelId: 'pW', edge: 3 };
    const issues = validateScene({ ...st2.panels, pW: hanging }, joints);
    expect(issues.filter((i) => i.kind === 'seat-conflict')).toEqual([]);
    expect(issues.filter((i) => i.kind === 'floating-panel')).toEqual([]);
  });

  it('панель заявлена гостем паза, но отодвинута от упора — конфликт', () => {
    const s = useScene.getState();
    s.addPanel(500, 400);
    useScene.getState().mountJoint('L', Object.keys(useScene.getState().panels)[0], 1);
    const wallId = s.addPanel(400, 400); // села в паз
    const st = useScene.getState();

    // отодвигаем стенку вбок (из плоскости паза), заявка в пазу остаётся
    const panels = clone(st.panels);
    panels[wallId].position = vadd(panels[wallId].position, v3(150, 0, 0));
    const conflicts = validateScene(panels, clone(st.joints)).filter((i) => i.kind === 'seat-conflict');
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].level).toBe('warn');
    expect(conflicts[0].message).toContain(wallId);
  });
});
