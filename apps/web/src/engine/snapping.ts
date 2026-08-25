import type { EdgeKey, Joint, JointType, Panel, PlaneName, Quat, SlotDef, SnapCandidate, V3 } from './types';
import { JOINT_DEFS, SNAP_THRESHOLD, CUBE_GAP } from './constants';
import { add, clamp, cross, dist, dot, isParallel, mulS, neg, norm, quatDot, quatFromBasis, quantize, sub, closestPointOnSeg, v3 } from './math';
import { panelEdges, panelAxes, edgeKey, panelContains } from './panelGeometry';
import { worldSlots, slotNormal } from './joints';
import type { EdgeGeom } from './panelGeometry';

export interface SnapContext {
  joints: Record<string, Joint>;
  jointsByEdge: Record<string, string[]>;
}

const UP = v3(0, 1, 0);

export function rotateLocal(q: Quat, v: V3): V3 {
  const u = { x: q.x, y: q.y, z: q.z };
  const t = mulS(cross(u, v), 2);
  return {
    x: v.x + t.x * q.w + (u.y * t.z - u.z * t.y),
    y: v.y + t.y * q.w + (u.z * t.x - u.x * t.z),
    z: v.z + t.z * q.w + (u.x * t.y - u.y * t.x),
  };
}

/** Поворот крепежа, при котором паз `sd` смотрит заданной мировой тройкой (run, entry, run×entry). */
export function slotRotation(sd: SlotDef, run: V3, entry: V3): Quat {
  const w = [run, entry, cross(run, entry)];
  const l = [sd.run, sd.entry, slotNormal(sd)];
  const col = (k: 'x' | 'y' | 'z') =>
    add(add(mulS(w[0], l[0][k]), mulS(w[1], l[1][k])), mulS(w[2], l[2][k]));
  return quatFromBasis(col('x'), col('y'), col('z'));
}

/**
 * Поворот крепежа, посаженного хост-пазом на ребро панели:
 * паз идёт вдоль ребра (`u`), панель уходит внутрь себя (`-slideQ`).
 * `flip` — оставшаяся свобода: разворот на 180° вокруг панели, т.е. в какую
 * сторону от неё смотрят свободные пазы.
 */
export function basisForHost(sd: SlotDef, u: V3, slideQ: V3, flip: 1 | -1 = 1): Quat {
  return slotRotation(sd, mulS(u, flip), neg(slideQ));
}

/**
 * Текущая сторона крепежа на ребре-хозяине: ближайший из двух базисов
 * (flip = 1 | -1). Rotation в данных сцены всегда один из кандидатов
 * (калибровка модели применяется только при рендере), поэтому сравнение
 * кватернионов по модулю (q и −q — один и тот же поворот) надёжно.
 */
export function currentFlip(joint: Joint, u: V3, slideQ: V3): 1 | -1 {
  const def = JOINT_DEFS[joint.type];
  const hostSlot = def.slots.find((s) => s.id === def.hostSlotId)!;
  const d1 = Math.abs(quatDot(joint.rotation, basisForHost(hostSlot, u, slideQ, 1)));
  const dm1 = Math.abs(quatDot(joint.rotation, basisForHost(hostSlot, u, slideQ, -1)));
  return dm1 > d1 + 1e-9 ? -1 : 1;
}

/** По умолчанию свободные пазы смотрят вверх (стенки встают на полку, а не под неё). */
function preferredFlip(type: JointType, u: V3, slideQ: V3): 1 | -1 {
  const def = JOINT_DEFS[type];
  const hostSlot = def.slots.find((s) => s.id === def.hostSlotId)!;
  const score = (flip: 1 | -1) => {
    const rot = basisForHost(hostSlot, u, slideQ, flip);
    return def.slots
      .filter((s) => s.id !== def.hostSlotId)
      .reduce((acc, s) => acc + dot(rotateLocal(rot, s.entry), UP), 0);
  };
  return score(-1) > score(1) + 1e-6 ? -1 : 1;
}

export type FlipReason = 'blocked' | 'camera' | null;

export interface MountHint {
  /** позиция наблюдателя (камеры): свободные пазы предпочитают смотреть на зрителя */
  viewFrom?: V3;
  /** панели сцены: свободные пазы не должны упираться в занятое место */
  panels?: Panel[];
}

