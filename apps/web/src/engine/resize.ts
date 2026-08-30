/**
 * Чистая геометрия ресайза и каскада (переехала из store/sceneStore.ts, §68):
 * секции ресайза по мировым осям, каскад пересадки панелей в пазы, ресинк
 * крепежей. Никакого THREE и Zustand — данные на входе, данные на выходе.
 */
import type { Joint, Panel, V3 } from './types';
import { JOINT_DEFS } from './constants';
import { v3, add, sub, dot, clamp, dist, isParallel, rotateV } from './math';
import { sameOrientation, panelAxes, panelEdges, panelContains } from './panelGeometry';
import { seatInSlot, slotGuestExtent, guestEdgeAt, jointWorldPosition, isSeatedIn } from './snapping';
import { worldSlots } from './joints';

/**
 * Одна панель садится сразу во все крепежи, чьи пазы она физически заняла
 * (на торце обычно стоит два крепежа) — иначе «свободные» пазы врут.
 * Ребро в заявке — по геометрии упора (guestEdgeAt): разные крепежи держат одну
 * панель за разные рёбра, единое ребро на все пазы врало бы «Видимой частью».
 */
export function claimSlots(joints: Record<string, Joint>, p: Panel): Record<string, Joint> {
  const thk = panelAxes(p).thk;
  let out = joints;
  for (const [id, j] of Object.entries(joints)) {
    for (const ws of worldSlots(j)) {
      const slot = j.slots[ws.def.id];
      if (!slot || slot.occupiedBy) continue;
      if (!isParallel(ws.normal, thk)) continue;
      if (!panelContains(p, ws.snapPoint)) continue;
      const edge = guestEdgeAt(p, ws.snapPoint);
      if (edge === null) continue;
      if (out === joints) out = { ...joints };
      out[id] = {
        ...out[id],
        slots: { ...out[id].slots, [ws.def.id]: { ...slot, occupiedBy: { panelId: p.id, edge } } },
      };
    }
  }
  return out;
}

export function panelAabb(p: Panel) {
  const { len, wid, thk } = panelAxes(p);
  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1]) {
        const c = {
          x: p.position.x + len.x * sx * (p.actual.length / 2) + wid.x * sy * (p.actual.width / 2) + thk.x * sz * (p.thickness / 2),
          y: p.position.y + len.y * sx * (p.actual.length / 2) + wid.y * sy * (p.actual.width / 2) + thk.y * sz * (p.thickness / 2),
          z: p.position.z + len.z * sx * (p.actual.length / 2) + wid.z * sy * (p.actual.width / 2) + thk.z * sz * (p.thickness / 2),
        };
        for (let k = 0; k < 3; k++) {
          const v = [c.x, c.y, c.z][k];
          if (v < min[k]) min[k] = v;
          if (v > max[k]) max[k] = v;
        }
      }
  return { min, max };
}

/** Мировая ось редактируемого габарита (ЕСКД). */
export type WorldAxis = 'X' | 'Y' | 'Z';

const AXIS_VEC: Record<WorldAxis, V3> = { X: v3(1, 0, 0), Y: v3(0, 1, 0), Z: v3(0, 0, 1) };
const AXIS_IDX: Record<WorldAxis, 0 | 1 | 2> = { X: 0, Y: 1, Z: 2 };

/** Минимальный размер панели по осям каталога (ресайз-минимум). */
export const MIN_PANEL_DIM = 80;

/** Габаритная рамка всех панелей (чистая, без THREE). */
export function aabbOf(panels: Record<string, Panel>): { min: number[]; max: number[] } {
  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  for (const p of Object.values(panels)) {
    const b = panelAabb(p);
    for (let k = 0; k < 3; k++) {
      if (b.min[k] < min[k]) min[k] = b.min[k];
      if (b.max[k] > max[k]) max[k] = b.max[k];
    }
  }
  return { min, max };
}

