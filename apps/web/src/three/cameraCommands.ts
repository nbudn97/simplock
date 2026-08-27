import * as THREE from 'three';
import type { Panel } from '../engine/types';
import { worldAabb, type Aabb } from './dimsGeometry';
import type { CameraCommand } from './viewportState';

/**
 * Позы камеры для пресетов вида и «Показать всё» (zoom-to-fit).
 * Чистые функции над THREE-векторами — тестируются в vitest.
 */

const MARGIN = 1.25;

/** направления видов: изо — как стартовая камера; сверху/спереди/сбоку — лёгкий наклон против вырождения OrbitControls */
export const VIEW_DIRS: Record<'iso' | 'top' | 'front' | 'side', THREE.Vector3> = {
  iso: new THREE.Vector3(1400, 1100, -1400).normalize(),
  top: new THREE.Vector3(0, 6, -1).normalize(),
  front: new THREE.Vector3(0, 0.35, -1).normalize(),
  side: new THREE.Vector3(1, 0.35, 0).normalize(),
};

/** рамка «пустой сцены» — чтобы команда всегда давала разумный кадр */
function fallbackBox(): Aabb {
  return {
    min: new THREE.Vector3(-300, -16, -300),
    max: new THREE.Vector3(300, 400, 300),
  };
}

export function sceneBox(panels: Record<string, Panel>): Aabb {
  return worldAabb(panels) ?? fallbackBox();
}

/**
 * Поза камеры: направление dir от центра рамки, дистанция так, чтобы вся
 * рамка влезла в FOV (учёт вертикального и горизонтального углов) + запас.
 */
export function fitPose(
  box: Aabb,
  dir: THREE.Vector3,
  fovDeg: number,
  aspect: number,
  margin = MARGIN,
): { position: THREE.Vector3; target: THREE.Vector3 } {
  const target = box.min.clone().add(box.max).multiplyScalar(0.5);
  const radius = Math.max(box.min.clone().sub(box.max).length() / 2, 1);
  const halfY = ((fovDeg / 2) * Math.PI) / 180;
  const halfX = Math.atan(Math.tan(halfY) * Math.max(aspect, 0.01));
  const dist = (radius / Math.sin(Math.min(halfY, halfX))) * margin;
  return { position: target.clone().add(dir.clone().normalize().multiplyScalar(dist)), target };
}

/** Команда → поза камеры и точка цели OrbitControls. */
export function cameraPose(
  cmd: CameraCommand,
  panels: Record<string, Panel>,
  fovDeg: number,
  aspect: number,
): { position: THREE.Vector3; target: THREE.Vector3 } {
  const box = sceneBox(panels);
  const view = cmd.kind === 'preset' ? cmd.view : 'iso';
  return fitPose(box, VIEW_DIRS[view], fovDeg, aspect);
}