/** длина пробы места под панель у свободного паза, мм */
const PROBE_LEN = 300;
const PROBE_STEP = 24;
const PROBE_TOL = 6;

function slotBlocked(stop: V3, entry: V3, panels: Panel[], hostId: string): boolean {
  for (let d = 16; d <= PROBE_LEN; d += PROBE_STEP) {
    const p = add(stop, mulS(entry, d));
    for (const pl of panels) {
      if (pl.id === hostId) continue;
      if (panelContains(pl, p, PROBE_TOL)) return true;
    }
  }
  return false;
}

/**
 * Какой стороной развернуть крепеж при ручной установке. Приоритеты:
 * 1) «blocked» — с привычной стороны свободным пазам нет места (там уже панели);
 * 2) «camera» — пазы смотрят на зрителя;
 * 3) фолбэк — прежнее поведение: пазы смотрят вверх.
 */
export function chooseFlip(
  type: JointType,
  u: V3,
  slideQ: V3,
  grip: V3,
  hostId: string,
  hint?: MountHint,
): { flip: 1 | -1; reason: FlipReason } {
  const def = JOINT_DEFS[type];
  const hostSlot = def.slots.find((s) => s.id === def.hostSlotId)!;
  const freeSlots = def.slots.filter((s) => s.id !== def.hostSlotId);

  const metrics = (flip: 1 | -1) => {
    const rot = basisForHost(hostSlot, u, slideQ, flip);
    let blocked = 0;
    let vis = 0;
    let up = 0;
    for (const sd of freeSlots) {
      const entry = rotateLocal(rot, sd.entry);
      up += dot(entry, UP);
      if (hint?.viewFrom) vis += dot(entry, norm(sub(hint.viewFrom, grip)));
      if (hint?.panels?.length) {
        // мировая точка упора паза при этом развороте
        const stop = add(grip, sub(rotateLocal(rot, sd.snapPoint), rotateLocal(rot, hostSlot.snapPoint)));
        if (slotBlocked(stop, entry, hint.panels, hostId)) blocked++;
      }
    }
    return { blocked, vis, up };
  };

  const m1 = metrics(1);
  const m2 = metrics(-1);
  if ((hint?.panels?.length ?? 0) > 0 && m1.blocked !== m2.blocked)
    return { flip: m1.blocked < m2.blocked ? 1 : -1, reason: 'blocked' };
  if (hint?.viewFrom && Math.abs(m1.vis - m2.vis) > 1e-3)
    return { flip: m1.vis > m2.vis ? 1 : -1, reason: 'camera' };
  return { flip: preferredFlip(type, u, slideQ), reason: null };
}

export function findEdgeSpot(
  existing: { edgeT: number; footprint: number }[],
  desiredT: number,
  edgeLen: number,
  footprint: number,
): number | null {
  const sorted = [...existing].sort((a, b) => a.edgeT - b.edgeT);
  const candidates: number[] = [desiredT, footprint / 2, edgeLen - footprint / 2];
  for (const e of sorted) {
    candidates.push(e.edgeT + (e.footprint + footprint) / 2 + CUBE_GAP);
    candidates.push(e.edgeT - (e.footprint + footprint) / 2 - CUBE_GAP);
  }
  candidates.sort((a, b) => Math.abs(a - desiredT) - Math.abs(b - desiredT));
  for (const c of candidates) {
    const t = clamp(c, footprint / 2, edgeLen - footprint / 2);
    const ok = sorted.every(
      (e) => Math.abs(t - e.edgeT) >= (e.footprint + footprint) / 2 + CUBE_GAP - 1e-6,
    );
    if (ok) return t;
  }
  return null;
}

export function existingOnEdge(ctx: SnapContext, key: EdgeKey): { edgeT: number; footprint: number }[] {
  return (ctx.jointsByEdge[key] ?? []).map((jid) => {
    const j = ctx.joints[jid];
    return { edgeT: j.edgeT, footprint: JOINT_DEFS[j.type].footprintAlongRun };
  });
}

/** Ориентация гостя подходит пазу: ребро вдоль паза, нормаль вдоль нормали паза, подходит со стороны входа. */
function guestFitsSlot(v: V3, wP: V3, slideP: V3, run: V3, entry: V3, normal: V3): boolean {
  return isParallel(v, run) && isParallel(wP, normal) && dot(slideP, entry) < -0.9;
}

