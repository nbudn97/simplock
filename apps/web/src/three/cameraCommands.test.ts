import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { cameraPose, fitPose, sceneBox } from './cameraCommands';
import { qID, v3 } from '../engine/math';
import type { Panel } from '../engine/types';

const panel = (id: string, x: number, y: number, z: number): Panel => ({
  id,
  actual: { length: 400, width: 400 },
  thickness: 16,
  position: v3(x, y, z),
  rotation: { ...qID(), ...{ x: Math.SQRT1_2, w: Math.SQRT1_2 } }, // горизонтальная (X90)
});

describe('cameraCommands', () => {
  it('пустая сцена — разумная рамка по умолчанию (конечные координаты)', () => {
    const box = sceneBox({});
    expect(box.min.x).toBeLessThan(box.max.x);
    const pose = fitPose(box, new THREE.Vector3(1, 1, -1), 45, 16 / 9);
    expect(Number.isFinite(pose.position.x)).toBe(true);
    expect(pose.position.distanceTo(pose.target)).toBeGreaterThan(100);
  });

  it('zoom-to-fit: цель = центр габаритной рамки, вся рамка влезает в FOV', () => {
    const panels = { p1: panel('p1', 0, 200, 0), p2: panel('p2', 1200, 200, 0) };
    const pose = cameraPose({ kind: 'fit' }, panels, 45, 16 / 9);

    const box = sceneBox(panels);
    const center = box.min.clone().add(box.max).multiplyScalar(0.5);
    expect(pose.target.distanceTo(center)).toBeLessThan(1e-6);

    // дистанция из полупространства FOV: sin(halfMin) * d >= радиус рамки
    const radius = box.min.clone().sub(box.max).length() / 2;
    const d = pose.position.distanceTo(pose.target);
    expect(Math.sin(((45 / 2) * Math.PI) / 180) * d).toBeGreaterThanOrEqual(radius);
  });

  it('пресеты видов дают разные направления при одной цели', () => {
    const panels = { p1: panel('p1', 0, 200, 0) };
    const iso = cameraPose({ kind: 'preset', view: 'iso' }, panels, 45, 1.6);
    const top = cameraPose({ kind: 'preset', view: 'top' }, panels, 45, 1.6);
    const front = cameraPose({ kind: 'preset', view: 'front' }, panels, 45, 1.6);
    const side = cameraPose({ kind: 'preset', view: 'side' }, panels, 45, 1.6);

    for (const pose of [iso, top, front, side]) {
      expect(pose.target.y).toBeGreaterThan(0); // центр рамки над полом
      expect(pose.position.distanceTo(pose.target)).toBeGreaterThan(100);
    }
    // сверху — камера выше цели; спереди — почти в уровне цели
    expect(top.position.y).toBeGreaterThan(top.target.y + 100);
    expect(front.position.y).toBeLessThan(top.position.y);
    // направления различаются
    const dirIso = iso.position.clone().sub(iso.target).normalize();
    const dirTop = top.position.clone().sub(top.target).normalize();
    expect(dirIso.dot(dirTop)).toBeLessThan(0.99);
    // сбоку — взгляд вдоль X (перпендикулярно фронтальной оси Z)
    const dirFront = front.position.clone().sub(front.target).normalize();
    const dirSide = side.position.clone().sub(side.target).normalize();
    expect(Math.abs(dirSide.x)).toBeGreaterThan(0.9);
    expect(Math.abs(dirFront.dot(dirSide))).toBeLessThan(0.3);
  });

  it('узкий экран увеличивает дистанцию (учёт горизонтального FOV)', () => {
    const box = sceneBox({});
    const wide = fitPose(box, new THREE.Vector3(1, 1, -1), 45, 2.4);
    const narrow = fitPose(box, new THREE.Vector3(1, 1, -1), 45, 0.6);
    expect(narrow.position.distanceTo(narrow.target)).toBeGreaterThanOrEqual(
      wide.position.distanceTo(wide.target),
    );
  });

  it('меньший margin ставит камеру ближе — изделие крупнее (кадры PDF)', () => {
    const box = sceneBox({});
    const dir = new THREE.Vector3(1, 1, -1);
    const tight = fitPose(box, dir, 45, 1, 1.05);
    const loose = fitPose(box, dir, 45, 1, 1.25);
    expect(tight.position.distanceTo(tight.target)).toBeLessThan(
      loose.position.distanceTo(loose.target),
    );
  });
});
