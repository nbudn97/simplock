import type { Joint, Panel } from './types';
import { JOINT_DEFS } from './constants';

export interface AssemblyStep {
  step: number;
  jointId: string;
  jointType: 'L' | 'T' | 'X';
  text: string;
  parts: { panelId: string; edge: number; role: 'host' | 'guest' }[];
  newPanels: string[];
}

export interface AssemblyData {
  steps: AssemblyStep[];
}

/** объекты, которые подсвечивает режим «Сборка» на данном шаге */
export interface StepFocus {
  jointId: string;
  panelIds: string[];
}

/**
 * Фокус шага для подсветки в 3D: крепеж шага + все панели, которые он
 * соединяет (роль хост/гость не важна — пользователь должен видеть узел целиком).
 * Индекс вне диапазона даёт фокус последнего/первого шага (clamp).
 */
export function assemblyStepFocus(data: AssemblyData, index: number): StepFocus | null {
  const steps = data.steps;
  if (!steps.length) return null;
  const i = Math.max(0, Math.min(index, steps.length - 1));
  const step = steps[i];
  return {
    jointId: step.jointId,
    panelIds: [...new Set(step.parts.map((p) => p.panelId))],
  };
}

export function buildAssembly(panels: Panel[], joints: Record<string, Joint>): AssemblyData {
  const panelName = (id: string) => {
    const p = panels.find((x) => x.id === id);
    return p ? `${p.actual.length}×${p.actual.width}` : id;
  };

  const sorted = Object.values(joints).sort((a, b) => a.position.y - b.position.y);

  const installed = new Set<string>();
  const steps: AssemblyStep[] = [];

  for (const j of sorted) {
    const host = j.slots[JOINT_DEFS[j.type].hostSlotId].occupiedBy;
    const guests = Object.values(j.slots).filter(
      (s) => s.occupiedBy && s.id !== JOINT_DEFS[j.type].hostSlotId,
    );
    const newPanels: string[] = [];
    const parts: AssemblyStep['parts'] = [];

    if (host && !installed.has(host.panelId)) {
      installed.add(host.panelId);
      newPanels.push(host.panelId);
      parts.push({ panelId: host.panelId, edge: host.edge, role: 'host' });
    } else if (host) {
      parts.push({ panelId: host.panelId, edge: host.edge, role: 'host' });
    }

    for (const g of guests) {
      if (g.occupiedBy && !installed.has(g.occupiedBy.panelId)) {
        installed.add(g.occupiedBy.panelId);
        newPanels.push(g.occupiedBy.panelId);
      }
      if (g.occupiedBy) parts.push({ panelId: g.occupiedBy.panelId, edge: g.occupiedBy.edge, role: 'guest' });
    }

    const hostText = host ? `панель ${panelName(host.panelId)}` : '';
    const guestText = guests.map((g) => (g.occupiedBy ? panelName(g.occupiedBy.panelId) : '')).filter(Boolean).join(', ');
    const newText = newPanels.length
      ? ` Возьмите детали: ${newPanels.map((id) => panelName(id)).join(', ')}.`
      : '';
    const text = `Шаг ${steps.length + 1}: установите ${j.type}-крепеж на торец панели ${hostText}${guestText ? `, вставьте в пазы панели: ${guestText}` : ''}.${newText}`;

    steps.push({
      step: steps.length + 1,
      jointId: j.id,
      jointType: j.type,
      text,
      parts,
      newPanels,
    });
  }

  return { steps };
}
