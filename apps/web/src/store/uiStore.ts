import { create } from 'zustand';
import * as THREE from 'three';
import type { JointType } from '../engine/types';
import type { Lang } from '../i18n';

interface CutlistResponse {
  totalSheets: number;
  usage: number;
  waste: number;
  svg: string[];
  sheets: unknown[];
  error?: string;
}

export interface JointTweak {
  rx: number;
  ry: number;
  rz: number;
  ox: number;
  oy: number;
  oz: number;
}

export interface ConfirmState {
  title: string;
  text: string;
  confirmLabel: string;
  onConfirm: () => void;
}

/** Автосейв из localStorage, предлагаемый к восстановлению при старте. */
export interface RecoveryState {
  payload: { panels: unknown[]; joints: unknown[]; prices?: unknown };
  savedAt: string | null;
}

export interface LibraryItem {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  panels: unknown[];
  joints: unknown[];
}

// модели .glb уже в кадре движка — калибровка нулевая, ручки остаются на всякий случай
const NO_TWEAK: JointTweak = { rx: 0, ry: 0, rz: 0, ox: 0, oy: 0, oz: 0 };

export const DEFAULT_TWEAK: Record<JointType, JointTweak> = {
  L: { ...NO_TWEAK },
  T: { ...NO_TWEAK },
  X: { ...NO_TWEAK },
};

const TWEAK_KEY = 'joint-tweaks-v3';
const DIMS_KEY = 'dims-visible';
const SLOTS_KEY = 'slots-visible';
const THEME_KEY = 'ui-theme';
const LANG_KEY = 'ui-lang';
export const TOUR_KEY = 'simplock-tour-seen-v1';

/** Тур уже был пройден/пропущен (localStorage-флаг автозапуска). */
export function hasSeenTour(): boolean {
  try {
    return localStorage.getItem(TOUR_KEY) === '1';
  } catch {
    return false;
  }
}

// ключ автосейва сцены (main.tsx пишет, RecoveryModal предлагает восстановление)
export const AUTOSAVE_KEY = 'furniture-scene-v1';

export type Theme = 'light' | 'dark';

function loadTheme(): Theme {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function loadLang(): Lang {
  try {
    return localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'ru';
  } catch {
    return 'ru';
  }
}

function loadFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) !== '0';
  } catch {
    return true;
  }
}

function loadDimsVisible(): boolean {
  return loadFlag(DIMS_KEY);
}

function loadSlotsVisible(): boolean {
  return loadFlag(SLOTS_KEY);
}

function loadTweaks(): Record<JointType, JointTweak> {
  try {
    const raw = localStorage.getItem(TWEAK_KEY);
    if (!raw) return { ...DEFAULT_TWEAK };
    const parsed = JSON.parse(raw);
    const out = { ...DEFAULT_TWEAK };
    for (const t of ['L', 'T', 'X'] as JointType[]) {
      out[t] = { ...DEFAULT_TWEAK[t], ...(parsed[t] ?? {}) };
    }
    return out;
  } catch {
    return { ...DEFAULT_TWEAK };
  }
}

interface CutlistPayload {
  sheet: Record<string, number>;
  panels: { id: string; length: number; width: number; qty: number }[];
}

export interface PerfResult {
  panels: number;
  seconds: number;
  avgFps: number;
  minFps: number;
}

