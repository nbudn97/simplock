import type { V3 } from '../engine/types';

/**
 * Наведение в режиме установки крепежа (placeMode): панель под курсором,
 * ближайшее к курсору ребро и точка курсора. Живёт вне React/zustand —
 * обновляется на каждый pointermove, читается в useFrame без ре-рендеров.
 */
export interface PlaceHover {
  panelId: string;
  edge: number;
  point: V3;
}

let hover: PlaceHover | null = null;

export const getPlaceHover = (): PlaceHover | null => hover;

export const setPlaceHover = (h: PlaceHover | null): void => {
  hover = h;
};
