import type { Joint, Panel } from './types';
import { JOINT_DEFS } from './constants';
import { add, cross, dot, sub } from './math';
import { rotateLocal, slotGuestExtent } from './snapping';
import type { I18nKey } from '../i18n';

/**
 * Валидация сцены — чистые проверки поверх данных (без Three.js).
 * Предупреждает о «висящих» панелях, конфликтных посадках (панель физически
 * не может сидеть на упоре заявленного паза), стыках на одном крепеже и битых
 * ссылках после загрузки файла. Намеренно НЕ проверяет «крепёж без гостей»:
 * сразу после установки крепежа свободные пазы — нормальный рабочий процесс.
 */

export type IssueLevel = 'error' | 'warn';

export interface SceneIssue {
  level: IssueLevel;
  kind: 'floating-panel' | 'seat-conflict' | 'dangling-ref' | 'single-joint-junction';
  target: { type: 'panel' | 'joint'; id: string };
  message: string;
  /** ключ перевода (en) — для WarningsPanel; message остаётся русским для тестов */
  messageKey: I18nKey | null;
  params?: Record<string, string | number>;
}

/** допуск посадки в паз, мм: вдоль входа панель обязана стоять на упоре,
 * боковое смещение из плоскости паза допускается в пределах накопленного
 * дрейфа сохранённых моделей (тот же порядок, что PROBE_TOL в chooseFlip) */
const SEAT_TOL = 6;

export function validateScene(panels: Record<string, Panel>, joints: Record<string, Joint>): SceneIssue[] {
  const issues: SceneIssue[] = [];
  const hasJoints = Object.keys(joints).length > 0;

  // участие панели в соединениях: хост (слот занят её id или ребро-хозяин) либо гость
  const connected = new Set<string>();
  for (const j of Object.values(joints)) {
    const hostId = j.hostEdgeKey.split(':')[0];
    if (!panels[hostId]) {
      issues.push({
        level: 'error',
        kind: 'dangling-ref',
        target: { type: 'joint', id: j.id },
        message: `Крепеж ${j.id} висит на несуществующей панели ${hostId}`,
        messageKey: 'val.danglingJoint',
        params: { id: j.id, host: hostId },
      });
    }
    for (const s of Object.values(j.slots)) {
      if (!s.occupiedBy) continue;
      connected.add(s.occupiedBy.panelId);
      if (!panels[s.occupiedBy.panelId]) {
        issues.push({
          level: 'error',
          kind: 'dangling-ref',
          target: { type: 'joint', id: j.id },
          message: `Паз ${s.id} крепежа ${j.id} держит несуществующую панель ${s.occupiedBy.panelId}`,
          messageKey: 'val.danglingSlot',
          params: { slot: s.id, id: j.id, panel: s.occupiedBy.panelId },
        });
      }
    }
    connected.add(hostId);
  }

  // «висящая» панель — только когда в сцене уже есть соединённые объекты
  // (одиночная панель на полу — нормальный старт)
  if (hasJoints) {
    for (const p of Object.values(panels)) {
      if (connected.has(p.id)) continue;
      issues.push({
        level: 'warn',
        kind: 'floating-panel',
        target: { type: 'panel', id: p.id },
        message: `Панель ${p.id} не соединена крепежами ни с одной панелью`,
        messageKey: 'val.floating',
        params: { id: p.id },
      });
    }
  }

  // Конфликтные посадки: панель заявлена гостем паза, но физически не может
  // сесть на его упор. Поворот панели НЕ проверяется: при снаппинге он
  // сохраняется за панелью, и законные посадки отличаются от канонического
  // базиса паза на 180° (стенка верхним торцом в подвесном крепеже под полкой).
  // Проверяем позицию относительно упора паза: вдоль входа — +длина/2 (тело
  // панели идёт от упора к выходу паза), вдоль нормали — 0; вдоль паза панель
  // свободна.
  const seatConflicts = new Map<string, Set<string>>(); // panelId -> крепежи с несовместимым упором
  for (const j of Object.values(joints)) {
    const def = JOINT_DEFS[j.type];
    for (const sd of def.slots) {
      if (sd.id === def.hostSlotId) continue;
      const occ = j.slots[sd.id]?.occupiedBy;
      if (!occ) continue;
      const p = panels[occ.panelId];
      if (!p) continue; // битые ссылки обработаны выше
      const runW = rotateLocal(j.rotation, sd.run);
      const entryW = rotateLocal(j.rotation, sd.entry);
      const normW = cross(entryW, runW);
      const stop = add(j.position, rotateLocal(j.rotation, sd.snapPoint));
      const rel = sub(p.position, stop);
      // экстент зависит от типа захвата (§32): торцем — длина, продольной
      // кромкой — ШИРИНА. Иначе боковой захват даёт ложный конфликт
      // (маскировалось только квадратными панелями, как p55 в «Тумбе 2х1»)
      const half = slotGuestExtent(j, sd.id, p) / 2;
      const offEntry = Math.abs(dot(rel, entryW) - half);
      const offNormal = Math.abs(dot(rel, normW));
      if (offEntry > SEAT_TOL || offNormal > SEAT_TOL) {
        if (!seatConflicts.has(occ.panelId)) seatConflicts.set(occ.panelId, new Set());
        seatConflicts.get(occ.panelId)!.add(j.id);
      }
    }
  }

  // Стык на одном крепеже (HISTORY §48–49): неупорядоченная пара хост↔гость
  // должна держаться минимум двумя крепежами, разнесёнными по поверхности
  // контакта — иначе борт держится на одном уголке и вращается вокруг него.
  // Это не «крепёж без гостей» (см. шапку): там свободный паз — незаконченный
  // шаг сборки, здесь стык уже собран, но слабый.
  const junctions = new Map<string, string[]>();
  for (const j of Object.values(joints)) {
    const hostId = j.hostEdgeKey.split(':')[0];
    if (!panels[hostId]) continue;
    for (const [sid, sl] of Object.entries(j.slots)) {
      if (sid === JOINT_DEFS[j.type].hostSlotId || !sl.occupiedBy) continue;
      const guestId = sl.occupiedBy.panelId;
      if (guestId === hostId || !panels[guestId]) continue;
      const key = [hostId, guestId].sort().join('↔');
      const held = junctions.get(key) ?? [];
      if (!held.includes(j.id)) held.push(j.id);
      junctions.set(key, held);
    }
  }
  for (const [key, held] of junctions) {
    if (held.length !== 1) continue;
    issues.push({
      level: 'warn',
      kind: 'single-joint-junction',
      target: { type: 'joint', id: held[0] },
      message: `Стык ${key} держится на одном крепеже — добавьте второй`,
      messageKey: 'val.singleJunction',
      params: { junction: key },
    });
  }

  // один пункт на панель: клик выбирает первый конфликтный крепеж (развернуть/удалить)
  for (const [pid, jids] of seatConflicts) {
    issues.push({
      level: 'warn',
      kind: 'seat-conflict',
      target: { type: 'joint', id: [...jids][0] },
      message: `Конфликтная посадка панели ${pid}: она не может сидеть на упорах крепежей ${[...jids].join(', ')}`,
      messageKey: 'val.seatConflict',
      params: { panel: pid, joints: [...jids].join(', ') },
    });
  }

  return issues;
}
