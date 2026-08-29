/**
 * Генератор 5 пресетов мебели. Правила сняты с ручных эталонов пользователя
 * («Куб 346х346», «Стол письменный 2», «Журнальный столик 2»):
 * 1. Каждый стык хост↔гость держит ПАРА крепежей на одном ребре хоста
 *    (разнесённых по ребру) — одиночный крепёж стык не держит;
 * 2. Гость садится в паз первого крепежа пары, второй заявляет его сам
 *    (claimSlots по геометрии) — как при ручной сборке;
 * 3. Свободных пазов не остаётся: стенки шкафа режутся на сегменты, T-крепёж
 *    держит нижний сегмент (паз L), верхний (R) и полку (S).
 */
import { useScene, setSuppressAutoInsert } from '../src/store/sceneStore';
import { validateScene } from '../src/engine/validation';
import { panelAxes, panelEdges } from '../src/engine/panelGeometry';
import { add, dot, lerp, mulS, sub, v3, type V3 } from '../src/engine/math';
import { seatInSlot, rotateLocal } from '../src/engine/snapping';
import { JOINT_DEFS } from '../src/engine/constants';
import * as fs from 'node:fs';
import * as path from 'node:path';

const s = () => useScene.getState();
const UP = v3(0, 1, 0);
const DOWN = v3(0, -1, 0);
const BACK = v3(0, 0, 1);
const FRONT = v3(0, 0, -1);

/** горизонтальная панель: верхняя пласть на topY */
function addH(len: number, wid: number, cx: number, topY: number, cz: number): string {
  return s().addPanel(len, wid, { x: cx, y: topY - 8, z: cz });
}

/** мировая точка упора паза */
function stopOf(jid: string, slotId: string): V3 {
  const j = s().joints[jid];
  const sd = JOINT_DEFS[j.type].slots.find((x) => x.id === slotId)!;
  return add(j.position, rotateLocal(j.rotation, sd.snapPoint));
}

/** мировое направление входа паза */
function entryOf(jid: string, slotId: string): V3 {
  const j = s().joints[jid];
  const sd = JOINT_DEFS[j.type].slots.find((x) => x.id === slotId)!;
  return rotateLocal(j.rotation, sd.entry);
}

function mountAt(type: 'L' | 'T', pid: string, edge: 0 | 1 | 2 | 3, pt: V3): string {
  const jid = s().mountJoint(type, pid, edge, pt);
  if (!jid) throw new Error(`mountJoint ${type} на ${pid}:e${edge} не удался`);
  return jid;
}

