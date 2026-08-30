import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { readFileSync, existsSync } from 'node:fs';
import { useScene } from './sceneStore';
import { jointGripPoint, rotateLocal, isSeatedIn } from '../engine/snapping';
import { dist } from '../engine/math';
import { JOINT_DEFS } from '../engine/constants';
import type { Joint, Panel } from '../engine/types';

/**
 * Property-тесты ресайза/каскада (§68): случайные цепочки ресайзов над валидными
 * изделиями из фикстуры библиотеки. Инварианты после каждого шага:
 *  1. sanity — крепежи на рёбрах (грип < 0.5 мм), нет «улетевших» панелей,
 *     нет ссылок на отсутствующие панели;
 *  2. крепёж не теряется: число крепежей и занятость пазов не меняются;
 *  3. сидевший гость остаётся сидящим (isSeatedIn, допуск 6 мм);
 *  4. идемпотентный откат: цепочка ресайзов «назад к исходным размерам»
 *     возвращает ВСЕ панели на исходные позиции (< 1 мм) и размеры.
 */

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

const sanity = (): string[] => {
  const problems: string[] = [];
  const st = useScene.getState();
  for (const p of Object.values(st.panels)) {
    const m = Math.max(Math.abs(p.position.x), Math.abs(p.position.y), Math.abs(p.position.z));
    if (!isFinite(m) || m > 1e6) problems.push(`панель ${p.id} «улетела» на ${m}`);
    if (!isFinite(p.actual.length) || !isFinite(p.actual.width)) problems.push(`панель ${p.id}: NaN размер`);
  }
  for (const j of Object.values(st.joints)) {
    const g = hostGripOnEdge(j);
    if (!isFinite(g) || g > 0.5) problems.push(`крепёж ${j.id} (${j.hostEdgeKey}) оторван на ${g.toFixed(2)}`);
    for (const s of Object.values(j.slots)) {
      if (s.occupiedBy && !st.panels[s.occupiedBy.panelId]) {
        problems.push(`крепёж ${j.id}: паз ${s.id} ссылается на отсутствующую панель ${s.occupiedBy.panelId}`);
      }
    }
  }
  return problems;
};

interface BaseSnapshot {
  panels: Record<string, { position: Panel['position']; length: number; width: number }>;
  jointCount: number;
  occupancy: Map<string, string>;
  seated: Set<string>;
}

const snapshot = (): BaseSnapshot => {
  const st = useScene.getState();
  const panels: BaseSnapshot['panels'] = {};
  for (const [id, p] of Object.entries(st.panels)) {
    panels[id] = { position: { ...p.position }, length: p.actual.length, width: p.actual.width };
  }
  const occupancy = new Map<string, string>();
  const seated = new Set<string>();
  for (const j of Object.values(st.joints)) {
    for (const [slotId, slot] of Object.entries(j.slots)) {
      if (!slot.occupiedBy) continue;
      occupancy.set(`${j.id}:${slotId}`, slot.occupiedBy.panelId);
      if (isSeatedIn(j, slotId, st.panels[slot.occupiedBy.panelId])) seated.add(`${j.id}:${slotId}`);
    }
  }
  return { panels, jointCount: Object.keys(st.joints).length, occupancy, seated };
};

const seatingOk = (base: BaseSnapshot): string[] => {
  const problems: string[] = [];
  const st = useScene.getState();
  for (const key of base.seated) {
    const [jid, slotId] = key.split(':');
    const j = st.joints[jid];
    if (!j) {
      problems.push(`крепёж ${jid} исчез`);
      continue;
    }
    const slot = j.slots[slotId];
    if (!slot?.occupiedBy || !st.panels[slot.occupiedBy.panelId]) {
      problems.push(`${key}: посадка потеряна (паз пуст или гость удалён)`);
      continue;
    }
    if (!isSeatedIn(j, slotId, st.panels[slot.occupiedBy.panelId])) {
      problems.push(`${key}: гость ${slot.occupiedBy.panelId} выскочил из паза`);
    }
  }
  return problems;
};

const occupancyOk = (base: BaseSnapshot): string[] => {
  const problems: string[] = [];
  const st = useScene.getState();
  if (Object.keys(st.joints).length !== base.jointCount) {
    problems.push(`число крепежей изменилось: ${base.jointCount} → ${Object.keys(st.joints).length}`);
  }
  for (const [key, panelId] of base.occupancy) {
    const [jid, slotId] = key.split(':');
    const now = st.joints[jid]?.slots[slotId]?.occupiedBy;
    if (!now) problems.push(`${key}: занятость паза потеряна (${panelId})`);
    else if (now.panelId !== panelId) problems.push(`${key}: паз занял другой гость (${panelId} → ${now.panelId})`);
  }
  return problems;
};

const rollbackOk = (base: BaseSnapshot): string[] => {
  const problems: string[] = [];
  const st = useScene.getState();
  for (const [id, was] of Object.entries(base.panels)) {
    const p = st.panels[id];
    if (!p) {
      problems.push(`панель ${id} исчезла`);
      continue;
    }
    if (p.actual.length !== was.length || p.actual.width !== was.width) {
      problems.push(`панель ${id}: размер ${p.actual.length}x${p.actual.width}, ожидалось ${was.length}x${was.width}`);
    }
    const d = Math.max(Math.abs(p.position.x - was.position.x), Math.abs(p.position.y - was.position.y), Math.abs(p.position.z - was.position.z));
    if (d > 1) problems.push(`панель ${id}: откат вернул позицию с ошибкой ${d.toFixed(3)} мм`);
  }
  return problems;
};