/**
 * Минимально допустимый габарит по оси: масштабирование не должно делать ни
 * одну панель меньше MIN_PANEL_DIM по масштабируемому размеру. Толщина (16)
 * вдоль оси не масштабируется и ограничению не подлежит; панель, уже меньшая
 * минимума (легаси), не ужимается дальше (f ≥ 1 для неё).
 */
export function minAllowedTarget(panels: Record<string, Panel>, axis: WorldAxis): number {
  const dir = AXIS_VEC[axis];
  const b = aabbOf(panels);
  const extent = b.max[AXIS_IDX[axis]] - b.min[AXIS_IDX[axis]];
  if (extent < 1e-6) return 0;
  let minF = 0;
  for (const p of Object.values(panels)) {
    const a = axisAlong(panelAxes(p), dir);
    if (!a) continue; // вдоль оси толщина — не масштабируется
    const dim = a === 'len' ? p.actual.length : p.actual.width;
    // строжайшее ограничение: панель не должна стать меньше минимума;
    // уже меньшая минимума (легаси) не ужимается дальше (f ≥ 1)
    const f = dim >= MIN_PANEL_DIM ? MIN_PANEL_DIM / dim : 1;
    if (f > minF) minF = f;
  }
  return extent * minF;
}

export function aabbOverlap(
  a: { min: number[]; max: number[] },
  b: { min: number[]; max: number[] },
  tol = 2,
): boolean {
  for (let k = 0; k < 3; k++) {
    const sep = Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]);
    if (sep <= tol) return false;
  }
  return true;
}

export function resyncJoints(
  joints: Record<string, Joint>,
  panels: Record<string, Panel>,
  panelId: string,
): Record<string, Joint> | null {
  const p = panels[panelId];
  if (!p) return null;
  let changed = false;
  const out: Record<string, Joint> = {};
  for (const [id, j] of Object.entries(joints)) {
    if (j.hostEdgeKey.startsWith(`${panelId}:`)) {
      const np = jointWorldPosition(j, p);
      if (np.x !== j.position.x || np.y !== j.position.y || np.z !== j.position.z) {
        out[id] = { ...j, position: np };
        changed = true;
        continue;
      }
    }
    out[id] = j;
  }
  return changed ? out : null;
}

/** Какая ось панели (длина/ширина) лежит вдоль мирового направления dir. */
export function dimAlong(p: Panel, dir: V3): { axis: 'len' | 'wid'; value: number } {
  const ax = panelAxes(p);
  return isParallel(dir, ax.len)
    ? { axis: 'len', value: p.actual.length }
    : { axis: 'wid', value: p.actual.width };
}

/** Панель с новой длиной/шириной по указанной оси (позиция/поворот не меняются). */
export function withDim(p: Panel, axis: 'len' | 'wid', value: number): Panel {
  return axis === 'len'
    ? { ...p, actual: { ...p.actual, length: value } }
    : { ...p, actual: { ...p.actual, width: value } };
}

/**
 * Панель «щит» — стоит плашмя в вертикальной плоскости (задняя стенка/фасад):
 * ось толщины горизонтальна, а оси длины/ширины лежат в вертикальной
 * «фронтальной» плоскости (ни одна не направлена вглубь). Пример — сетка
 * задних панелей «Стеллаж_ЗХ3_Задняя стенка» (thk∥±Z, len/wid по X/Y в любом
 * сочетании, в т.ч. «повёрнутые» 400×400).
 */
export function isShield(ax: { len: V3; wid: V3; thk: V3 }): boolean {
  return (
    Math.abs(ax.thk.y) < 0.5 &&
    Math.abs(ax.len.z) < 0.5 &&
    Math.abs(ax.wid.z) < 0.5
  );
}

/** Мировая ось (X/Y/Z) — вектор единичного направления. */
export const AX_X = v3(1, 0, 0);
export const AX_Y = v3(0, 1, 0);
export const AX_Z = v3(0, 0, 1);

