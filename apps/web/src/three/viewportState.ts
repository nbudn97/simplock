import type * as THREE from 'three';

/** Команда камере: пресет вида или zoom-to-fit по габаритной рамке изделия. */
export type CameraCommand =
  | { kind: 'preset'; view: 'iso' | 'top' | 'front' }
  | { kind: 'fit' };

/** Модульное состояние вьюпорта: камера и размеры canvas, обновляются изнутри Canvas. */
export const viewportState: {
  camera: THREE.Camera | null;
  width: number;
  height: number;
  /** последняя команда камеры; seq растёт — обработчик в Canvas исполняет новую */
  command: (CameraCommand & { seq: number }) | null;
} = {
  camera: null,
  width: 1,
  height: 1,
  command: null,
};

let cmdSeq = 0;

/** Вызывается из UI вне Canvas — без ре-рендеров, обработчик заберёт в useFrame. */
export function requestCamera(cmd: CameraCommand) {
  viewportState.command = { ...cmd, seq: ++cmdSeq };
}