const fail = (context: string, problems: string[]): void => {
  if (problems.length) throw new Error(`${context}: ${problems.join('; ')}`);
};

interface Op {
  idx: number;
  dLen: number;
  dWid: number;
  fromAnchor: boolean;
  sx: number;
  sy: number;
}

const opsArb = fc.array(
  fc.record({
    idx: fc.nat(31),
    dLen: fc.integer({ min: -150, max: 150 }),
    dWid: fc.integer({ min: -150, max: 150 }),
    fromAnchor: fc.boolean(),
    sx: fc.constantFrom(1, -1),
    sy: fc.constantFrom(1, -1),
  }),
  { minLength: 1, maxLength: 4 },
);

/** применить цепочку случайных ресайзов; вернуть предысторию размеров для отката */
const applyChain = (ops: Op[]): { id: string; len: number; wid: number; fromAnchor: boolean; sx: number; sy: number }[] => {
  const st = useScene.getState();
  const ids = Object.keys(st.panels);
  const trail: { id: string; len: number; wid: number; fromAnchor: boolean; sx: number; sy: number }[] = [];
  for (const [step, op] of ops.entries()) {
    const s = useScene.getState();
    const idsNow = Object.keys(s.panels);
    const id = idsNow[Math.min(op.idx, idsNow.length - 1)];
    const p = s.panels[id];
    const len = Math.max(80, p.actual.length + op.dLen);
    const wid = Math.max(80, p.actual.width + op.dWid);
    if (op.fromAnchor) s.resizePanelFrom(id, len, wid, { sx: op.sx as 1 | -1, sy: op.sy as 1 | -1 });
    else s.resizePanel(id, len, wid);
    fail(`шаг ${step} (${id} → ${len}x${wid}) sanity`, sanity());
    trail.push({ id, len: p.actual.length, wid: p.actual.width, fromAnchor: op.fromAnchor, sx: op.sx, sy: op.sy });
  }
  return trail;
};

/**
 * Канонизация базлайна: в легаси-моделях гости сидят в пазах не строго на
 * каноническом упоре (позиционный допуск §30 — до 6 мм), и первый же каскад
 * ставит их на упор. Поэтому базлайн для property-тестов — состояние ПОСЛЕ
 * «прогоняющего» ресайза каждой панели в её же размер: с него инвариант
 * «откат возвращает ровно базлайн» честен.
 */
const canonicalize = (): void => {
  const ids = Object.keys(useScene.getState().panels);
  for (const id of ids) {
    const p = useScene.getState().panels[id];
    if (!p) continue;
    useScene.getState().resizePanel(id, p.actual.length, p.actual.width);
  }
  fail('канонизация базлайна sanity', sanity());
};

const rollback = (trail: { id: string; len: number; wid: number; fromAnchor: boolean; sx: number; sy: number }[]) => {
  // обратный порядок: отменять операции цепочки надо LIFO — иначе «откат»
  // промежуточного шага вернёт размер без якорного сдвига, а якорный откат
  // следующего шага сделает ранний return (размеры уже совпадают)
  for (let step = trail.length - 1; step >= 0; step--) {
    const t = trail[step];
    const s = useScene.getState();
    if (!s.panels[t.id]) continue;
    if (t.fromAnchor) s.resizePanelFrom(t.id, t.len, t.wid, { sx: t.sx as 1 | -1, sy: t.sy as 1 | -1 });
    else s.resizePanel(t.id, t.len, t.wid);
    fail(`откат ${step} (${t.id} → ${t.len}x${t.wid}) sanity`, sanity());
  }
};

describe('property: ресайз/каскад сохраняют конструкцию (§68)', () => {
  const models = ['Стеллаж Горка 4х4', 'Стеллаж 3х3', 'TV2'];
  const lib = libData();

  for (const name of models) {
    const item = lib.find((x) => x.name === name);
    if (!item) throw new Error(`${name} not found in library.fixture.json`);

    it(`${name}: случайные цепочки resizePanel — sanity, посадки, занятость, откат`, () => {
      const prop = fc.property(opsArb, (ops) => {
        const s = useScene.getState();
        s.clearAll();
        s.loadFromFile({ panels: item.panels, joints: item.joints } as never);
        canonicalize();
        const base = snapshot();

        const trail = applyChain(ops);

        fail(`${name}: занятость после цепочки`, occupancyOk(base));
        fail(`${name}: посадки после цепочки`, seatingOk(base));

        rollback(trail);
        fail(`${name}: откат — размеры/позиции`, rollbackOk(base));
        fail(`${name}: откат — занятость`, occupancyOk(base));
        fail(`${name}: откат — посадки`, seatingOk(base));
      });
      fc.assert(prop, { numRuns: 20 });
    });

    it(`${name}: случайные цепочки с resizePanelFrom (якорный ресайз) — те же инварианты`, () => {
      const prop = fc.property(
        opsArb.map((ops) => ops.map((o) => ({ ...o, fromAnchor: true }))),
        (ops) => {
          const s = useScene.getState();
          s.clearAll();
          s.loadFromFile({ panels: item.panels, joints: item.joints } as never);
          canonicalize();
          const base = snapshot();

          const trail = applyChain(ops);
          fail(`${name}: занятость после якорной цепочки`, occupancyOk(base));
          fail(`${name}: посадки после якорной цепочки`, seatingOk(base));

          rollback(trail);
          fail(`${name}: откат якорной цепочки — размеры/позиции`, rollbackOk(base));
          fail(`${name}: откат якорной цепочки — занятость`, occupancyOk(base));
          fail(`${name}: откат якорной цепочки — посадки`, seatingOk(base));
        },
      );
      fc.assert(prop, { numRuns: 20 });
    });
  }
});
