import type { JointDef, Prices } from './types';
import { v3 } from './math';

export const PANEL_THICKNESS = 16;

// было 12 — курсор должен был попасть точно в 12мм от пути вставки, чтобы
// панель прилипла при перетаскивании; поднято для настоящего магнита при драге
// (см. dragController.applyPendingMove). Единственное место использования —
// engine/snapping.ts, весь набор тестов зелёный на 25 без подгонки дистанций.
export const SNAP_THRESHOLD = 25;
export const CUBE_GAP = 0;

/** лимиты InstancedMesh (см. three/PanelInstances.tsx, three/JointInstances.tsx) */
export const PANEL_CAP = 500;
export const JOINT_CAP = 300;

export const DEFAULT_PRICES: Prices = {
  perSqm: 1000,
  jointL: 100,
  jointT: 150,
  jointX: 200,
  perCut: 40,
};

export const SHEET = { width: 2800, height: 2070, kerf: 4 };

/**
 * Геометрия крепежей снята с моделей `public/models/*.glb` и чертежей в `img/`.
 * Локальный кадр крепежа: профиль лежит в плоскости XY (как на чертеже),
 * ось Z — выдавливание 25 мм вдоль ребра панели.
 *
 * Паз описывается тремя векторами:
 *   run   — направление вдоль ребра панели (всегда +Z: паз идёт по всей ширине крепежа);
 *   entry — куда панель выходит из крепежа (панель тянется от snapPoint в эту сторону);
 *   snapPoint — центр торца панели, вставленной до упора;
 * нормаль панели считается как run × entry, поэтому у каждого паза она своя
 * (в L соседние пазы перпендикулярны — это угол куба, а не плоский стык).
 */
const EXTRUSION = 25;
const ZC = EXTRUSION / 2;

const slot = (
  id: string,
  entry: [number, number, number],
  snapPoint: [number, number],
  depth: number,
) => ({
  id,
  run: v3(0, 0, 1),
  entry: v3(...entry),
  depth,
  snapPoint: v3(snapPoint[0], snapPoint[1], ZC),
});

export const JOINT_DEFS: Record<'L' | 'T' | 'X', JointDef> = {
  // 66×66, паз «вертикальной» панели x∈[8,24] с упором y=35,
  // паз «горизонтальной» панели y∈[42,58] с упором x=31 (35 от края 66).
  L: {
    type: 'L',
    size: [66, 66, EXTRUSION],
    thickness: EXTRUSION,
    footprintAlongRun: EXTRUSION,
    hostSlotId: 'A',
    slots: [slot('A', [1, 0, 0], [31, 50], 35), slot('B', [0, -1, 0], [16, 35], 35)],
  },
  // 64×100: два соосных паза x∈[8,24] (упоры y=35 и y=65) + полка y∈[42,58], упор x=31.
  T: {
    type: 'T',
    size: [64, 100, EXTRUSION],
    thickness: EXTRUSION,
    footprintAlongRun: EXTRUSION,
    hostSlotId: 'L',
    slots: [
      slot('L', [0, -1, 0], [16, 35], 35),
      slot('R', [0, 1, 0], [16, 65], 35),
      slot('S', [1, 0, 0], [31, 50], 33),
    ],
  },
  // 96×96, крест: пазы по центру (40..56), упоры на 33 от каждого края.
  X: {
    type: 'X',
    size: [96, 96, EXTRUSION],
    thickness: EXTRUSION,
    footprintAlongRun: EXTRUSION,
    hostSlotId: 'PX',
    slots: [
      slot('PX', [1, 0, 0], [63, 48], 33),
      slot('NX', [-1, 0, 0], [33, 48], 33),
      slot('PY', [0, 1, 0], [48, 63], 33),
      slot('NY', [0, -1, 0], [48, 33], 33),
    ],
  },
};