/** Какая ось панели (len/wid) лежит вдоль мирового направления dir (или null). */
export function axisAlong(ax: { len: V3; wid: V3; thk: V3 }, dir: V3): 'len' | 'wid' | null {
  return Math.abs(dot(ax.len, dir)) > 0.5 ? 'len' : Math.abs(dot(ax.wid, dir)) > 0.5 ? 'wid' : null;
}

/** Размер панели вдоль мирового направления dir (0, если ось не определена). */
export function dimWorld(p: Panel, dir: V3): number {
  const a = axisAlong(panelAxes(p), dir);
  return a === 'len' ? p.actual.length : a === 'wid' ? p.actual.width : 0;
}

export const SECTION_TOL = 4; // допуск совпадения центров: погрешности сборки моделей (напр. z=-3 в «Горке 4х4»)

/**
 * Членство панели в секциях ресайза — ОБЩЕЕ ПРАВИЛО РЕСАЙЗА (часть 1: секция
 * по МИРОВЫМ ОСЯМ). Секция определяется мировой осью изменяемого размера
 * ресайзуемой панели:
 * - X-секция (изменяется X-размер — длина щита/полки): панели с осью len/wid∥X
 *   в том же X-столбце (щиты + горизонтальные полки) — все получают новый X-размер;
 * - Y-секция (изменяется Y-размер — ширина щита/длина стенки): панели с осью
 *   len/wid∥Y в той же Y-строке (щиты + вертикальные стенки) — щиты меняют
 *   ширину, стенки — длину;
 * - Z-секция (изменяется глубина полок/стенок): не-щиты с той же ориентацией и
 *   совпадением (len, wid) — текущее правило колонны/яруса; щиты не трогаются.
 * Столбец/строка определяются ТОЛЬКО по соответствующей мировой координате
 * (глубина Z не проверяется — полка z=0 и щит z=215 в одном столбце).
 */
export function sectionMember(
  panels: Record<string, Panel>,
  from: Panel,
  x: Panel,
  changedX: boolean,
  changedY: boolean,
  changedZ: boolean,
): { x: boolean; y: boolean; z: boolean } {
  const axQ = panelAxes(x);
  const axP = panelAxes(from);
  const d = sub(x.position, from.position);
  return {
    x: changedX && axisAlong(axQ, AX_X) !== null && Math.abs(d.x) <= SECTION_TOL,
    y: changedY && axisAlong(axQ, AX_Y) !== null && Math.abs(d.y) <= SECTION_TOL,
    z:
      changedZ &&
      !isShield(axQ) &&
      sameOrientation(x, from) &&
      Math.abs(dot(d, axP.len)) <= SECTION_TOL &&
      Math.abs(dot(d, axP.wid)) <= SECTION_TOL,
  };
}

/**
 * Локальная «секция» панели — объединение секций, где панель участвует
 * (см. sectionMember). Фильтр размера («синхронизированы») применяет resizeGroup.
 */
export function alignedGroup(
  panels: Record<string, Panel>,
  joints: Record<string, Joint>,
  from: Panel,
  changedX: boolean,
  changedY: boolean,
  changedZ: boolean,
): Set<string> {
  const out = new Set<string>();
  for (const [id, x] of Object.entries(panels)) {
    if (!x) continue;
    const m = sectionMember(panels, from, x, changedX, changedY, changedZ);
    if (m.x || m.y || m.z) out.add(id);
  }
  return out;
}

/**
 * Группа ресайза: выровненная секция (см. alignedGroup), члены которой
 * «синхронизированы» с ресайзуемой панелью — их размер вдоль активной мировой
 * оси совпадает с её текущим ИЛИ с новым размером. Благодаря второму условию
 * откат (ресайз назад к исходному размеру) захватывает те же панели, что и
 * прямой ресайз, — операция идемпотентна: 500→400→500 возвращает секцию.
 * Рассинхронизированные панели (другой размер) не трогаются.
 */