/**
 * Расстояние от торца гостя до пути вставки (от входа паза до упора).
 * Вдоль паза панель ездит свободно, поэтому эта ось из расчёта убирается.
 */
function distToInsertion(mid: V3, stop: V3, entry: V3, depth: number, along: V3): number {
  const flat = (p: V3) => sub(p, mulS(along, dot(p, along)));
  const p = flat(mid);
  return dist(p, closestPointOnSeg(p, flat(stop), flat(add(stop, mulS(entry, depth)))));
}

/** Панель садится до упора, но вдоль паза остаётся там, куда её притащили. */
function seatPanel(stop: V3, entry: V3, run: V3, halfLen: number, current: V3): V3 {
  const target = add(stop, mulS(entry, halfLen));
  return add(target, mulS(run, dot(sub(current, target), run)));
}

/** Крепеж должен попадать в пределы торца гостя, а не «примагничиваться» издалека. */
function overlapsGuestEdge(point: V3, eg: EdgeGeom, v: V3): boolean {
  const c = dot(sub(point, eg.start), v);
  return c > -SNAP_THRESHOLD && c < eg.length + SNAP_THRESHOLD;
}

export function findSnap(moving: Panel, others: Panel[], ctx: SnapContext): SnapCandidate | null {
  let best: SnapCandidate | null = null;
  const pe = panelEdges(moving);
  const wP = quantize(panelAxes(moving).thk);
  const halfLen = moving.actual.length / 2;
  const take = (c: SnapCandidate) => {
    if (!best || c.distance < best.distance) best = c;
  };

  for (const eg of [pe[1], pe[3]]) {
    const slideP = quantize(eg.slideDir);
    const v = quantize(eg.axis);

    // 1. свободный паз уже стоящего крепежа
    for (const j of Object.values(ctx.joints)) {
      for (const ws of worldSlots(j)) {
        if (j.slots[ws.def.id]?.occupiedBy) continue;
        if (!guestFitsSlot(v, wP, slideP, ws.run, ws.entry, ws.normal)) continue;
        if (!overlapsGuestEdge(ws.snapPoint, eg, v)) continue;
        const d = distToInsertion(eg.mid, ws.snapPoint, ws.entry, ws.def.depth, ws.run);
        if (d > SNAP_THRESHOLD) continue;
        take({
          kind: 'reuse',
          jointType: j.type,
          jointId: j.id,
          slotId: ws.def.id,
          guestEdge: eg.index as 1 | 3,
          guestPosition: seatPanel(ws.snapPoint, ws.entry, ws.run, halfLen, moving.position),
          distance: d,
        });
      }
    }

    // 2. новый крепеж на ребре соседней панели: нормали перпендикулярны → угол (L),
    //    нормали параллельны → панели в одну линию (T)
    for (const q of others) {
      const wQ = quantize(panelAxes(q).thk);
      const type: JointType = isParallel(wQ, wP) ? 'T' : 'L';
      const def = JOINT_DEFS[type];
      const hostSlot = def.slots.find((s) => s.id === def.hostSlotId)!;

      for (const qg of panelEdges(q)) {
        const u = quantize(qg.axis);
        if (!isParallel(u, v)) continue;
        const slideQ = quantize(qg.slideDir);
        const key = edgeKey(q.id, qg.index);

        // при равном расстоянии выигрывает ориентация со свободными пазами вверх
        for (const flip of preferredFlip(type, u, slideQ) === 1 ? ([1, -1] as const) : ([-1, 1] as const)) {
          const rot = basisForHost(hostSlot, u, slideQ, flip);
          for (const sd of def.slots) {
            if (sd.id === def.hostSlotId) continue;
            const run = rotateLocal(rot, sd.run);
            const entry = rotateLocal(rot, sd.entry);
            const normal = rotateLocal(rot, slotNormal(sd));
            if (!guestFitsSlot(v, wP, slideP, run, entry, normal)) continue;

            const t = findEdgeSpot(
              existingOnEdge(ctx, key),
              edgeParam(eg, qg) * qg.length,
              qg.length,
              def.footprintAlongRun,
            );
            if (t === null) {
              take({
                kind: 'newJoint',
                jointType: type,
                guestEdge: eg.index as 1 | 3,
                guestPosition: moving.position,
                distance: SNAP_THRESHOLD,
                error: 'Нет места на ребре для ещё одного крепежа',
              });
              continue;
            }
            const pos = sub(lerpOnEdge(qg, t / qg.length), rotateLocal(rot, hostSlot.snapPoint));
            const stop = add(pos, rotateLocal(rot, sd.snapPoint));
            if (!overlapsGuestEdge(stop, eg, v)) continue;
            const d = distToInsertion(eg.mid, stop, entry, sd.depth, u);
            if (d > SNAP_THRESHOLD) continue;
            take({
              kind: 'newJoint',
              jointType: type,
              slotId: sd.id,
              guestEdge: eg.index as 1 | 3,
              newJoint: { type, position: pos, rotation: rot, plane: planeName(wQ), hostEdgeKey: key },
              guestPosition: seatPanel(stop, entry, run, halfLen, moving.position),
              distance: d,
            });
          }
        }
      }
    }
  }

  return best;
}