/** ребро панели, чья середина дальше всего в направлении dir */
function edgeToward(pid: string, dir: V3): 0 | 1 | 2 | 3 {
  const p = s().panels[pid];
  const eg = panelEdges(p);
  let best: 0 | 1 | 2 | 3 = 0;
  let bestD = -Infinity;
  for (let e = 0 as 0 | 1 | 2 | 3; e < 4; e = (e + 1) as 0 | 1 | 2 | 3) {
    const d = dot({ x: eg[e].mid.x - p.position.x, y: eg[e].mid.y - p.position.y, z: eg[e].mid.z - p.position.z }, dir);
    if (d > bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

/**
 * Пара крепежей на одном ребре хоста в точках p1/p2, свободным пазом slotId
 * в сторону dir (единственная степень свободы крепежа — разворот на 180°).
 */
function pair(
  type: 'L' | 'T',
  hostId: string,
  edge: 0 | 1 | 2 | 3,
  p1: V3,
  p2: V3,
  slotId: string,
  dir: V3,
): [string, string] {
  const ab: [string, string] = [mountAt(type, hostId, edge, p1), mountAt(type, hostId, edge, p2)];
  for (const jid of ab) {
    if (dot(entryOf(jid, slotId), dir) < 0.9) s().flipJoint(jid);
    if (dot(entryOf(jid, slotId), dir) < 0.9) throw new Error(`${jid}:${slotId} не разворачивается в нужную сторону`);
  }
  return ab;
}

/** пара на ребре по параметру t (0..1) вдоль ребра */
function pairT(
  type: 'L' | 'T',
  hostId: string,
  edge: 0 | 1 | 2 | 3,
  slotId: string,
  dir: V3,
  t = 0.15,
): [string, string] {
  const eg = panelEdges(s().panels[hostId])[edge];
  return pair(type, hostId, edge, lerp(eg.start, eg.end, t), lerp(eg.start, eg.end, 1 - t), slotId, dir);
}

/**
 * Длина панели «в распор» между упорами двух пазов — проекция на вход паза:
 * вдоль паза упоры встречных крепежей разнесены (пары зеркальны), и прямое
 * расстояние дало бы диагональ.
 */
const span = (a: string, sa: string, b: string, sb: string): number =>
  Math.abs(dot(sub(stopOf(b, sb), stopOf(a, sa)), entryOf(a, sa)));

/**
 * Гость в пазах пары: сажаем в первый крепёж, посередине между упорами пары
 * вдоль паза — второй заявит панель сам (claimSlots), как при ручной сборке.
 */
function placeInPair(pr: [string, string], slotId: string, len: number, wid: number): string {
  const along = mulS(add(stopOf(pr[0], slotId), stopOf(pr[1], slotId)), 0.5);
  const pose = seatInSlot(s().joints[pr[0]], slotId, len, along);
  if (!pose) throw new Error(`seatInSlot ${pr[0]}:${slotId} не удался`);
  const pid = s().addPanel(len, wid, pose.position, pose.rotation);
  s().snapIntoSlot(pid, pr[0], slotId);
  return pid;
}

function finish(name: string) {
  const st = s();
  const issues = validateScene(st.panels, st.joints);
  if (issues.length) {
    throw new Error(`${name}: валидация не чиста\n  ${issues.map((x) => x.message).join('\n  ')}`);
  }
  const mn = [Infinity, Infinity, Infinity];
  const mx = [-Infinity, -Infinity, -Infinity];
  for (const p of Object.values(st.panels)) {
    const ax = panelAxes(p);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const c = [
        p.position.x + ax.len.x * sx * (p.actual.length / 2) + ax.wid.x * sy * (p.actual.width / 2) + ax.thk.x * sz * (p.thickness / 2),
        p.position.y + ax.len.y * sx * (p.actual.length / 2) + ax.wid.y * sy * (p.actual.width / 2) + ax.thk.y * sz * (p.thickness / 2),
        p.position.z + ax.len.z * sx * (p.actual.length / 2) + ax.wid.z * sy * (p.actual.width / 2) + ax.thk.z * sz * (p.thickness / 2),
      ];
      for (let k = 0; k < 3; k++) {
        mn[k] = Math.min(mn[k], c[k]);
        mx[k] = Math.max(mx[k], c[k]);
      }
    }
  }
  const size = mx.map((m, k) => Math.round(m - mn[k]));
  console.log(
    `  ${name}: панелей ${Object.keys(st.panels).length}, крепежей ${Object.keys(st.joints).length}, ` +
      `габарит ${size[0]}×${size[2]}×${size[1]}`,
  );
  return {
    name,
    description: `Пресет ${size[0]}×${size[2]}×${size[1]} мм`,
    panels: Object.values(st.panels),
    joints: Object.values(st.joints),
  };
}

/**
 * Стол/столик: столешница сверху, два опорных щита на парах L (пазом вниз,
 * щит до пола), между щитами — царги на парах L на задних (и передних) рёбрах.
 */
function buildTable(name: string, L: number, W: number, H: number, ribs: { dir: V3; h1: number; h2: number; wid: number }[]) {
  s().clearAll();
  const top = addH(L, W, 0, H, 0);
  const shields = [1, 3].map((edge) => {
    const pr = pairT('L', top, edge as 1 | 3, 'B', DOWN);
    return placeInPair(pr, 'B', stopOf(pr[0], 'B').y, W - 6); // длина щита — ровно до пола
  });
  for (const rib of ribs) {
    const prs = shields.map((sh) => {
      const x = s().panels[sh].position.x;
      const e = edgeToward(sh, rib.dir);
      const toCenter = v3(x > 0 ? -1 : 1, 0, 0);
      return pair('L', sh, e, { x, y: rib.h1, z: 0 }, { x, y: rib.h2, z: 0 }, 'B', toCenter);
    });
    placeInPair(prs[0], 'B', span(prs[0][0], 'B', prs[1][0], 'B'), rib.wid);
  }
  return finish(name);
}

/** Кровать: дно-настил на полу, по периметру четыре борта на парах L */
function buildBed() {
  s().clearAll();
  const deck = addH(2000, 1400, 0, 16, 0);
  // изголовье выше остальных бортов; борта на всю длину своего ребра
  const borts: [0 | 1 | 2 | 3, number, number][] = [[1, 800, 1400], [3, 350, 1400], [0, 350, 2000], [2, 350, 2000]];
  for (const [edge, topY, wid] of borts) {
    const pr = pairT('L', deck, edge, 'B', UP);
    placeInPair(pr, 'B', topY - stopOf(pr[0], 'B').y, wid);
  }
  return finish('Кровать 1400×2000');
}

/** Тумба/шкаф: дно, боковины на парах L, сверху крыша на парах L боковин */
function buildCase(name: string, L: number, D: number, segLen: number, shelves: number) {
  s().clearAll();
  const bottom = addH(L, D, 0, 16, 0);
  let sides = [1, 3].map((edge) => {
    const pr = pairT('L', bottom, edge as 1 | 3, 'B', UP);
    return placeInPair(pr, 'B', segLen, D);
  });
  // каждая полка режет боковины на сегменты: T держит нижний (L), верхний (R) и полку (S)
  for (let i = 0; i < shelves; i++) {
    const prs = sides.map((sd) => {
      const x = s().panels[sd].position.x;
      return pairT('T', sd, edgeToward(sd, UP), 'S', v3(x > 0 ? -1 : 1, 0, 0));
    });
    placeInPair(prs[0], 'S', span(prs[0][0], 'S', prs[1][0], 'S'), D);
    sides = prs.map((pr) => placeInPair(pr, 'R', segLen, D));
  }
  const crown = sides.map((sd) => {
    const x = s().panels[sd].position.x;
    return pairT('L', sd, edgeToward(sd, UP), 'B', v3(x > 0 ? -1 : 1, 0, 0));
  });
  placeInPair(crown[0], 'B', span(crown[0][0], 'B', crown[1][0], 'B'), D);
  return finish(name);
}

// ------------------------------------------------------- библиотека -----
const PRESETS: (() => ReturnType<typeof finish>)[] = [
  () => buildTable('Стол письменный', 1200, 600, 750, [{ dir: BACK, h1: 360, h2: 680, wid: 400 }]),
  () => buildTable('Журнальный столик', 1000, 600, 450, [
    { dir: BACK, h1: 280, h2: 380, wid: 200 },
    { dir: FRONT, h1: 280, h2: 380, wid: 200 },
  ]),
  buildBed,
  () => buildCase('ТВ-тумба', 1600, 400, 448, 0),
  () => buildCase('Шкаф', 800, 550, 470, 3),
  () => buildCase('Комод', 900, 450, 340, 2),
  () => buildCase('Прикроватная тумба', 450, 400, 300, 1),
];

console.log('Генерация пресетов:');
setSuppressAutoInsert(true);
const built = PRESETS.map((fn) => {
  const item = fn();
  s().loadFromFile({ panels: item.panels, joints: item.joints } as never);
  const st = s();
  const issues = validateScene(st.panels, st.joints);
  if (issues.length) {
    throw new Error(`${item.name}: валидация не чиста\n  ${issues.map((x) => x.message).join('\n  ')}`);
  }
  console.log(`  ✓ ${item.name}: валидация чиста`);
  return { ...item, panels: Object.values(st.panels), joints: Object.values(st.joints) };
});
setSuppressAutoInsert(false);

const NAMES = built.map((b) => b.name);
const libPath = path.resolve(import.meta.dirname, '../../backend/data/library.json');
const lib = JSON.parse(fs.readFileSync(libPath, 'utf-8')) as {
  id: string; name: string; description: string; panels: unknown[]; joints: unknown[]; createdAt: string;
}[];
const presetNames = new Set(NAMES);
const others = lib.filter((it) => !presetNames.has(it.name));
for (const b of built) {
  others.push({
    id: Math.random().toString(16).slice(2, 10),
    name: b.name,
    description: b.description,
    panels: b.panels,
    joints: b.joints,
    createdAt: new Date().toISOString().slice(0, 19),
  });
}
const tmpPath = libPath + '.tmp';
fs.writeFileSync(tmpPath, JSON.stringify(others, null, 2));
if (fs.existsSync(libPath)) {
  try {
    fs.copyFileSync(libPath, libPath + '.bak');
  } catch (e) {
    // ошибка бэкапа не валит сохранение
  }
}
fs.renameSync(tmpPath, libPath);
console.log(`\nБиблиотека обновлена: ${others.length} изделий`);