export function resizeGroup(
  panels: Record<string, Panel>,
  joints: Record<string, Joint>,
  from: Panel,
  newLen: number,
  newWid: number,
  changedX: boolean,
  changedY: boolean,
  changedZ: boolean,
): string[] {
  const axP = panelAxes(from);
  const fromX = dimWorld(from, AX_X);
  const fromY = dimWorld(from, AX_Y);
  const newX = axisAlong(axP, AX_X) === 'len' ? newLen : newWid;
  const newY = axisAlong(axP, AX_Y) === 'len' ? newLen : newWid;

  const out: string[] = [];
  for (const xid of alignedGroup(panels, joints, from, changedX, changedY, changedZ)) {
    const x = panels[xid];
    if (!x) continue;
    const axQ = panelAxes(x);
    const m = sectionMember(panels, from, x, changedX, changedY, changedZ);
    let synced = true;
    if (m.x) {
      const a = axisAlong(axQ, AX_X);
      const val = a === 'len' ? x.actual.length : x.actual.width;
      if (Math.abs(val - fromX) > 1e-6 && Math.abs(val - newX) > 1e-6) synced = false;
    }
    if (m.y) {
      const a = axisAlong(axQ, AX_Y);
      const val = a === 'len' ? x.actual.length : x.actual.width;
      if (Math.abs(val - fromY) > 1e-6 && Math.abs(val - newY) > 1e-6) synced = false;
    }
    if (m.z) {
      const lenOk = Math.abs(x.actual.length - from.actual.length) < 1e-6 || Math.abs(x.actual.length - newLen) < 1e-6;
      const widOk = Math.abs(x.actual.width - from.actual.width) < 1e-6 || Math.abs(x.actual.width - newWid) < 1e-6;
      if (!lenOk || !widOk) synced = false;
    }
    if (synced) out.push(xid);
  }
  return out;
}

/** Все панели, связанные с seeds через крепежи (хост↔гость) — компонента связности. */
export function connectedPanels(panels: Record<string, Panel>, joints: Record<string, Joint>, seeds: string[]): string[] {
  const out = new Set<string>();
  const queue = [...seeds];
  while (queue.length) {
    const pid = queue.shift()!;
    if (out.has(pid)) continue;
    if (!panels[pid]) continue;
    out.add(pid);
    for (const j of Object.values(joints)) {
      const hostId = j.hostEdgeKey.split(':')[0];
      if (hostId === pid) {
        for (const slot of Object.values(j.slots)) {
          if (slot.occupiedBy && !out.has(slot.occupiedBy.panelId)) queue.push(slot.occupiedBy.panelId);
        }
      } else {
        for (const slot of Object.values(j.slots)) {
          if (slot.occupiedBy?.panelId === pid && !out.has(hostId)) queue.push(hostId);
        }
      }
    }
  }
  return [...out];
}

/**
 * Каскад положений после изменения размеров: для каждой «грязной» панели
 * 1) сама панель пересаживается в свои пазы (её размер изменился — торцы должны
 *    остаться в пазах крепежей, а не «просесть» в соседнюю панель);
 * 2) пересчитываются крепежи по edgeT (на торцах смещаются на Δ/2);
 * 3) гости этих крепежей пересаживаются в пазы (seatInSlot) и становятся
 *    «грязными» — worklist со сходимостью: панель, чья позиция изменилась после
 *    обработки (её пересадил хозяин), обрабатывается повторно, пока положения
 *    не стабилизируются (с ограничением итераций против циклов).
 *
 * wasSeated — снимок «гость сидел в пазу до ресайза» (ключ `${jointId}:${slotId}`).
 * Пересаживаются только те гости, кто сидел ДО операции: «замороженные» ручные
 * посадки легаси-моделей, не совпадающие с каноническим упором (позиционный
 * критерий §30), не дёргаются при чужих ресайзах.
 */