export interface MountedJointInfo {
  type: 'L' | 'T' | 'X';
  position: V3;
  rotation: Quat;
  plane: PlaneName;
  hostEdgeKey: EdgeKey;
  edgeT: number;
  /** почему выбран разворот свободных пазов (см. chooseFlip) */
  flipReason: FlipReason;
}

export function mountJointOnEdge(
  type: 'L' | 'T' | 'X',
  hostPanel: Panel,
  hostEdge: number,
  ctx: SnapContext,
  desired?: V3,
  hint?: MountHint,
): { joint: MountedJointInfo } | { error: string } {
  const qg = panelEdges(hostPanel)[hostEdge];
  const { thk: w } = panelAxes(hostPanel);
  const qw = quantize(w);
  const u = quantize(qg.axis);
  const slideQ = quantize(qg.slideDir);
  const def = JOINT_DEFS[type];
  const hostSlot = def.slots.find((s) => s.id === def.hostSlotId)!;
  let desiredT = def.footprintAlongRun / 2;
  if (desired) {
    const cp = closestPointOnSeg(desired, qg.start, qg.end);
    desiredT = Math.hypot(cp.x - qg.start.x, cp.y - qg.start.y, cp.z - qg.start.z);
  }
  // место на ребре не зависит от разворота — ищем его до выбора стороны
  const t = findEdgeSpot(
    existingOnEdge(ctx, edgeKey(hostPanel.id, hostEdge)),
    desiredT,
    qg.length,
    def.footprintAlongRun,
  );
  if (t === null) return { error: 'Нет места на ребре' };
  const grip = lerpOnEdge(qg, t / qg.length);
  const { flip, reason } = chooseFlip(type, u, slideQ, grip, hostPanel.id, hint);
  const rot = basisForHost(hostSlot, u, slideQ, flip);
  const pos = sub(grip, rotateLocal(rot, hostSlot.snapPoint));
  return {
    joint: {
      type, position: pos, rotation: rot, plane: planeName(qw),
      hostEdgeKey: edgeKey(hostPanel.id, hostEdge), edgeT: t,
      flipReason: reason,
    },
  };
}

function edgeParam(guestEdge: { mid: V3 }, hostEdge: { start: V3; end: V3; length: number }): number {
  const c = closestPointOnSeg(guestEdge.mid, hostEdge.start, hostEdge.end);
  const l = hostEdge.length;
  const t = l > 1e-6 ? Math.hypot(c.x - hostEdge.start.x, c.y - hostEdge.start.y, c.z - hostEdge.start.z) / l : 0.5;
  return clamp(t, 0, 1);
}

function lerpOnEdge(edge: { start: V3; end: V3 }, t: number): V3 {
  return {
    x: edge.start.x + (edge.end.x - edge.start.x) * t,
    y: edge.start.y + (edge.end.y - edge.start.y) * t,
    z: edge.start.z + (edge.end.z - edge.start.z) * t,
  };
}

export function planeName(sz: V3): 'XY' | 'XZ' | 'YZ' {
  const ax = Math.abs(sz.x);
  const ay = Math.abs(sz.y);
  if (ax > 0.5) return 'YZ';
  if (ay > 0.5) return 'XZ';
  return 'XY';
}

