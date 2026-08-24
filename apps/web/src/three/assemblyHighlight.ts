import type { StepFocus } from '../engine/assembly';

export interface AssemblyHighlight extends StepFocus {
  active: boolean;
}

/** module-state вне React: подсветку читают useFrame-циклы экзенсеров без ре-рендеров */
let highlight: AssemblyHighlight | null = null;

export function setAssemblyHighlight(h: AssemblyHighlight | null): void {
  highlight = h;
}

export function getAssemblyHighlight(): AssemblyHighlight | null {
  return highlight;
}