export function cascadePositions(
  panels: Record<string, Panel>,
  joints: Record<string, Joint>,
  seedIds: string[],
  wasSeated?: Set<string>,
): { panels: Record<string, Panel>; joints: Record<string, Joint> } {
  let outPanels = panels;
  let outJoints = joints;
  const queue = [...seedIds];
  const iterations = new Map<string, number>();
  const MAX_ITER = 60;
  const near = (a: V3, b: V3) =>
    Math.abs(a.x - b.x) < 1e-4 && Math.abs(a.y - b.y) < 1e-4 && Math.abs(a.z - b.z) < 1e-4;

  /** крепёж j — «обратный» для pid, если его хост сам сидит в крепеже pid (прямой цикл):
   *  тогда панель позиционируется опорными крепежами, а обратный просто следует за хозяином */
  const isReverse = (pid: string, j: Joint): boolean => {
    const hostId = j.hostEdgeKey.split(':')[0];
    for (const j2 of Object.values(outJoints)) {
      if (!j2.hostEdgeKey.startsWith(`${pid}:`)) continue;
      for (const slot of Object.values(j2.slots)) {
        if (slot.occupiedBy && slot.occupiedBy.panelId === hostId) return true;
      }
    }
    return false;
  };

  while (queue.length) {
    const pid = queue.shift()!;
    const it = (iterations.get(pid) ?? 0) + 1;
    if (it > MAX_ITER) continue;
    iterations.set(pid, it);
    const p = outPanels[pid];
    if (!p) continue;

    // 1) сама панель пересаживается в пазы, где она гость (кроме «обратных» — они
    //    следуют за своим хозяином через resyncJoints и не должны двигать панель)
    for (const j of Object.values(outJoints)) {
      const def = JOINT_DEFS[j.type];
      for (const [slotId, slot] of Object.entries(j.slots)) {
        if (slotId === def.hostSlotId) continue;
        if (!slot.occupiedBy || slot.occupiedBy.panelId !== pid) continue;
        if (isReverse(pid, j)) continue;
        // пересаживаем только тех гостей, кто сидел в пазу ДО ресайза
        if (wasSeated && !wasSeated.has(`${j.id}:${slotId}`)) continue;
        const cur = outPanels[pid];
        // экстент зависит от типа захвата: торцем — длина, продольной кромкой — ширина
        // alongRun — ТЕКУЩАЯ позиция (обновляется после каждого паза): иначе
        // «скользящие» пазы (run ∥ вертикаль, напр. задние стенки на рёбрах стенок)
        // возвращали панель к СТАРОЙ позиции начала итерации, перетирая упор полки
        // (задник «проваливался» под упор и верхняя полка не поднималась — §67)
        const seat = seatInSlot(j, slotId, slotGuestExtent(j, slotId, cur), cur.position);
        if (!seat) continue;
        // rotation панели НЕ переписывается: она устанавливается при вставке в паз
        // (addPanel/snapIntoSlot), а каскад только сдвигает позиции. Иначе seat
        // паза-конфликта (два крепежа на одном ребре, как j138/j69) разворачивает
        // панель на 180°, что ломает геометрию всех её рёбер.
        const np = { ...cur, position: seat.position };
        if (!near(np.position, cur.position)) queue.push(pid);
        outPanels[pid] = np;
      }
    }

    // 2) крепежи, хозяином которых является панель, следуют за её рёбрами
    const r = resyncJoints(outJoints, outPanels, pid);
    if (r) outJoints = r;

    // 3) гости крепежей панели пересаживаются и становятся «грязными»
    for (const [jid, j] of Object.entries(outJoints)) {
      if (!j.hostEdgeKey.startsWith(`${pid}:`)) continue;
      const def = JOINT_DEFS[j.type];
      for (const [slotId, slot] of Object.entries(j.slots)) {
        if (slotId === def.hostSlotId) continue;
        if (!slot.occupiedBy) continue;
        const gid = slot.occupiedBy.panelId;
        const gp = outPanels[gid];
        if (!gp) continue;
        // только сидевших до ресайза гостей — см. комментарий в шаге 1
        if (wasSeated && !wasSeated.has(`${j.id}:${slotId}`)) continue;
        // экстент зависит от типа захвата — см. комментарий в шаге 1
        const seat = seatInSlot(j, slotId, slotGuestExtent(j, slotId, gp), gp.position);
        if (!seat) continue;
        // rotation сохраняется — см. комментарий в шаге 1
        const np = { ...gp, position: seat.position };
        if (!near(np.position, gp.position)) queue.push(gid);
        outPanels[gid] = np;
      }
    }
  }

  // финальная синхронизация: все крепежи должны сидеть на рёбрах своих хозяев
  for (const pid of Object.keys(outPanels)) {
    const r = resyncJoints(outJoints, outPanels, pid);
    if (r) outJoints = r;
  }
  return { panels: outPanels, joints: outJoints };
}