interface UiState {
  placeMode: 'L' | 'T' | 'X' | null;
  cutlistOpen: boolean;
  cutlistData: CutlistResponse | null;
  cutlistLoading: boolean;
  cutlistPayload: CutlistPayload | null;
  instructionsOpen: boolean;
  instructionsText: string[];
  instructionsLoading: boolean;
  specOpen: boolean;
  jointTweak: Record<JointType, JointTweak>;
  tweaksOpen: boolean;
  confirm: ConfirmState | null;
  recovery: RecoveryState | null;
  offerRecovery: (payload: RecoveryState['payload'], savedAt: string | null) => void;
  restoreRecovery: () => void;
  dismissRecovery: () => void;
  dimsVisible: boolean;
  theme: Theme;
  setTheme: (t: Theme) => void;
  lang: Lang;
  setLang: (l: Lang) => void;
  slotsVisible: boolean;
  explode: number;
  setExplode: (v: number) => void;
  shortcutsOpen: boolean;
  libraryOpen: boolean;
  libraryItems: LibraryItem[];
  libraryLoading: boolean;
  libraryError: string | null;
  productMode: boolean;
  rightTab: 'object' | 'scene' | 'cost';
  setRightTab: (t: 'object' | 'scene' | 'cost') => void;
  setPlaceMode: (m: 'L' | 'T' | 'X' | null) => void;
  setCutlistOpen: (b: boolean) => void;
  setCutlistData: (d: CutlistResponse | null) => void;
  setCutlistLoading: (b: boolean) => void;
  setCutlistPayload: (p: CutlistPayload | null) => void;
  setInstructionsOpen: (b: boolean) => void;
  setInstructionsText: (t: string[]) => void;
  setInstructionsLoading: (b: boolean) => void;
  setSpecOpen: (b: boolean) => void;
  setTweaksOpen: (b: boolean) => void;
  setJointTweak: (type: JointType, patch: Partial<JointTweak>) => void;
  rotateJointTweak: (type: JointType, axis: 'X' | 'Y' | 'Z', sign: 1 | -1, deg?: number) => void;
  resetJointTweak: (type: JointType) => void;
  askConfirm: (title: string, text: string, onConfirm: () => void, confirmLabel?: string) => void;
  closeConfirm: () => void;
  setDimsVisible: (b: boolean) => void;
  setSlotsVisible: (b: boolean) => void;
  setShortcutsOpen: (b: boolean) => void;
  assemblyMode: boolean;
  assemblyIndex: number;
  setAssemblyMode: (b: boolean) => void;
  setAssemblyIndex: (i: number) => void;
  setLibraryOpen: (b: boolean) => void;
  setLibrary: (items: LibraryItem[], error?: string | null) => void;
  setLibraryLoading: (b: boolean) => void;
  setLibraryError: (e: string | null) => void;
  setProductMode: (b: boolean) => void;
  tourOpen: boolean;
  setTourOpen: (b: boolean) => void;
  startTour: () => void;
  finishTour: () => void;
  skipTour: () => void;
}

