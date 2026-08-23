import type { Joint, Panel } from './types';
import { JOINT_DEFS } from './constants';
import { quatDot } from './math';
import { seatInSlot } from './snapping';

/**
 * Валидация сцены — чистые проверки поверх данных (без Three.js).
 * Предупреждает о «висящих» панелях, конфликтных посадках (панель зажата
 * крепежами с разных сторон торца — §26) и битых ссылках после загрузки файла.
 * Намеренно НЕ проверяет «крепёж без гостей»: сразу после установки крепежа
 * свободные пазы — нормальный рабочий процесс.
 */

export type IssueLevel = 'error' | 'warn';

export interface SceneIssue {
  level: IssueLevel;
  kind: 'floating-panel' | 'seat-conflict' | 'dangling-ref';
  target: { type: 'panel' | 'joint'; id: string };
  message: string;
}

/** порог совпадения поворотов: |quatDot| = cos(θ/2); 0.999 ≈ расхождение > 5° */
const SEAT_ROTATION_TOL = 0.999;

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
      });
    }
  }

  // конфликтные посадки
  const seatConflicts = new Map<string, Set<string>>(); // panelId -> крепежи с чужим базисом
  for (const j of Object.values(joints)) {
    const def = JOINT_DEFS[j.type];
    for (const sd of def.slots) {
      if (sd.id === def.hostSlotId) continue;
      const occ = j.slots[sd.id]?.occupiedBy;
      if (!occ) continue;
      const p = panels[occ.panelId];
      if (!p) continue;
      const seat = seatInSlot(j, sd.id, p.actual.length, null);
      if (!seat) continue;
      if (Math.abs(quatDot(seat.rotation, p.rotation)) < SEAT_ROTATION_TOL) {
        if (!seatConflicts.has(occ.panelId)) seatConflicts.set(occ.panelId, new Set());
        seatConflicts.get(occ.panelId)!.add(j.id);
      }
    }
  }

  // один пункт на панель: клик выбирает первый конфликтный крепеж (развернуть/удалить)
  for (const [pid, jids] of seatConflicts) {
    issues.push({
      level: 'warn',
      kind: 'seat-conflict',
      target: { type: 'joint', id: [...jids][0] },
      message: `Конфликтная посадка панели ${pid}: крепежи ${[...jids].join(', ')} держат её с разных сторон торца`,
    });
  }

  return issues;
}