export function computeEdgeT(
  nj: { type: 'L' | 'T' | 'X'; position: V3; rotation: { x: number; y: number; z: number; w: number } },
  hostPanel: Panel,
  hostEdge: number,
): number {
  const qg = panelEdges(hostPanel)[hostEdge];
  if (!qg) return 0;
  const def = JOINT_DEFS[nj.type];
  const hostSlot = def.slots.find((s) => s.id === def.hostSlotId)!;
  const grip = add(nj.position, rotateV(nj.rotation, hostSlot.snapPoint));
  return clamp(dist(grip, qg.start), 0, qg.length);
}

/** центр габаритной рамки всех панелей (центр вращения изделия) */
export function productCenter(panels: Record<string, Panel>): V3 {
  const b = aabbOf(panels);
  return v3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
}

/** округление до 0.001 мм: гасит шум плавающей точки масштабирования
 *  (300×f может дать 399.99999999999983 — инспектор показывал бы «мусор») */
const r3 = (x: number) => Math.round(x * 1000) / 1000;

/**
 * Один проход масштабирования изделия по мировой оси (общее правило §73):
 * - каждая панель: размер вдоль оси (len/wid; ТОЛЩИНА 16 вдоль оси не меняется)
 *   × f, позиция вдоль оси — от центра рамки × f (симметрично, центр неподвижен);
 * - resyncJoints по всем панелям (крепежи за новыми рёбрами);
 * - каскад пересадки (cascadePositions): перпендикулярные посадки уже
 *   согласованы с масштабом, коллинеарные пары T/X возвращаются к жёстким
 *   зазорам (30/96 мм — тело крепежа не растягивается).
 */
function scaleOnce(
  panels: Record<string, Panel>,
  joints: Record<string, Joint>,
  axis: WorldAxis,
  f: number,
  center: number,
): { panels: Record<string, Panel>; joints: Record<string, Joint> } {
  // снимок «сидели ДО масштаба» — берётся из входного (канонического) состояния:
  // после масштаба коллинеарные гости временно уходят с упора (зазор жёсткий,
  // 30(f−1) мм), и каскад должен ВЕРНУТЬ их на упор, а не пропустить как «не сидящих»
  const wasSeated = new Set<string>();
  for (const j of Object.values(joints)) {
    const def = JOINT_DEFS[j.type];
    for (const [slotId, slot] of Object.entries(j.slots)) {
      if (slotId === def.hostSlotId || !slot.occupiedBy) continue;
      const g = panels[slot.occupiedBy.panelId];
      if (g && isSeatedIn(j, slotId, g)) wasSeated.add(`${j.id}:${slotId}`);
    }
  }

  const idx = AXIS_IDX[axis];
  const dir = AXIS_VEC[axis];
  const key = axis.toLowerCase() as 'x' | 'y' | 'z';
  const coord = (v: V3) => (idx === 0 ? v.x : idx === 1 ? v.y : v.z);
  const scaled: Record<string, Panel> = {};
  for (const [id, p] of Object.entries(panels)) {
    const a = axisAlong(panelAxes(p), dir);
    let { length, width } = p.actual;
    if (a === 'len') length = r3(length * f);
    else if (a === 'wid') width = r3(width * f);
    scaled[id] = {
      ...p,
      actual: { length, width },
      position: { ...p.position, [key]: r3(center + (coord(p.position) - center) * f) },
    };
  }

  let outJoints = joints;
  let outPanels = scaled;
  for (const pid of Object.keys(outPanels)) {
    const r = resyncJoints(outJoints, outPanels, pid);
    if (r) outJoints = r;
  }

  return cascadePositions(outPanels, outJoints, Object.keys(outPanels), wasSeated);
}

