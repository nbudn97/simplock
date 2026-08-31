import { create } from 'zustand';
import type { Joint, JointType, Panel, Prices, SnapCandidate, V3 } from '../engine/types';
import { DEFAULT_PRICES, JOINT_DEFS, PANEL_CAP, JOINT_CAP, PANEL_THICKNESS } from '../engine/constants';
import { qID, quatFromAxisAngle, quatMul, v3, mulS, add, sub, dot, lerp, clamp, dist, isParallel, rotateV } from '../engine/math';
import { sameOrientation, panelAxes, panelEdges, panelContains } from '../engine/panelGeometry';
import {
  AX_X,
  AX_Y,
  AX_Z,
  aabbOverlap,
  axisAlong,
  cascadePositions,
  claimSlots,
  computeEdgeT,
  connectedPanels,
  dimAlong,
  dimWorld,
  isShield,
  minAllowedTarget,
  panelAabb,
  productCenter,
  resyncJoints,
  resizeGroup,
  scaleProductAxis,
  sectionMember,
  withDim,
} from '../engine/resize';
import { findSnap, mountJointOnEdge, jointWorldPosition, projectJointToEdge, seatInSlot, slotGuestExtent, isSeatedIn, basisForHost, currentFlip, claimExistingPanels, guestEdgeAt, jointGripPoint, rotateLocal } from '../engine/snapping';
import { makeJoint, worldSlots } from '../engine/joints';
import { t, tr } from '../i18n';

export interface SceneSnapshot {
  panels: Record<string, Panel>;
  joints: Record<string, Joint>;
  jointsByEdge: Record<string, string[]>;
}

const HISTORY_LIMIT = 50;
let suppressHistory = false;
/** программные сборки (скрипты пресетов): addPanel без автопоиска свободных пазов */
let suppressAutoInsert = false;
export function setSuppressAutoInsert(v: boolean): void {
  suppressAutoInsert = v;
}

function snapshotFrom(s: SceneState): SceneSnapshot {
  return { panels: s.panels, joints: s.joints, jointsByEdge: s.jointsByEdge };
}

function pushHistory() {
  if (suppressHistory) return;
  const s = useScene.getState();
  const past = [...s.past, snapshotFrom(s)];
  if (past.length > HISTORY_LIMIT) past.shift();
  useScene.setState({ past, future: [], dirty: true });
}

export interface Selection {
  type: 'panel' | 'joint';
  id: string;
}

export interface DragState {
  panelId: string;
  candidate: SnapCandidate | null;
}

interface SceneState {
  panels: Record<string, Panel>;
  joints: Record<string, Joint>;
  jointsByEdge: Record<string, string[]>;
  selection: Selection | null;
  hovered: string | null;
  drag: DragState | null;
  prices: Prices;
  version: number;
  message: string | null;
  past: SceneSnapshot[];
  future: SceneSnapshot[];
  /** есть несохранённые в файл изменения (для предупреждения при закрытии страницы) */
  dirty: boolean;

  addPanel: (length: number, width: number, position?: V3, rotation?: { x: number; y: number; z: number; w: number }) => string;
  /** копия панели рядом с оригиналом (или на сетке спавна); выделяет копию */
  duplicatePanel: (id: string) => string | null;
  removePanel: (id: string) => void;
  removeJoint: (id: string) => void;
  select: (sel: Selection | null) => void;
  setHover: (id: string | null) => void;
  setPrices: (p: Prices) => void;
  rotatePanel: (id: string, axis: 'X' | 'Y' | 'Z', deg?: number) => void;
  resizePanel: (id: string, length: number, width: number) => void;
  /** ресайз с фиксированным якорем: угол {sx,sy} (локальные ±X/±Y панели) не двигается */
  resizePanelFrom: (
    id: string,
    length: number,
    width: number,
    anchor: { sx: 1 | -1; sy: 1 | -1 },
  ) => void;
  /** изменение габаритного размера изделия по мировой оси (редактируемые ЕСКД-размеры, §73) */
  resizeProductAxis: (axis: 'X' | 'Y' | 'Z', value: number) => void;
  movePanel: (id: string, position: V3) => void;
  /** сдвиг набора панелей на дельту: единый каскад посадок (стенка между двумя
   *  полками не «перетаскивает» вторую полку дважды) и единые честные заявки */
  movePanels: (ids: string[], delta: V3) => void;
  moveJoint: (id: string, position: V3) => void;
  /** сдвиг всего изделия (панели + крепежи) на delta */
  moveProduct: (delta: V3) => void;
  /** поворот всего изделия на 90° вокруг центра габаритной рамки */
  rotateProduct: (axis: 'X' | 'Y' | 'Z', deg?: number) => void;
  updateDragCandidate: (panelId: string, candidate: SnapCandidate | null) => void;
  endDrag: (panelId: string) => void;
  applySnapCandidate: (panelId: string, candidate: SnapCandidate) => void;
  mountJoint: (type: 'L' | 'T' | 'X', hostPanelId: string, hostEdge: number, point?: V3, viewFrom?: V3) => string | null;
  snapIntoSlot: (panelId: string, jointId: string, slotId: string) => void;
  setMessage: (m: string | null) => void;
  loadDemo: () => void;
  clearAll: () => void;
  saveToFile: () => void;
  loadFromFile: (data: { panels: Panel[]; joints: Joint[]; prices?: Prices }) => void;
  bump: () => void;
  undo: () => void;
  redo: () => void;
  flipJoint: (id: string) => void;
  /** точка отката перед началом перетаскивания (перетаскивание само не пишет историю) */
  markHistoryPoint: () => void;
}

let idCounter = 1;
const nextId = (prefix: string) => `${prefix}${idCounter++}`;

function makeDefaultPanel(length: number, width: number): Panel {
  const pos = v3(0, width / 2, 0);
  return {
    id: '',
    actual: { length, width },
    thickness: 16,
    position: pos,
    rotation: qID(),
  };
}