export const useUi = create<UiState>((set, get) => ({
  placeMode: null,
  cutlistOpen: false,
  cutlistData: null,
  cutlistLoading: false,
  cutlistPayload: null,
  instructionsOpen: false,
  instructionsText: [],
  instructionsLoading: false,
  specOpen: false,
  jointTweak: loadTweaks(),
  tweaksOpen: false,
  confirm: null,
  recovery: null,
  offerRecovery: (payload, savedAt) => set({ recovery: { payload, savedAt } }),

  restoreRecovery: () => {
    const r = get().recovery;
    if (!r) return;
    // динамический импорт — sceneStore тянет i18n, который импортирует uiStore
    // (статический цикл при инициализации модулей был бы опасен)
    void import('./sceneStore').then(({ useScene }) => {
      try {
        useScene.getState().loadFromFile(r.payload as never);
      } catch (e) {
        console.warn('Восстановление сцены не удалось:', e);
      }
      set({ recovery: null });
    });
    try {
      localStorage.removeItem(AUTOSAVE_KEY);
    } catch {
      // ignore
    }
  },

  dismissRecovery: () => {
    try {
      localStorage.removeItem(AUTOSAVE_KEY);
    } catch {
      // ignore
    }
    set({ recovery: null });
  },
  dimsVisible: loadDimsVisible(),
  theme: loadTheme(),
  lang: loadLang(),
  slotsVisible: loadSlotsVisible(),
  explode: 0,
  shortcutsOpen: false,
  assemblyMode: false,
  assemblyIndex: 0,
  libraryOpen: false,
  libraryItems: [],
  libraryLoading: false,
  libraryError: null,
  productMode: false,
  rightTab: 'object',
  setRightTab: (t) => set({ rightTab: t }),
  setPlaceMode: (m) => set({ placeMode: m }),
  setCutlistOpen: (b) => set({ cutlistOpen: b }),
  setCutlistData: (d) => set({ cutlistData: d }),
  setCutlistLoading: (b) => set({ cutlistLoading: b }),
  setCutlistPayload: (p) => set({ cutlistPayload: p }),
  setInstructionsOpen: (b) => set({ instructionsOpen: b }),
  setInstructionsText: (t) => set({ instructionsText: t }),
  setInstructionsLoading: (b) => set({ instructionsLoading: b }),
  setSpecOpen: (b) => set({ specOpen: b }),
  setTweaksOpen: (b) => set({ tweaksOpen: b }),

  setJointTweak: (type, patch) => {
    const next = { ...get().jointTweak, [type]: { ...get().jointTweak[type], ...patch } };
    set({ jointTweak: next });
    localStorage.setItem(TWEAK_KEY, JSON.stringify(next));
  },

  rotateJointTweak: (type, axis, sign, deg = 90) => {
    const t = get().jointTweak[type];
    const DEG = Math.PI / 180;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(t.rx * DEG, t.ry * DEG, t.rz * DEG, 'XYZ'));
    const axisVec = axis === 'X' ? new THREE.Vector3(1, 0, 0) : axis === 'Y' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
    const r = new THREE.Quaternion().setFromAxisAngle(axisVec, sign * deg * DEG);
    q.premultiply(r);
    const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
    const next = {
      ...get().jointTweak,
      [type]: {
        ...t,
        rx: +(e.x / DEG).toFixed(2),
        ry: +(e.y / DEG).toFixed(2),
        rz: +(e.z / DEG).toFixed(2),
      },
    };
    set({ jointTweak: next });
    localStorage.setItem(TWEAK_KEY, JSON.stringify(next));
  },

  resetJointTweak: (type) => {
    const next = { ...get().jointTweak, [type]: { ...DEFAULT_TWEAK[type] } };
    set({ jointTweak: next });
    localStorage.setItem(TWEAK_KEY, JSON.stringify(next));
  },

  askConfirm: (title, text, onConfirm, confirmLabel = 'Удалить') => {
    set({ confirm: { title, text, confirmLabel, onConfirm } });
  },

  closeConfirm: () => set({ confirm: null }),

  setTheme: (t) => {
    set({ theme: t });
    document.documentElement.dataset.theme = t;
    try {
      localStorage.setItem(THEME_KEY, t);
    } catch {
      // ignore
    }
  },

  setLang: (l) => {
    set({ lang: l });
    document.documentElement.lang = l;
    document.title =
      l === 'en'
        ? 'SIMPLOCK - modular furniture constructor'
        : 'SIMPLOCK - 3D-конструктор модульной мебели';
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {
      // ignore
    }
  },

  setDimsVisible: (b) => {
    set({ dimsVisible: b });
    try {
      localStorage.setItem(DIMS_KEY, b ? '1' : '0');
    } catch {
      // ignore
    }
  },

  setSlotsVisible: (b) => {
    set({ slotsVisible: b });
    try {
      localStorage.setItem(SLOTS_KEY, b ? '1' : '0');
    } catch {
      // ignore
    }
  },

  setExplode: (v) => set({ explode: Math.max(0, Math.min(1, v)) }),

  setShortcutsOpen: (b) => set({ shortcutsOpen: b }),

  setAssemblyMode: (b) => set({ assemblyMode: b, assemblyIndex: 0 }),

  setAssemblyIndex: (i) => set({ assemblyIndex: Math.max(0, i) }),


  setLibraryOpen: (b) => set({ libraryOpen: b, libraryError: null }),

  setLibrary: (items, error = null) =>
    set({ libraryItems: items, libraryError: error, libraryLoading: false }),

  setLibraryLoading: (b) => set({ libraryLoading: b }),

  setLibraryError: (e) => set({ libraryError: e, libraryLoading: false }),

  setProductMode: (b) => set({ productMode: b }),

  tourOpen: false,
  setTourOpen: (b) => set({ tourOpen: b }),
  startTour: () => set({ tourOpen: true }),
  finishTour: () => {
    set({ tourOpen: false });
    try {
      localStorage.setItem(TOUR_KEY, '1');
    } catch {
      // ignore
    }
  },
  skipTour: () => {
    set({ tourOpen: false });
    try {
      localStorage.setItem(TOUR_KEY, '1');
    } catch {
      // ignore
    }
  },
}));

// тема применяется до первого рендера — без вспышки светлой темы;
// guard: uiStore может импортироваться из node-окружения (i18n → vitest)
if (typeof document !== 'undefined') {
  document.documentElement.dataset.theme = loadTheme();
  document.documentElement.lang = loadLang();
}