/**
 * Редактирование габаритного размера изделия (ЕСКД): панели симметрично
 * масштабируются вдоль мировой оси до целевого габарита (толщина 16 не
 * трогается), привязка к крепежам сохраняется каскадом пересадки.
 *
 * Итог приводится к целевому значению (±0.5 мм) поправкой фактора: габарит
 * после масштаба и каскада линейно зависит от f (жёсткие части — зазоры T/X
 * и граничные толщины — инвариантны), поэтому одно измерение даёт их сумму,
 * вторая итерация попадает в цель. Возвращает null, если целевой габарит
 * меньше minAllowedTarget (ни одна панель не должна стать меньше 80 мм).
 */
export function scaleProductAxis(
  panels: Record<string, Panel>,
  joints: Record<string, Joint>,
  axis: WorldAxis,
  target: number,
): { panels: Record<string, Panel>; joints: Record<string, Joint> } | null {
  if (!Number.isFinite(target) || target <= 0) return null;
  if (target < minAllowedTarget(panels, axis) - 0.5) return null;
  const b = aabbOf(panels);
  const idx = AXIS_IDX[axis];
  const key = axis.toLowerCase() as 'x' | 'y' | 'z';
  const extent0 = b.max[idx] - b.min[idx];
  if (extent0 < 1e-6) return null;
  const center = (b.min[idx] + b.max[idx]) / 2;
  const f0 = target / extent0;
  if (Math.abs(f0 - 1) < 1e-9) return { panels, joints };

  let curIn = extent0; // экстент ВХОДА текущего прохода (после каскада он ≠ extent0)
  let f = f0;
  let result = scaleOnce(panels, joints, axis, f, center);
  for (let i = 0; i < 3; i++) {
    const b1 = aabbOf(result.panels);
    const t1 = b1.max[idx] - b1.min[idx];
    if (Math.abs(t1 - target) < 0.5) break;
    // t1 = F + f·(curIn − F): жёсткая часть F (зазоры T/X, граничные толщины)
    // абсолютна и инвариантна; следующий проход масштабирует ВХОД = t1,
    // поэтому f бьётся по (t1 − F), а не по (extent0 − F)
    const F = (t1 - f * curIn) / (1 - f);
    curIn = t1;
    f = (target - F) / (curIn - F);
    result = scaleOnce(result.panels, result.joints, axis, f, center);
  }

  // финальная центровка: каскад возвращает зазоры, но асимметрично по сторонам
  // (работlist-порядок, посадки с разными упорами) — сдвигаем изделие целиком,
  // чтобы центр оси вернулся на место (чистый перенос, посадки не трогает)
  const bf = aabbOf(result.panels);
  const curCenter = (bf.min[idx] + bf.max[idx]) / 2;
  const delta = center - curCenter;
  if (Math.abs(delta) > 1e-6) {
    const sh: V3 = { x: 0, y: 0, z: 0 };
    sh[key] = delta;
    const shiftedPanels: Record<string, Panel> = {};
    for (const [id, p] of Object.entries(result.panels)) {
      shiftedPanels[id] = { ...p, position: { ...p.position, [key]: r3(p.position[key] + sh[key]) } };
    }
    const shiftedJoints: Record<string, Joint> = {};
    for (const [id, j] of Object.entries(result.joints)) {
      shiftedJoints[id] = { ...j, position: { ...j.position, [key]: r3(j.position[key] + sh[key]) } };
    }
    result = { panels: shiftedPanels, joints: shiftedJoints };
  }
  return result;
}
