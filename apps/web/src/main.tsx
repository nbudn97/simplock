import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import { useScene } from './store/sceneStore';
import { useUi } from './store/uiStore';

declare global {
  interface Window {
    __scene?: typeof useScene;
    __ui?: typeof useUi;
  }
}

if (import.meta.env.DEV) {
  window.__scene = useScene;
  window.__ui = useUi;
}

// --- автосохранение проекта в localStorage (восстановление при перезагрузке) ---
const AUTOSAVE_KEY = 'furniture-scene-v1';

let lastPersistedVersion = -1;

function persistScene() {
  const s = useScene.getState();
  lastPersistedVersion = s.version;
  if (!Object.keys(s.panels).length && !Object.keys(s.joints).length) {
    localStorage.removeItem(AUTOSAVE_KEY);
    return;
  }
  try {
    localStorage.setItem(
      AUTOSAVE_KEY,
      JSON.stringify({
        panels: Object.values(s.panels),
        joints: Object.values(s.joints),
        prices: s.prices,
      }),
    );
  } catch (e) {
    console.warn('Автосохранение не удалось (localStorage):', e);
  }
}

let autosaveTimer: ReturnType<typeof setTimeout> | undefined;
useScene.subscribe(() => {
  // hovered/drag и прочие несодержательные поля не бампают version — не сбрасываем таймер зря
  if (useScene.getState().version === lastPersistedVersion) return;
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(persistScene, 600);
});

function restoreScene() {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (data && (data.panels?.length || data.joints?.length)) {
      useScene.getState().loadFromFile(data);
    }
  } catch {
    // битый localStorage не должен ломать запуск
  }
}
restoreScene();

// предупреждение при закрытии страницы, если есть несохранённые изменения
window.addEventListener('beforeunload', (e) => {
  if (!useScene.getState().dirty) return;
  e.preventDefault();
  e.returnValue = '';
});

// язык интерфейса из localStorage применяется до первого рендера
const ui = useUi.getState();
document.documentElement.lang = ui.lang;
document.title =
  ui.lang === 'en'
    ? 'SIMPLOCK - modular furniture constructor'
    : 'SIMPLOCK - 3D-конструктор модульной мебели';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