export const useScene = create<SceneState>((set, get) => ({
  panels: {},
  joints: {},
  jointsByEdge: {},
  selection: null,
  hovered: null,
  drag: null,
  prices: DEFAULT_PRICES,
  version: 0,
  message: null,
  past: [],
  future: [],
  dirty: false,

  bump: () => set((s) => ({ version: s.version + 1 })),

  undo: () => {
    const s = get();
    if (!s.past.length) return;
    const cur = snapshotFrom(s);
    const prev = s.past[s.past.length - 1];
    set({
      ...prev,
      past: s.past.slice(0, -1),
      future: [...s.future, cur].slice(-HISTORY_LIMIT),
      selection: null,
      drag: null,
      message: t('msg.undone'),
      version: s.version + 1,
      dirty: true,
    });
  },

  redo: () => {
    const s = get();
    if (!s.future.length) return;
    const cur = snapshotFrom(s);
    const next = s.future[s.future.length - 1];
    set({
      ...next,
      future: s.future.slice(0, -1),
      past: [...s.past, cur].slice(-HISTORY_LIMIT),
      selection: null,
      drag: null,
      message: t('msg.redone'),
      version: s.version + 1,
      dirty: true,
    });
  },

  markHistoryPoint: () => pushHistory(),

  flipJoint: (id) => {
    const s = get();
    const j = s.joints[id];
    if (!j) return;
    const hostId = j.hostEdgeKey.split(':')[0];
    const host = s.panels[hostId];
    if (!host) return;
    const def = JOINT_DEFS[j.type];
    const hostSlot = def.slots.find((x) => x.id === def.hostSlotId)!;
    // Разворот T меняет только перпендикулярный паз S: соосная пара L/R
    // (хост + коллинеарный гость) геометрически флип-инвариантна — их entry
    // и упоры при развороте не двигаются (разворот вокруг соосной оси).
    // Блокируем только занятый перпендикулярный паз; для L/X любой занятый
    // не-хост паз при развороте «уедет» на другую сторону — guard остаётся.
    for (const sl of Object.values(j.slots)) {
      if (sl.id === def.hostSlotId || !sl.occupiedBy) continue;
      if (j.type !== 'T') {
        set({ message: t('msg.flipOccupied') });
        return;
      }
      const sd = def.slots.find((x) => x.id === sl.id)!;
      const collinear = Math.abs(dot(hostSlot.entry, sd.entry)) > 0.98;
      if (!collinear) {
        set({ message: t('msg.flipOccupied') });
        return;
      }
    }
    const edge = Number(j.hostEdgeKey.split(':')[1].slice(1)) as 0 | 1 | 2 | 3;
    const qg = panelEdges(host)[edge];
    if (!qg) return;
    const u = qg.axis;
    const slideQ = qg.slideDir;
    // переключаем текущую сторону (а не «ставим в -1»): иначе крепёж, уже
    // развёрнутый или созданный с flip=-1 (умный разворот §23), не вернуть обратно
    const flip = currentFlip(j, u, slideQ);
    const rotation = basisForHost(hostSlot, u, slideQ, flip === 1 ? -1 : 1);
    const grip = jointGripPoint(j, host);
    const position = sub(grip, rotateLocal(rotation, hostSlot.snapPoint));
    pushHistory();
    // после разворота свободные пазы могли встать напротив уже стоящих панелей —
    // фиксируем честную занятость (см. claimExistingPanels)
    const flipped = claimExistingPanels({ ...j, rotation, position }, s.panels);
    set({
      joints: { ...s.joints, [id]: flipped },
      version: s.version + 1,
      message: t('msg.flipDone'),
    });
  },

  addPanel: (length, width, position, rotation) => {
    const s = get();
    if (Object.keys(s.panels).length >= PANEL_CAP) {
      set({ message: t('msg.panelCapAdd', { n: PANEL_CAP }) });
      return '';
    }
    pushHistory();
    const id = nextId('p');
    const p = makeDefaultPanel(length, width);
    p.id = id;

    const insert = suppressAutoInsert ? null : findFreeSlotInsert(s.joints, s.panels, p);
    if (insert) {
      p.position = insert.position;
      p.rotation = insert.rotation;
      const joints = claimSlots(s.joints, p);
      set((st) => ({
        panels: { ...st.panels, [id]: p },
        joints,
        version: st.version + 1,
        message: t('msg.insertedSlot', { slot: insert.slotId, joint: insert.jointId }),
      }));
      return id;
    }

    const count = Object.keys(s.panels).length;
    const spawn = v3(((count % 6) - 2.5) * 140, PANEL_THICKNESS / 2, Math.floor(count / 6) * 170);
    p.position = position ?? spawn;
    p.rotation = rotation ?? quatFromAxisAngle(v3(1, 0, 0), 90);
    set((st) => ({
      panels: { ...st.panels, [id]: p },
      version: st.version + 1,
      message: t('msg.placedNear'),
    }));
    return id;
  },

  duplicatePanel: (id) => {
    const s = get();
    const src = s.panels[id];
    if (!src) return null;
    if (Object.keys(s.panels).length >= PANEL_CAP) {
      set({ message: t('msg.panelCapDup', { n: PANEL_CAP }) });
      return null;
    }
    pushHistory();
    const newId = nextId('p');
    const p: Panel = { ...src, id: newId };
    const finish = (message: string) =>
      set((st) => ({
        panels: { ...st.panels, [newId]: p },
        selection: { type: 'panel', id: newId },
        version: st.version + 1,
        message,
      }));

    // рядом с оригиналом вдоль его ширины (оба знака), без пересечений и не под пол
    const wid = panelAxes(src).wid;
    const step = mulS(wid, src.actual.width + 40);
    const others = Object.values(s.panels).map((x) => panelAabb(x));
    for (const sign of [1, -1] as const) {
      const pos = add(src.position, mulS(step, sign));
      if (pos.y < PANEL_THICKNESS / 2 - 0.5) continue;
      const cand = { ...p, position: pos };
      if (others.every((e) => !aabbOverlap(e, panelAabb(cand)))) {
        p.position = pos;
        finish(t('msg.copyNear', { id }));
        return newId;
      }
    }

    // сетка спавна как у «+ Добавить панель»
    const count = Object.keys(s.panels).length;
    p.position = v3(((count % 6) - 2.5) * 140, PANEL_THICKNESS / 2, Math.floor(count / 6) * 170);
    finish(t('msg.copyDone', { id }));
    return newId;
  },

  removePanel: (id) => {
    const s = get();
    pushHistory();
    // крепежи на рёбрах панели уходят вместе с ней; крепежи, где панель была
    // только гостем, остаются на рёбрах хозяев — снимается лишь заявка на паз
    // (иначе удаление одной панели из X-креста уничтожало крепёж трёх других)
    const joints = { ...s.joints };
    const jointsByEdge = { ...s.jointsByEdge };
    for (const [jid, j] of Object.entries(s.joints)) {
      if (!j.hostEdgeKey.startsWith(`${id}:`)) continue;
      delete joints[jid];
      jointsByEdge[j.hostEdgeKey] = (jointsByEdge[j.hostEdgeKey] ?? []).filter((x) => x !== jid);
    }
    for (const [jid, j] of Object.entries(joints)) {
      let slots: Joint['slots'] | null = null;
      for (const [sid, slot] of Object.entries(j.slots)) {
        if (slot.occupiedBy?.panelId !== id) continue;
        slots = slots ?? { ...j.slots };
        slots[sid] = { id: slot.id, occupiedBy: null };
      }
      if (slots) joints[jid] = { ...j, slots };
    }
    const panels = { ...s.panels };
    delete panels[id];
    set({
      panels,
      joints,
      jointsByEdge,
      selection: s.selection?.id === id ? null : s.selection,
      hovered: s.hovered === id ? null : s.hovered,
      drag: s.drag?.panelId === id ? null : s.drag,
      version: s.version + 1,
    });
  },

  removeJoint: (id) => {
    const s = get();
    const j = s.joints[id];
    if (!j) return;
    pushHistory();
    const joints = { ...s.joints };
    delete joints[id];
    const jointsByEdge = { ...s.jointsByEdge };
    jointsByEdge[j.hostEdgeKey] = (jointsByEdge[j.hostEdgeKey] ?? []).filter((x) => x !== id);
    set({
      joints,
      jointsByEdge,
      selection: s.selection?.id === id ? null : s.selection,
      version: s.version + 1,
    });
  },

  select: (sel) => set({ selection: sel }),
  setHover: (id) => set({ hovered: id }),
  // цены не входят в SceneSnapshot — точка отката для них пустая, не пишем
  setPrices: (p) => set({ prices: p }),
  setMessage: (m) => set({ message: m }),

  rotatePanel: (id, axis, deg = 90) => {
    const s = get();
    const p = s.panels[id];
    if (!p) return;
    pushHistory();
    const q = quatFromAxisAngle(axis === 'X' ? v3(1, 0, 0) : axis === 'Y' ? v3(0, 1, 0) : v3(0, 0, 1), deg);

    // связная группа: панель + крепежи на рёбрах участников + их гости (рекурсивно).
    // Жёсткое вращение одним кватернионом сохраняет все посадки внутри группы.
    const members = new Set<string>([id]);
    const memberJoints = new Set<string>();
    const queue = [id];
    while (queue.length) {
      const pid = queue.pop()!;
      for (const j of Object.values(s.joints)) {
        if (!j.hostEdgeKey.startsWith(`${pid}:`) || memberJoints.has(j.id)) continue;
        memberJoints.add(j.id);
        for (const slot of Object.values(j.slots)) {
          if (slot.occupiedBy && !members.has(slot.occupiedBy.panelId)) {
            members.add(slot.occupiedBy.panelId);
            queue.push(slot.occupiedBy.panelId);
          }
        }
      }
    }

    const c = p.position;
    const rot = (v: V3) => add(c, rotateV(q, sub(v, c)));

    const panels: Record<string, Panel> = {};
    for (const pid of members) {
      const mp = s.panels[pid];
      panels[pid] = { ...mp, position: rot(mp.position), rotation: quatMul(q, mp.rotation) };
    }

    // нижний угол поворачиваемой панели сохраняет высоту (как при повороте 90°)
    const oldMin = panelMinCornerZ(p);
    const newMin = panelMinCornerZ(panels[id]);
    const dz = oldMin - newMin;
    if (Math.abs(dz) > 1e-9) {
      for (const pid of members) {
        panels[pid] = { ...panels[pid], position: { ...panels[pid].position, z: panels[pid].position.z + dz } };
      }
    }

    let joints: Record<string, Joint> = {};
    for (const jid of memberJoints) {
      const j = s.joints[jid];
      joints[jid] = { ...j, position: rot(j.position), rotation: quatMul(q, j.rotation) };
    }

    // посадки группы в крепежах ВНЕ группы: сохраняем, если панель всё ещё сидит
    // (например, хозяин уже был повёрнут под 45° и паз совпал); иначе паз освобождается.
    // Позиционного критерия мало: повёрнутая панель может стоять на месте, но её ребро
    // перестало быть параллельно пазу — проверяем и направление ребра-гостя.
    let freed = 0;
    for (const [jid, j] of Object.entries(s.joints)) {
      if (memberJoints.has(jid)) continue;
      const slots = { ...j.slots };
      let changed = false;
      for (const [sid, slot] of Object.entries(j.slots)) {
        if (!slot.occupiedBy || !members.has(slot.occupiedBy.panelId)) continue;
        const sd = JOINT_DEFS[j.type].slots.find((x) => x.id === sid);
        const run = sd ? rotateLocal(j.rotation, sd.run) : null;
        const guest = panels[slot.occupiedBy.panelId];
        const guestEdge = panelEdges(guest)[slot.occupiedBy.edge];
        const fits = run !== null && isParallel(guestEdge.axis, run) && isSeatedIn(j, sid, guest);
        if (!fits) {
          slots[sid] = { ...slot, occupiedBy: null };
          freed++;
          changed = true;
        }
      }
      joints[jid] = changed ? { ...j, slots } : j;
    }

    // устраняем дрейф float: крепежи снова на своих рёбрах
    for (const pid of members) {
      const r = resyncJoints(joints, panels, pid);
      if (r) joints = r;
    }

    set({
      panels,
      joints,
      version: s.version + 1,
      message: freed ? t('msg.panelRotatedFreed', { n: freed }) : t('msg.panelRotated'),
    });
  },

  resizePanel: (id, length, width) => {
    const s = get();
    const p = s.panels[id];
    if (!p) return;
    pushHistory();
    const newLen = Math.max(80, length);
    const newWid = Math.max(80, width);

    // снимок «гость сидел в пазу до ресайза» — по исходным панелям и крепежам
    const wasSeated = new Set<string>();
    for (const j of Object.values(s.joints)) {
      const defJ = JOINT_DEFS[j.type];
      for (const [slotId, slot] of Object.entries(j.slots)) {
        if (slotId === defJ.hostSlotId || !slot.occupiedBy) continue;
        const g = s.panels[slot.occupiedBy.panelId];
        if (g && isSeatedIn(j, slotId, g)) wasSeated.add(`${j.id}:${slotId}`);
      }
    }

    // Локальная «секция»: см. «Общее правило ресайза» в sectionMember. Секция
    // определяется МИРОВОЙ осью изменяемого размера: X — столбец щитов и полок,
    // Y — строка щитов и стенок, Z — текущее правило для не-щитов.
    const axP0 = panelAxes(p);
    const axX0 = axisAlong(axP0, AX_X);
    const axY0 = axisAlong(axP0, AX_Y);
    const axZ0 = axisAlong(axP0, AX_Z);
    const fromX = axX0 === 'len' ? p.actual.length : axX0 === 'wid' ? p.actual.width : null;
    const fromY = axY0 === 'len' ? p.actual.length : axY0 === 'wid' ? p.actual.width : null;
    const fromZ = axZ0 === 'len' ? p.actual.length : axZ0 === 'wid' ? p.actual.width : null;
    const newX = axX0 === 'len' ? newLen : axX0 === 'wid' ? newWid : null;
    const newY = axY0 === 'len' ? newLen : axY0 === 'wid' ? newWid : null;
    const newZ = axZ0 === 'len' ? newLen : axZ0 === 'wid' ? newWid : null;
    const changedX = axX0 !== null && Math.abs(newX! - fromX!) > 1e-6;
    const changedY = axY0 !== null && Math.abs(newY! - fromY!) > 1e-6;
    const changedZ = axZ0 !== null && Math.abs(newZ! - fromZ!) > 1e-6;
    const group = resizeGroup(s.panels, s.joints, p, newLen, newWid, changedX, changedY, changedZ);
    const groupSet = new Set(group);

    // Шаг A: группа получает новые размеры (симметрично, центр не меняется).
    // Каждый член получает размеры по тем мировым осям, по которым он в секции:
    // полка в X-секции щита меняет только длину (глубина не трогается), щит в
    // Z-секцию не входит вовсе.
    const panels: Record<string, Panel> = {};
    const dirty = new Set<string>();
    const inGroup = (x: Panel) => groupSet.has(x.id);
    for (const x of Object.values(s.panels)) {
      if (!inGroup(x)) {
        panels[x.id] = x;
        continue;
      }
      const axQ = panelAxes(x);
      const m = sectionMember(s.panels, p, x, changedX, changedY, changedZ);
      let { length, width } = x.actual;
      if (m.x) {
        const a = axisAlong(axQ, AX_X);
        if (a === 'len') length = newX!;
        else if (a === 'wid') width = newX!;
      }
      if (m.y) {
        const a = axisAlong(axQ, AX_Y);
        if (a === 'len') length = newY!;
        else if (a === 'wid') width = newY!;
      }
      if (m.z) {
        length = newLen;
        width = newWid;
      }
      panels[x.id] = { ...x, actual: { length, width } };
      dirty.add(x.id);
    }

    // Шаг B: перпендикулярные панели — уравнять размер вдоль направления паза (run) каскадно
    const visitedDim = new Set<string>();
    while (dirty.size) {
      const xid = dirty.values().next().value as string;
      dirty.delete(xid);
      if (visitedDim.has(xid)) continue;
      visitedDim.add(xid);
      const X = panels[xid];
      if (!X) continue;
      // щиты (задние/фасадные стенки, плашмя в вертикальной плоскости) НЕ участвуют
      // в перпендикулярном выравнивании: их размер вдоль run паза полки не обязан
      // совпадать с глубиной полки — иначе ресайз задника перекраивал бы полки
      // (и наоборот), «в разные стороны»
      if (isShield(panelAxes(X))) continue;
      for (const j of Object.values(s.joints)) {
        const hostId = j.hostEdgeKey.split(':')[0];
        const members = new Set<string>([hostId]);
        // гости с боковым захватом (входят паз продольной кромкой, как задняя
        // стенка в пазах полок) НЕ являются продолжением панели вдоль run —
        // их размер вдоль паза не уравнивается
        const sideGrip = new Set<string>();
        const defJ = JOINT_DEFS[j.type];
        for (const [slotId, slot] of Object.entries(j.slots)) {
          if (!slot.occupiedBy) continue;
          members.add(slot.occupiedBy.panelId);
          const g = panels[slot.occupiedBy.panelId];
          const sd = defJ.slots.find((x) => x.id === slotId);
          if (g && sd && Math.abs(dot(rotateLocal(j.rotation, sd.entry), panelAxes(g).wid)) > 0.9) {
            sideGrip.add(slot.occupiedBy.panelId);
          }
        }
        if (!members.has(xid)) continue;
        const run = rotateLocal(j.rotation, v3(0, 0, 1));
        const xDim = dimAlong(X, run);
        for (const yid of members) {
          if (yid === xid || sideGrip.has(yid)) continue;
          const Y = panels[yid];
          if (!Y) continue;
          // щиты не выравниваются по run (см. выше)
          if (isShield(panelAxes(Y))) continue;
          const yDim = dimAlong(Y, run);
          if (Math.abs(yDim.value - xDim.value) < 1e-6) continue;
          panels[yid] = withDim(Y, yDim.axis, xDim.value);
          dirty.add(yid);
        }
      }
    }

    // Шаг C: ОБЩЕЕ ПРАВИЛО РЕСАЙЗА (часть 2: крепёж держит ближайший край) —
    // edgeT крепежа (мм от начала ребра) пересчитывается так, чтобы крепёж сохранил
    // отступ до БЛИЖАЙШЕГО торца ребра: в первой половине ребра отступ от начала,
    // во второй — от конца. Пример: ребро 400 с крепежами на 50 мм от торцов
    // (edgeT 50 и 350) → 500 → edgeT 50 и 450, оба по-прежнему в 50 мм от своих торцов.
    let jointsIn = s.joints;
    {
      let patched: Record<string, Joint> | null = null;
      for (const [jid, j] of Object.entries(s.joints)) {
        const hostId = j.hostEdgeKey.split(':')[0];
        const oldHost = s.panels[hostId];
        const newHost = panels[hostId];
        if (!oldHost || !newHost) continue;
        const edge = Number(j.hostEdgeKey.split(':')[1].slice(1));
        const onLenEdge = edge === 0 || edge === 2;
        const oldDim = onLenEdge ? oldHost.actual.length : oldHost.actual.width;
        const newDim = onLenEdge ? newHost.actual.length : newHost.actual.width;
        if (Math.abs(oldDim - newDim) < 1e-6) continue;
        const keepFromStart = j.edgeT <= oldDim / 2;
        const newEdgeT = keepFromStart
          ? Math.min(j.edgeT, newDim)
          : Math.max(0, newDim - (oldDim - j.edgeT));
        if (Math.abs(newEdgeT - j.edgeT) < 1e-6) continue;
        patched = patched ?? { ...s.joints };
        patched[jid] = { ...j, edgeT: newEdgeT };
      }
      jointsIn = patched ?? s.joints;
    }

    const cascade = cascadePositions(panels, jointsIn, [...visitedDim], wasSeated);

    const count = visitedDim.size;
    set({
      panels: cascade.panels,
      joints: cascade.joints,
      version: s.version + 1,
      message:
        count > 1
          ? t('msg.panelsResized', { n: count })
          : t('msg.panelResized'),
    });
  },

  resizePanelFrom: (id, length, width, anchor) => {
    const s = get();
    const p = s.panels[id];
    if (!p) return;
    const newLen = Math.max(80, Math.round(length));
    const newWid = Math.max(80, Math.round(width));
    if (newLen === p.actual.length && newWid === p.actual.width) return;

    // мировая точка якорного угла до ресайза (ресайз симметричен — центр не двигается)
    const ax = panelAxes(p);
    const anchorBefore = add(
      p.position,
      add(mulS(ax.len, (anchor.sx * p.actual.length) / 2), mulS(ax.wid, (anchor.sy * p.actual.width) / 2)),
    );

    // группа секции (как Шаг A) — по мировой оси изменяемого размера
    const axP0 = panelAxes(p);
    const axX0 = axisAlong(axP0, AX_X);
    const axY0 = axisAlong(axP0, AX_Y);
    const axZ0 = axisAlong(axP0, AX_Z);
    const fromX = axX0 === 'len' ? p.actual.length : axX0 === 'wid' ? p.actual.width : null;
    const fromY = axY0 === 'len' ? p.actual.length : axY0 === 'wid' ? p.actual.width : null;
    const fromZ = axZ0 === 'len' ? p.actual.length : axZ0 === 'wid' ? p.actual.width : null;
    const newX = axX0 === 'len' ? newLen : axX0 === 'wid' ? newWid : null;
    const newY = axY0 === 'len' ? newLen : axY0 === 'wid' ? newWid : null;
    const newZ = axZ0 === 'len' ? newLen : axZ0 === 'wid' ? newWid : null;
    const changedX = axX0 !== null && Math.abs(newX! - fromX!) > 1e-6;
    const changedY = axY0 !== null && Math.abs(newY! - fromY!) > 1e-6;
    const changedZ = axZ0 !== null && Math.abs(newZ! - fromZ!) > 1e-6;
    const groupIds = resizeGroup(s.panels, s.joints, p, newLen, newWid, changedX, changedY, changedZ);
    // вертикальная стенка (ось укладки — len) и щит: единый сдвиг НЕ применяем —
    // каскад посадок сам ставит членов секции на упоры (щит держится упорами
    // L-крепежей полок; «якорь снизу» держится автоматически)
    const vertical =
      Math.abs(ax.len.y) > Math.abs(ax.wid.y) && Math.abs(ax.len.y) > Math.abs(ax.thk.y);
    const shieldResize = isShield(ax);

    // историю пишет вызывающий (markHistoryPoint в начале драга) — иначе каждый
    // кадр перетаскивания порождал бы отдельную запись отката
    suppressHistory = true;
    try {
      get().resizePanel(id, newLen, newWid);
      const after = get().panels[id];
      if (!after) return;
      const ax2 = panelAxes(after);
      const anchorAfter = add(
        after.position,
        add(mulS(ax2.len, (anchor.sx * newLen) / 2), mulS(ax2.wid, (anchor.sy * newWid) / 2)),
      );
      const shift = sub(anchorBefore, anchorAfter);
      const nonzero = Math.abs(shift.x) > 1e-6 || Math.abs(shift.y) > 1e-6 || Math.abs(shift.z) > 1e-6;
      if (nonzero && !vertical && !shieldResize) {
        // сдвигаем ВСЮ связанную конструкцию (компоненту связности по крепежам),
        // а не только секцию: стены «скользят» вдоль пазов и без этого не едут за
        // колонной — полки соседних колонн разъезжались бы в стороны
        const component = connectedPanels(s.panels, s.joints, groupIds);
        get().movePanels(component, shift);
      }
    } finally {
      suppressHistory = false;
    }

    // тост resizePanel глушим — при драге он спамил бы каждый кадр
    set({ message: null });
  },

  resizeProductAxis: (axis, value) => {
    const s = get();
    if (!Object.keys(s.panels).length) return;
    const minT = minAllowedTarget(s.panels, axis);
    if (value < minT - 0.5) {
      set({ message: t('msg.dimsMin', { axis, min: Math.round(minT) }) });
      return;
    }
    const r = scaleProductAxis(s.panels, s.joints, axis, value);
    if (!r) {
      set({ message: t('msg.dimsMin', { axis, min: Math.round(minT) }) });
      return;
    }
    pushHistory();
    set({
      panels: r.panels,
      joints: r.joints,
      version: s.version + 1,
      message: t('msg.dimsChanged', { axis, value: Math.round(value) }),
    });
  },

  movePanel: (id, position) => {
    const s = get();
    const p = s.panels[id];
    if (!p) return;

    // Кто сидел до перемещения в крепежах этой панели (и в крепежах её гостей —
    // транзитивно), едет вместе с ней: крепёж следует за ребром, сидящая в его
    // пазу панель — на упоре.
    const riding = new Set<string>();
    const hostQueue = [id];
    const seenHosts = new Set(hostQueue);
    while (hostQueue.length) {
      const hid = hostQueue.shift()!;
      for (const j of Object.values(s.joints)) {
        if (!j.hostEdgeKey.startsWith(`${hid}:`)) continue;
        const defJ = JOINT_DEFS[j.type];
        for (const [slotId, slot] of Object.entries(j.slots)) {
          if (slotId === defJ.hostSlotId || !slot.occupiedBy) continue;
          const g = s.panels[slot.occupiedBy.panelId];
          if (!g || !isSeatedIn(j, slotId, g)) continue;
          riding.add(`${j.id}:${slotId}`);
          if (!seenHosts.has(g.id)) {
            seenHosts.add(g.id);
            hostQueue.push(g.id);
          }
        }
      }
    }

    const before: Record<string, V3> = {};
    for (const [pid, q] of Object.entries(s.panels)) before[pid] = q.position;

    // каскад от панели: её крепежи следуют за рёбрами, сидевшие гости пересаживаются
    // (собственные гостевые заявки панели не входят в riding — панель свободно
    // выезжает из чужих пазов; скольжение вдоль паза посадку не рвёт)
    const cascade = cascadePositions({ ...s.panels, [id]: { ...p, position } }, s.joints, [id], riding);

    // честные заявки: у панелей, которые сдвинулись, снимаются претензии на чужие
    // пазы, где они перестали физически сидеть
    let joints = cascade.joints;
    for (const [jid, j] of Object.entries(joints)) {
      const defJ = JOINT_DEFS[j.type];
      let slots: Joint['slots'] | null = null;
      for (const [slotId, slot] of Object.entries(j.slots)) {
        if (slotId === defJ.hostSlotId || !slot.occupiedBy) continue;
        const g = cascade.panels[slot.occupiedBy.panelId];
        if (!g) continue;
        const b = before[slot.occupiedBy.panelId];
        const moved =
          !b ||
          Math.abs(b.x - g.position.x) > 1e-9 ||
          Math.abs(b.y - g.position.y) > 1e-9 ||
          Math.abs(b.z - g.position.z) > 1e-9;
        if (!moved || isSeatedIn(j, slotId, g)) continue;
        slots = slots ?? { ...j.slots };
        slots[slotId] = { id: slot.id, occupiedBy: null };
      }
      if (slots) joints = { ...joints, [jid]: { ...j, slots } };
    }

    // Новые заявки перемещение само не создаёт: вернуться в паз можно снаппингом
    // при отпускании панели (applySnapCandidate -> claimSlots).

    set({ panels: cascade.panels, joints, version: s.version + 1 });
  },

  movePanels: (ids, delta) => {
    const s = get();
    const idSet = new Set(ids);
    if (!idSet.size) return;
    const any = ids.find((x) => s.panels[x]);
    if (!any) return;

    // «ездящие» гости всех панелей набора (транзитивно) — как в movePanel
    const riding = new Set<string>();
    const hostQueue = [...idSet];
    const seenHosts = new Set(hostQueue);
    while (hostQueue.length) {
      const hid = hostQueue.shift()!;
      for (const j of Object.values(s.joints)) {
        if (!j.hostEdgeKey.startsWith(`${hid}:`)) continue;
        const defJ = JOINT_DEFS[j.type];
        for (const [slotId, slot] of Object.entries(j.slots)) {
          if (slotId === defJ.hostSlotId || !slot.occupiedBy) continue;
          const g = s.panels[slot.occupiedBy.panelId];
          if (!g || !isSeatedIn(j, slotId, g)) continue;
          riding.add(`${j.id}:${slotId}`);
          if (!seenHosts.has(g.id)) {
            seenHosts.add(g.id);
            hostQueue.push(g.id);
          }
        }
      }
    }

    const before: Record<string, V3> = {};
    const panels: Record<string, Panel> = {};
    for (const [pid, q] of Object.entries(s.panels)) {
      before[pid] = q.position;
      panels[pid] = idSet.has(pid) ? { ...q, position: add(q.position, delta) } : q;
    }

    // единый каскад от всего набора: общая стена двух полок не «перетаскивает»
    // вторую полку дважды (она уже сдвинута как член набора)
    const cascade = cascadePositions(panels, s.joints, [...idSet], riding);

    // честные заявки — как в movePanel
    let joints = cascade.joints;
    for (const [jid, j] of Object.entries(joints)) {
      const defJ = JOINT_DEFS[j.type];
      let slots: Joint['slots'] | null = null;
      for (const [slotId, slot] of Object.entries(j.slots)) {
        if (slotId === defJ.hostSlotId || !slot.occupiedBy) continue;
        const g = cascade.panels[slot.occupiedBy.panelId];
        if (!g) continue;
        const b = before[slot.occupiedBy.panelId];
        const moved =
          !b ||
          Math.abs(b.x - g.position.x) > 1e-9 ||
          Math.abs(b.y - g.position.y) > 1e-9 ||
          Math.abs(b.z - g.position.z) > 1e-9;
        if (!moved || isSeatedIn(j, slotId, g)) continue;
        slots = slots ?? { ...j.slots };
        slots[slotId] = { id: slot.id, occupiedBy: null };
      }
      if (slots) joints = { ...joints, [jid]: { ...j, slots } };
    }

    set({ panels: cascade.panels, joints, version: s.version + 1 });
  },

  moveProduct: (delta) => {
    const s = get();
    if (!Object.keys(s.panels).length) return;
    const panels: Record<string, Panel> = {};
    for (const [id, p] of Object.entries(s.panels)) {
      panels[id] = { ...p, position: add(p.position, delta) };
    }
    const joints: Record<string, Joint> = {};
    for (const [id, j] of Object.entries(s.joints)) {
      joints[id] = { ...j, position: add(j.position, delta) };
    }
    set({ panels, joints, version: s.version + 1 });
  },

  rotateProduct: (axis, deg = 90) => {
    const s = get();
    const ids = Object.keys(s.panels);
    if (!ids.length) return;
    pushHistory();
    const q = quatFromAxisAngle(axis === 'X' ? v3(1, 0, 0) : axis === 'Y' ? v3(0, 1, 0) : v3(0, 0, 1), deg);
    const c = productCenter(s.panels);

    const panels: Record<string, Panel> = {};
    for (const [id, p] of Object.entries(s.panels)) {
      panels[id] = {
        ...p,
        position: add(c, rotateV(q, sub(p.position, c))),
        rotation: quatMul(q, p.rotation),
      };
    }
    let joints: Record<string, Joint> = {};
    for (const [id, j] of Object.entries(s.joints)) {
      joints[id] = {
        ...j,
        position: add(c, rotateV(q, sub(j.position, c))),
        rotation: quatMul(q, j.rotation),
      };
    }
    // устраняем дрейф float: крепежи снова на своих рёбрах
    for (const pid of ids) {
      const r = resyncJoints(joints, panels, pid);
      if (r) joints = r;
    }
    set({ panels, joints, version: s.version + 1, message: t('msg.productRotated', { axis }) });
  },

  moveJoint: (id, position) => {
    const s = get();
    const j = s.joints[id];
    if (!j) return;
    const hostId = j.hostEdgeKey.split(':')[0];
    const host = s.panels[hostId];
    if (host) {
      const pr = projectJointToEdge(j, host, position);
      set({
        joints: { ...s.joints, [id]: { ...j, position: pr.position, edgeT: pr.edgeT } },
        version: s.version + 1,
      });
      return;
    }
    set({ joints: { ...s.joints, [id]: { ...j, position } }, version: s.version + 1 });
  },

  updateDragCandidate: (panelId, candidate) => {
    set({ drag: { panelId, candidate } });
  },

  endDrag: (panelId) => {
    const s = get();
    if (s.drag?.panelId === panelId) {
      set({ drag: null });
    }
  },

  applySnapCandidate: (panelId, candidate) => {
    const s = get();
    const p = s.panels[panelId];
    if (!p) return;

    if (candidate.error) {
      set({ message: tr(candidate.error), drag: null });
      return;
    }
    const seated = { ...p, position: candidate.guestPosition };

    if (candidate.kind === 'reuse' && candidate.jointId && candidate.slotId) {
      if (!s.joints[candidate.jointId]) return;
      set({
        joints: claimSlots(s.joints, seated),
        panels: { ...s.panels, [panelId]: seated },
        drag: null,
        version: s.version + 1,
      });
      return;
    }

    if (candidate.kind === 'newJoint' && candidate.newJoint) {
      const nj = candidate.newJoint;
      const hostPanelId = nj.hostEdgeKey.split(':')[0];
      const hostEdge = Number(nj.hostEdgeKey.split(':')[1].slice(1));
      const joint = makeJoint(
        nextId('j'),
        nj.type,
        nj.position,
        nj.rotation,
        nj.plane,
        nj.hostEdgeKey,
        hostPanelId,
        hostEdge,
        computeEdgeT(nj, s.panels[hostPanelId], hostEdge),
      );
      if (candidate.slotId) joint.slots[candidate.slotId].occupiedBy = { panelId, edge: candidate.guestEdge };

      set({
        joints: claimSlots({ ...s.joints, [joint.id]: joint }, seated),
        jointsByEdge: {
          ...s.jointsByEdge,
          [nj.hostEdgeKey]: [...(s.jointsByEdge[nj.hostEdgeKey] ?? []), joint.id],
        },
        panels: { ...s.panels, [panelId]: seated },
        drag: null,
        version: s.version + 1,
      });
      return;
    }

    set({ drag: null });
  },

  mountJoint: (type, hostPanelId, hostEdge, point?, viewFrom?) => {
    const s = get();
    const host = s.panels[hostPanelId];
    if (!host) return null;
    if (Object.keys(s.joints).length >= JOINT_CAP) {
      set({ message: t('msg.jointCap', { n: JOINT_CAP }) });
      return null;
    }
    // умная сторона свободных пазов: не упираться в панели, смотреть на зрителя, иначе — вверх
    const res = mountJointOnEdge(type, host, hostEdge, {
      joints: s.joints,
      jointsByEdge: s.jointsByEdge,
    }, point, { viewFrom, panels: Object.values(s.panels) });
    if ('error' in res) {
      set({ message: tr(res.error) });
      return null;
    }
    // точка отката — только когда установка реально состоится
    pushHistory();
    const m = res.joint;
    const joint = makeJoint(
      nextId('j'),
      m.type,
      m.position,
      m.rotation,
      m.plane,
      m.hostEdgeKey,
      hostPanelId,
      hostEdge,
      m.edgeT,
    );
    // крепёж, поставленный кликом, сразу занимает пазы панелями, уже стоящими
    // в них вплотную к упорам (иначе инспектор показывает «свободен», а
    // «+ Добавить панель» пробует вставить вторую панель в занятый паз)
    const claimed = claimExistingPanels(joint, s.panels);
    set({
      joints: { ...s.joints, [claimed.id]: claimed },
      jointsByEdge: {
        ...s.jointsByEdge,
        [m.hostEdgeKey]: [...(s.jointsByEdge[m.hostEdgeKey] ?? []), joint.id],
      },
      version: s.version + 1,
      ...(m.flipReason === 'blocked'
        ? { message: t('msg.flipBlocked') }
        : {}),
    });
    return joint.id;
  },

  snapIntoSlot: (panelId, jointId, slotId) => {
    const s = get();
    const p = s.panels[panelId];
    const j = s.joints[jointId];
    if (!p || !j) return;
    const seat = seatInSlot(j, slotId, p.actual.length, p.position);
    if (!seat) return;
    pushHistory();
    const seated = { ...p, position: seat.position, rotation: seat.rotation };
    set({
      joints: claimSlots(s.joints, seated),
      panels: { ...s.panels, [panelId]: seated },
      version: s.version + 1,
    });
  },

  // Первый шаг сборки стеллажа из PDF: полка, по два L-крепежа на каждый торец,
  // стенки встают в свободные пазы; сверху — по два T-крепежа на каждую стенку,
  // развёрнутых зеркально так, что их центральный паз смотрит внутрь конструкции.
  loadDemo: () => {
    const pre = snapshotFrom(get());
    suppressHistory = true;
    try {
      get().clearAll();
      const shelf = get().addPanel(500, 400);

      for (const edge of [1, 3]) {
        const eg = panelEdges(get().panels[shelf])[edge];
        for (const t of [0.08, 0.92]) get().mountJoint('L', shelf, edge, lerp(eg.start, eg.end, t));
      }

      const walls = [get().addPanel(400, 400), get().addPanel(400, 400)];
      const tJoints: string[] = [];
      for (const w of walls) {
        const eg = panelEdges(get().panels[w])[1];
        for (const t of [0.08, 0.92]) {
          const jid = get().mountJoint('T', w, 1, lerp(eg.start, eg.end, t));
          if (jid) tJoints.push(jid);
        }
      }
      // зеркальный разворот: центральный паз (S) направляем к центру полки
      for (const id of tJoints) get().flipJoint(id);
    } finally {
      suppressHistory = false;
    }

    set((st) => {
      const past = [...st.past, pre];
      if (past.length > HISTORY_LIMIT) past.shift();
      return {
        past,
        future: [],
        selection: null,
        version: get().version + 1,
        dirty: true,
        message: t('msg.demo'),
      };
    });
  },

  clearAll: () => {
    // историю НЕ обнуляем: очистка сцены — обычное действие, Ctrl+Z её отменяет
    pushHistory();
    set({ panels: {}, joints: {}, jointsByEdge: {}, selection: null, drag: null, hovered: null, dirty: false, version: get().version + 1 });
  },

  saveToFile: () => {
    const s = get();
    const data = {
      version: 1,
      panels: Object.values(s.panels),
      joints: Object.values(s.joints),
      jointsByEdge: s.jointsByEdge,
      prices: s.prices,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mebel-project.json';
    a.click();
    URL.revokeObjectURL(url);
    set({ dirty: false, message: t('msg.savedFile') });
  },

  loadFromFile: (data) => {
    pushHistory();
    const panels: Record<string, Panel> = {};
    for (const p of data.panels) panels[p.id] = p;
    const joints: Record<string, Joint> = {};
    for (const j of data.joints) joints[j.id] = j;

    let maxId = 1;
    for (const id of [...Object.keys(panels), ...Object.keys(joints)]) {
      const m = /^(p|j)(\d+)$/.exec(id);
      if (m) maxId = Math.max(maxId, +m[2]);
    }
    idCounter = maxId + 1;

    let synced = joints;
    for (const pid of Object.keys(panels)) {
      const r = resyncJoints(synced, panels, pid);
      if (r) synced = r;
    }

    // ремонт старых моделей: свободные пазы, в которых физически стоят панели,
    // получают честные заявки (баг «Стеллаж 2х2»: j29/j30 R/S пусты при
    // стоящих p28/p22 — крепеж ставился кликом после сборки яруса)
    for (const [jid, j] of Object.entries(synced)) {
      const c = claimExistingPanels(j, panels);
      if (c !== j) synced = { ...synced, [jid]: c };
    }

    // ремонт записанного ребра: старые модели штамповали одно ребро во все пазы,
    // захваченные панелью, — «Видимая часть» врала на глубину паза. Хост-пазы не
    // трогаем (их ребро задано hostEdgeKey), null от хелпера — «замороженная»
    // ручная посадка не на упоре — тоже оставляем как есть.
    for (const [jid, j] of Object.entries(synced)) {
      const hostSlotId = JOINT_DEFS[j.type].hostSlotId;
      let slots: Joint['slots'] | null = null;
      for (const ws of worldSlots(j)) {
        const slot = j.slots[ws.def.id];
        if (ws.def.id === hostSlotId || !slot?.occupiedBy) continue;
        const g = panels[slot.occupiedBy.panelId];
        if (!g) continue;
        const edge = guestEdgeAt(g, ws.snapPoint);
        if (edge === null || edge === slot.occupiedBy.edge) continue;
        slots = slots ?? { ...j.slots };
        slots[ws.def.id] = { ...slot, occupiedBy: { ...slot.occupiedBy, edge } };
      }
      if (slots) synced = { ...synced, [jid]: { ...j, slots } };
    }

    const jbe: Record<string, string[]> = {};
    for (const j of Object.values(synced)) {
      jbe[j.hostEdgeKey] = [...(jbe[j.hostEdgeKey] ?? []), j.id];
    }
    set({
      panels,
      joints: synced,
      jointsByEdge: jbe,
      selection: null,
      drag: null,
      dirty: false,
      version: get().version + 1,
    });
  },
}));

function panelMinCornerZ(p: Panel): number {
  const { len, wid, thk } = panelAxes(p);
  let zmin = Infinity;
  for (const a of [-1, 1])
    for (const b of [-1, 1])
      for (const c of [-1, 1]) {
        const z =
          p.position.z +
          len.z * a * (p.actual.length / 2) +
          wid.z * b * (p.actual.width / 2) +
          thk.z * c * (p.thickness / 2);
        if (z < zmin) zmin = z;
      }
  return zmin;
}

function findFreeSlotInsert(
  joints: Record<string, Joint>,
  panels: Record<string, Panel>,
  p: Panel,
): { jointId: string; slotId: string; position: V3; rotation: { x: number; y: number; z: number; w: number } } | null {
  const existing = Object.values(panels).map((x) => panelAabb(x));
  for (const jid of Object.keys(joints).sort()) {
    const j = joints[jid];
    const def = JOINT_DEFS[j.type];
    for (const sd of def.slots) {
      if (sd.id === def.hostSlotId) continue;
      if (j.slots[sd.id]?.occupiedBy) continue;
      // вдоль паза новая панель встаёт по центру ребра хоста, а не по центру крепежа
      const host = panels[j.hostEdgeKey.split(':')[0]];
      const hostEdge = host ? panelEdges(host)[Number(j.hostEdgeKey.split(':')[1].slice(1))] : null;
      const seat = seatInSlot(j, sd.id, p.actual.length, hostEdge?.mid ?? null);
      if (!seat) continue;
      const cand = { ...p, position: seat.position, rotation: seat.rotation };
      if (existing.every((e) => !aabbOverlap(e, panelAabb(cand)))) {
        return { jointId: jid, slotId: sd.id, position: seat.position, rotation: seat.rotation };
      }
    }
  }
  return null;
}

