import type { Joint, JointType, Panel } from './types';
import { JOINT_DEFS } from './constants';
import { panelAxes } from './panelGeometry';
import { dot } from './math';
import type { I18nKey } from '../i18n';

/**
 * Пошаговая сборка «как у мебельщика»: слои горизонтальных полок снизу вверх,
 * внутри слоя полки слева направо (в экранных осях камеры сайта), затем группа
 * вертикальных панелей, стоящих на этом слое. Шаг = одна панель.
 *
 * Оформление шага полки: панель + ВСЕ крепежи, непосредственно связанные с ней
 * на этом шаге (свои хост-крепежи + крепежи посадки), оранжевым. Группа
 * вертикалей одним шагом + зелёные маркеры свободных пазов, куда встают стенки.
 */

export type AssemblyStepKind = 'panel' | 'group';

export interface GreenSlot {
  jointId: string;
  slotId: string;
}

export interface AssemblyStep {
  step: number;
  kind: AssemblyStepKind;
  text: string;
  /** ключ перевода (en); text остаётся русским для тестов и PDF-фолбэка */
  textKey: I18nKey | null;
  params?: Record<string, string | number>;
  newPanels: string[];
  /** крепежи, подсвечиваемые оранжевым на этом шаге */
  newJoints: string[];
  /** свободные пазы целевых крепежей — зелёные маркеры «сюда встаёт панель» */
  greenSlots: GreenSlot[];
}

export interface AssemblyData {
  steps: AssemblyStep[];
}

const LEVEL_TOL = 30;

/** экранная ось X камеры сайта: сортировка «слева направо», как видит пользователь */
const SCREEN_RIGHT = { x: -Math.SQRT1_2, y: 0, z: -Math.SQRT1_2 };

function isHorizontal(p: Panel): boolean {
  return Math.abs(panelAxes(p).thk.y) > 0.9;
}

/** вертикальный габарит панели в мировых координатах, мм */
function verticalExtent(p: Panel): number {
  const ax = panelAxes(p);
  return (
    Math.abs(ax.len.y) * p.actual.length +
    Math.abs(ax.wid.y) * p.actual.width +
    Math.abs(ax.thk.y) * p.thickness
  );
}

function screenX(p: Panel): number {
  return dot(p.position, SCREEN_RIGHT as never);
}

function hostSlotOf(type: JointType): string {
  return JOINT_DEFS[type].hostSlotId;
}

export function buildAssembly(
  panels: Record<string, Panel>,
  joints: Record<string, Joint>,
): AssemblyData {
  const all = Object.values(panels);

  const guestJointsOf = (pid: string): { joint: Joint; slotId: string }[] => {
    const out: { joint: Joint; slotId: string }[] = [];
    for (const j of Object.values(joints)) {
      const host = hostSlotOf(j.type);
      for (const [sid, slot] of Object.entries(j.slots)) {
        if (sid !== host && slot.occupiedBy?.panelId === pid) out.push({ joint: j, slotId: sid });
      }
    }
    return out;
  };
  // хост-крепежи панели, имеющие хотя бы одного гостя; пустышки (без гостей)
  // сборочной роли не играют и нигде не показываются
  const hostJointsOf = (pid: string): Joint[] =>
    Object.values(joints).filter((j) => {
      if (!j.hostEdgeKey.startsWith(`${pid}:`)) return false;
      const host = hostSlotOf(j.type);
      return Object.entries(j.slots).some(([sid, s]) => sid !== host && s.occupiedBy);
    });

  // --- ярусы горизонтальных панелей ---
  const horiz = all.filter(isHorizontal).sort((a, b) => a.position.y - b.position.y);
  const levels: Panel[][] = [];
  for (const p of horiz) {
    const last = levels[levels.length - 1];
    if (last && p.position.y - (last[0]?.position.y ?? p.position.y) <= LEVEL_TOL) last.push(p);
    else levels.push([p]);
  }
  for (const lv of levels) lv.sort((a, b) => screenX(a) - screenX(b));

  // --- вертикали: привязка к ярусу, на котором они стоят ---
  const walls = all.filter((p) => !isHorizontal(p));
  const wallsByLevel: Panel[][] = levels.map(() => []);
  for (const w of walls) {
    const bottom = w.position.y - verticalExtent(w) / 2;
    let best = -1;
    let bestTop = -Infinity;
    levels.forEach((lv, i) => {
      const top = lv[0].position.y + 8; // полтолщины полки
      if (top <= bottom + LEVEL_TOL && top > bestTop) {
        bestTop = top;
        best = i;
      }
    });
    if (best >= 0) wallsByLevel[best].push(w);
  }
  for (const g of wallsByLevel) g.sort((a, b) => screenX(a) - screenX(b));

  // --- генерация шагов ---
  const steps: Omit<AssemblyStep, 'step'>[] = [];
  const sizeOf = (p: Panel) => `${p.actual.length}×${p.actual.width}`;

  for (let L = 0; L < levels.length; L++) {
    // полки яруса: панель + связанные крепежи оранжевым (свои непустые +
    // посадочные на ВЕРТИКАЛЬНЫХ панелях; T-соседство в линии не показываем)
    for (const s of levels[L]) {
      const involved = new Set<string>();
      for (const j of hostJointsOf(s.id)) involved.add(j.id);
      for (const { joint } of guestJointsOf(s.id)) {
        const hp = panels[joint.hostEdgeKey.split(':')[0]];
        if (!hp || !isHorizontal(hp)) involved.add(joint.id);
      }

      const newJoints = [...involved];

      let text = `Установите панель ${s.id} (${sizeOf(s)}).`;
      let textKey: I18nKey = 'asmStep.install';
      const params: Record<string, string> = { id: s.id, size: sizeOf(s) };
      if (newJoints.length) {
        text += ` Крепежи шага: ${newJoints.join(', ')} (оранжевые).`;
        textKey = 'asmStep.installJoints';
        params.joints = newJoints.join(', ');
      }
      steps.push({ kind: 'panel', text, textKey, params, newPanels: [s.id], newJoints, greenSlots: [] });
    }

    // группа вертикалей, стоящих на этом ярусе
    const wg = wallsByLevel[L];
    if (wg.length) {
      const green: GreenSlot[] = [];
      for (const w of wg) {
        for (const { joint, slotId } of guestJointsOf(w.id)) {
          green.push({ jointId: joint.id, slotId });
        }
      }
      const ids = wg.map((w) => w.id);
      steps.push({
        kind: 'group',
        text: `Вставьте вертикальные панели ${ids.join(', ')} в свободные пазы крепежей — зелёные маркеры.`,
        textKey: 'asmStep.insertGroup',
        params: { ids: ids.join(', ') },
        newPanels: ids,
        newJoints: [],
        greenSlots: green,
      });
    }
  }

  // fallback: панели вне ярусов (нет горизонталий и т.п.)
  const covered = new Set(steps.flatMap((s) => s.newPanels));
  for (const pid of all.map((p) => p.id).sort()) {
    if (covered.has(pid)) continue;
    const p = panels[pid];
    steps.push({
      kind: 'panel',
      text: `Установите панель ${pid} (${sizeOf(p)}).`,
      textKey: 'asmStep.install',
      params: { id: pid, size: sizeOf(p) },
      newPanels: [pid],
      newJoints: [],
      greenSlots: [],
    });
  }

  return {
    steps: steps.map((s, i) => ({ ...s, step: i + 1 })),
  };
}
