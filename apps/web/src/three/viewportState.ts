import type * as THREE from 'three';

/** Команда камере: пресет вида или zoom-to-fit по габаритной рамке изделия. */
export type CameraCommand =
  | { kind: 'preset'; view: 'iso' | 'top' | 'front' | 'side' }
  | { kind: 'fit' };

/** Модульное состояние вьюпорта: камера, размеры canvas, gl-рендерер. */
export const viewportState: {
  camera: THREE.Camera | null;
  width: number;
  height: number;
  /** WebGL renderer для экспорта изображений */
  gl: THREE.WebGLRenderer | null;
  scene: THREE.Scene | null;
  /** последняя команда камеры; seq растёт — обработчик в Canvas исполняет новую */
  command: (CameraCommand & { seq: number }) | null;
} = {
  camera: null,
  width: 1,
  height: 1,
  gl: null,
  scene: null,
  command: null,
};

let cmdSeq = 0;

/** Вызывается из UI вне Canvas — без ре-рендеров, обработчик заберёт в useFrame. */
export function requestCamera(cmd: CameraCommand) {
  viewportState.command = { ...cmd, seq: ++cmdSeq };
}

/** Скриншот текущего вида → PNG-файл */
export function exportScreenshot(): void {
  const { gl, scene, camera } = viewportState;
  if (!gl || !scene || !camera) return;
  // preserveDrawingBuffer глобально не включаем — буфер к моменту toDataURL
  // уже очищен, поэтому дорисовываем кадр прямо перед снятием
  gl.render(scene, camera);
  const url = gl.domElement.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = 'simplock-view.png';
  a.click();
}