export const basisX = (rot: Quat): V3 => rotateLocal(rot, v3(1, 0, 0));

export function jointGripPoint(joint: Joint, hostPanel: Panel): V3 {
  const edge = Number(joint.hostEdgeKey.split(':')[1].slice(1)) as 0 | 1 | 2 | 3;
  const qg = panelEdges(hostPanel)[edge];
  if (!qg) return { ...joint.position };
  const t = clamp(joint.edgeT, 0, qg.length);
  return lerpOnEdge(qg, t / qg.length);
}

export function jointWorldPosition(joint: Joint, hostPanel: Panel): V3 {
  const def = JOINT_DEFS[joint.type];
  const hostSlot = def.slots.find((s) => s.id === def.hostSlotId)!;
  return sub(jointGripPoint(joint, hostPanel), rotateLocal(joint.rotation, hostSlot.snapPoint));
}

export function projectJointToEdge(joint: Joint, hostPanel: Panel, desired: V3): { position: V3; edgeT: number } {
  const edge = Number(joint.hostEdgeKey.split(':')[1].slice(1)) as 0 | 1 | 2 | 3;
  const qg = panelEdges(hostPanel)[edge];
  if (!qg) return { position: desired, edgeT: joint.edgeT };
  const def = JOINT_DEFS[joint.type];
  const hostSlot = def.slots.find((s) => s.id === def.hostSlotId)!;
  const grip = add(desired, rotateLocal(joint.rotation, hostSlot.snapPoint));
  const cp = closestPointOnSeg(grip, qg.start, qg.end);
  const edgeT = clamp(Math.hypot(cp.x - qg.start.x, cp.y - qg.start.y, cp.z - qg.start.z), 0, qg.length);
  return {
    position: sub(cp, rotateLocal(joint.rotation, hostSlot.snapPoint)),
    edgeT,
  };
}

/** Поза панели, вставленной в паз крепежа до упора (используется при «+ Добавить панель»). */
export function seatInSlot(
  joint: Joint,
  slotId: string,
  panelLength: number,
  alongRun: V3 | null,
): { position: V3; rotation: Quat } | null {
  const sd = JOINT_DEFS[joint.type].slots.find((s) => s.id === slotId);
  if (!sd) return null;
  const run = rotateLocal(joint.rotation, sd.run);
  const entry = rotateLocal(joint.rotation, sd.entry);
  const stop = add(joint.position, rotateLocal(joint.rotation, sd.snapPoint));
  const base = add(stop, mulS(entry, panelLength / 2));
  return {
    // длина панели — вдоль входа паза, ширина — вдоль паза, толщина — по нормали паза
    rotation: quatFromBasis(entry, run, cross(entry, run)),
    position: alongRun ? add(base, mulS(run, dot(sub(alongRun, base), run))) : base,
  };
}

/**
 * Размер панели вдоль входа паза: длина при посадке торцом (entry ∥ оси длины)
 * или ШИРИНА при посадке продольной кромкой (entry ∥ оси ширины — паз держит
 * панель за длинный край, как задняя стенка в пазах полок «Тумбы 2х1»).
 * Возвращается ПОЛНЫЙ размер: seatInSlot сам берёт половину от него.
 */
export function slotGuestExtent(joint: Joint, slotId: string, panel: Panel): number {
  const sd = JOINT_DEFS[joint.type].slots.find((s) => s.id === slotId);
  if (!sd) return panel.actual.length;
  const entryW = rotateLocal(joint.rotation, sd.entry);
  return Math.abs(dot(entryW, panelAxes(panel).wid)) > 0.9
    ? panel.actual.width
    : panel.actual.length;
}

/**
 * Панель реально сидит в этом пазу (позиционный критерий §30): вдоль входа она
 * стоит на упоре (свой экстент — торец или продольная кромка), из плоскости
 * паза не смещена; вдоль паза свободна. Используется каскадом ресайза:
 * пересаживаются только действительно сидящие гости — «замороженные» ручные
 * посадки легаси-моделей не дёргаются.
 */
