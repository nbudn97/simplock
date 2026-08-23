import { describe, it, expect } from 'vitest';
import { claimExistingPanels, seatInSlot, rotateLocal } from './snapping';
import { makeJoint } from './joints';
import { JOINT_DEFS } from './constants';
import { add as vadd, cross, mulS, quatFromBasis, sub as vsub, v3 } from './math';
import type { Panel, Quat, V3 } from './types';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

const panel = (id: string, length: number, width: number, position: V3, rotation: Quat): Panel => ({
  id,
  actual: { length, width },
  thickness: 16,
  position,
  rotation,
});

/**
 * Геометрически честный фикстурный T-крепёж: свободный паз R продолжается
 * влево (entry −X, нормаль −Y), паз S уходит вверх (entry +Y, нормаль −X).
 * Поворот крепежа строится из требуемого кадра паза, позиция — нулевая.
 */
function tJointScene() {
  const rot = quatFromBasis(v3(0, 1, 0), v3(-1, 0, 0), v3(0, 0, 1));
  const joint = makeJoint('jT', 'T', v3(0, 0, 0), rot, 'XY', 'pHost:e1', 'pHost', 1, 85);
  const host = panel('pHost', 400, 400, v3(10000, 10000, 0), rot);
  return { host, joint };
}

describe('claimExistingPanels — авто-заявка свободных пазов стоящими панелями', () => {
  it('панели, стоящие на упорах свободных R/S, занимают пазы', () => {
    const { host, joint } = tJointScene();
    const seatR = seatInSlot(joint, 'R', 400, null)!;
    const seatS = seatInSlot(joint, 'S', 400, null)!;
    // толщина каждой панели параллельна нормали её паза
    const wallR = panel('p28', 400, 400, seatR.position, seatR.rotation);
    const shelfS = panel('p22', 400, 400, seatS.position, seatS.rotation);

    const out = claimExistingPanels(clone(joint), { pHost: host, p28: wallR, p22: shelfS });
    expect(out.slots.R.occupiedBy?.panelId).toBe('p28');
    expect(out.slots.S.occupiedBy?.panelId).toBe('p22');
    expect(out.slots.L.occupiedBy?.panelId).toBe('pHost'); // хост не трогаем
    expect(joint.slots.R.occupiedBy).toBeNull(); // исходник не мутируется
    // панель стоит в −entry-сторону от упора → её торец на −длине → ребро e3
    expect(out.slots.R.occupiedBy?.edge).toBe(3);
  });

  it('поворот панели не важен: посадка определяется позицией относительно упора', () => {
    // регресс §30/§31: при снапе поворот сохраняется за панелью и легитимно
    // отличается от канонического базиса паза на 180° (подвесной монтаж)
    const { host, joint } = tJointScene();
    const sdR = JOINT_DEFS.T.slots.find((s) => s.id === 'R')!;
    const entryW = rotateLocal(joint.rotation, sdR.entry);
    const runW = rotateLocal(joint.rotation, sdR.run);
    const normW = cross(entryW, runW);
    // β-вариант: базис, развёрнутый на 180° вокруг оси паза
    const betaRot = quatFromBasis(mulS(entryW, -1), runW, mulS(normW, -1));
    const seatR = seatInSlot(joint, 'R', 400, null)!;
    const flippedPanel = panel('p28', 400, 400, seatR.position, betaRot);

    const out = claimExistingPanels(clone(joint), { pHost: host, p28: flippedPanel });
    expect(out.slots.R.occupiedBy?.panelId).toBe('p28');
  });

  it('панель в стороне или торцом мимо упора — НЕ занимается', () => {
    const { host, joint } = tJointScene();
    const seatR = seatInSlot(joint, 'R', 400, null)!;

    // сдвиг вбок из плоскости паза (за пределы ширины)
    const aside = panel('pAside', 400, 400, vadd(seatR.position, v3(0, 0, 250)), seatR.rotation);
    let out = claimExistingPanels(clone(joint), { pHost: host, pAside: aside });
    expect(out.slots.R.occupiedBy).toBeNull();

    // упор внутри габарита, но не на торцевой грани (панель продолжена дальше паза)
    const lenAxis = rotateLocal(seatR.rotation, v3(1, 0, 0));
    const through = panel('pMid', 400, 400, vadd(seatR.position, mulS(lenAxis, 300)), seatR.rotation);
    out = claimExistingPanels(clone(joint), { pHost: host, pMid: through });
    expect(out.slots.R.occupiedBy).toBeNull();
  });

  it('уже занятые пазы не переписываются; из кандидатов берётся первый по id', () => {
    const { host, joint } = tJointScene();
    const seatR = seatInSlot(joint, 'R', 400, null)!;
    const seated = panel('pA', 400, 400, seatR.position, seatR.rotation);
    const other = panel('pB', 400, 400, seatR.position, seatR.rotation);

    let out = claimExistingPanels(clone(joint), { pHost: host, pA: seated, pB: other });
    expect(out.slots.R.occupiedBy?.panelId).toBe('pA');

    out = claimExistingPanels(out, { pHost: host, pB: other });
    expect(out.slots.R.occupiedBy?.panelId).toBe('pA');
  });
});
