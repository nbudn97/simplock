import type * as THREE from 'three';

/** Модульное состояние вьюпорта: камера и размеры canvas, обновляются изнутри Canvas. */
export const viewportState: {
  camera: THREE.Camera | null;
  width: number;
  height: number;
} = {
  camera: null,
  width: 1,
  height: 1,
};