export function isSeatedIn(joint: Joint, slotId: string, panel: Panel, tol = 6): boolean {
  const sd = JOINT_DEFS[joint.type].slots.find((s) => s.id === slotId);
  if (!sd) return false;
  const entryW = rotateLocal(joint.rotation, sd.entry);
  const normW = cross(entryW, rotateLocal(joint.rotation, sd.run));
  const stop = add(joint.position, rotateLocal(joint.rotation, sd.snapPoint));
  const rel = sub(panel.position, stop);
  return (
    Math.abs(dot(rel, entryW) - slotGuestExtent(joint, slotId, panel) / 2) <= tol &&
    Math.abs(dot(rel, normW)) <= tol
  );
}

/** допуск «упор внутри габарита панели» при авто-заявке свободных пазов, мм (как PROBE_TOL) */
const CLAIM_TOL = 6;

/**
 * Каким ребром панель сидит в пазу с упором в мировой точке `stop`: торцевым
 * (|проекция на длину| = длина/2 → e1/e3) либо продольной кромкой
 * (|проекция на ширину| = ширина/2 → e2/e0). Кромка должна быть на границе
 * габарита, а не внутри него; null — упор не лежит ни на одной кромке, ребро по
 * геометрии не определяется. Записывается в occupiedBy.edge и влияет на
 * «Видимую часть» панели (panelHidden/visibleDims).
 */
export function guestEdgeAt(panel: Panel, stop: V3, tol = CLAIM_TOL): 0 | 1 | 2 | 3 | null {
  const ax = panelAxes(panel);
  const rel = sub(stop, panel.position);
  const offEnd = Math.abs(Math.abs(dot(rel, ax.len)) - panel.actual.length / 2);
  const offSide = Math.abs(Math.abs(dot(rel, ax.wid)) - panel.actual.width / 2);
  if (offEnd <= tol && offEnd <= offSide) return dot(rel, ax.len) >= 0 ? 1 : 3;
  if (offSide <= tol) return dot(rel, ax.wid) >= 0 ? 2 : 0;
  return null;
}

/**
 * Занять свободные пазы крепежа панелями, которые уже физически стоят в них.
 * Крепёж, поставленный кликом на ребро существующей сборки, создаётся только с
 * занятым хост-пазом — соседние панели, стоящие в его свободных пазах вплотную
 * к упорам, оставались «невидимыми» для инспектора и «+ Добавить панель»
 * (баги моделей «Стеллаж 2х2»: j29/j30 R/S; «Тумба 2х1»: j56–j59 B).
 *
 * Панель считается сидящей в пазу, если:
 * - толщина параллельна нормали паза;
 * - упор паза лежит на одной из ЧЕТЫРЁХ кромок панели OBB (с допуском
 *   CLAIM_TOL): торцевой (|вдоль длины| = длина/2 → заявка e1/e3) либо
 *   продольной (|вдоль ширины| = ширина/2 → заявка e0/e2) — паз 16 мм
 *   охватывает любую 16-мм кромку, как паз S держит полку за длинный край;
 * - отклонение из плоскости паза ≤ CLAIM_TOL.
 * Вдоль паза панель свободна. Возвращает новый Joint либо тот же объект.
 */
export function claimExistingPanels(joint: Joint, panels: Record<string, Panel>): Joint {
  const def = JOINT_DEFS[joint.type];
  let slots = joint.slots;
  const hostId = joint.hostEdgeKey.split(':')[0];

  for (const sd of def.slots) {
    if (sd.id === def.hostSlotId) continue;
    if (slots[sd.id]?.occupiedBy) continue;
    const runW = rotateLocal(joint.rotation, sd.run);
    const entryW = rotateLocal(joint.rotation, sd.entry);
    const normW = cross(entryW, runW);
    const stop = add(joint.position, rotateLocal(joint.rotation, sd.snapPoint));

    for (const pid of Object.keys(panels).sort()) {
      if (pid === hostId) continue;
      const p = panels[pid];
      const ax = panelAxes(p);
      if (!isParallel(ax.thk, normW)) continue;
      if (!panelContains(p, stop, CLAIM_TOL)) continue;
      const edge = guestEdgeAt(p, stop);
      if (edge === null) continue;
      slots = { ...slots, [sd.id]: { id: sd.id, occupiedBy: { panelId: pid, edge } } };
      break; // один габаритный слот — одна панель
    }
  }

  return slots === joint.slots ? joint : { ...joint, slots };
}
