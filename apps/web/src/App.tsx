import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Toolbar } from './ui/Toolbar';
import { Catalog } from './ui/Catalog';
import { Inspector } from './ui/Inspector';
import { CostPanel } from './ui/CostPanel';
import { CutlistModal, InstructionsModal, ConfirmModal, ShortcutsModal } from './ui/Modals';
import { LibraryModal } from './ui/LibraryModal';
import { WarningsPanel } from './ui/WarningsPanel';
import { SceneTree } from './ui/SceneTree';
import { useScene } from './store/sceneStore';
import { useUi } from './store/uiStore';

// Three.js/R3F (~1 МБ) грузится асинхронно: UI отрисовывается сразу
const Viewport = lazy(() => import('./three/Viewport').then((m) => ({ default: m.Viewport })));

export default function App() {
  const message = useScene((s) => s.message);
  const setMessage = useScene((s) => s.setMessage);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 5000);
    return () => clearTimeout(t);
  }, [message, setMessage]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const s = useScene.getState();
      const mod = e.ctrlKey || e.metaKey;

      if (mod && (e.key === 'z' || e.key === 'Z' || e.key === 'я' || e.key === 'Я')) {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (mod && (e.key === 'y' || e.key === 'Y' || e.key === 'н' || e.key === 'Н')) {
        e.preventDefault();
        s.redo();
        return;
      }
      if (mod && (e.key === 'd' || e.key === 'D' || e.key === 'в' || e.key === 'В')) {
        e.preventDefault();
        if (s.selection?.type === 'panel') s.duplicatePanel(s.selection.id);
        return;
      }
      if (e.key === 'Escape') {
        const ui = useUi.getState();
        // сначала закрываем шпаргалку, затем режим установки крепежа
        if (ui.shortcutsOpen) {
          ui.setShortcutsOpen(false);
          return;
        }
        // баннер вьюпорта обещает «Esc — отмена»: выходим из режима установки крепежа
        if (ui.placeMode) ui.setPlaceMode(null);
        return;
      }
      if (e.key === '?' || e.key === 'F1') {
        e.preventDefault();
        useUi.getState().setShortcutsOpen(true);
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        const sel = s.selection;
        if (!sel) return;
        const label = sel.type === 'panel' ? `панель ${sel.id}` : `крепеж ${sel.id}`;
        useUi.getState().askConfirm(
          'Удаление',
          `Удалить ${label}? Это действие можно отменить (Ctrl+Z).`,
          () => {
            const st = useScene.getState();
            if (sel.type === 'panel') st.removePanel(sel.id);
            else st.removeJoint(sel.id);
          },
        );
        return;
      }
      if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') {
        if (s.selection?.type === 'panel') {
          if (useUi.getState().productMode) s.rotateProduct('Z');
          else s.rotatePanel(s.selection.id, 'Z');
        }
      }
      if (e.key === 'f' || e.key === 'F' || e.key === 'а' || e.key === 'А') {
        if (s.selection?.type === 'joint') s.flipJoint(s.selection.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <Toolbar />
      <div className="main">
        <aside className="left">
          <Catalog />
        </aside>
        <Suspense
          fallback={
            <div className="viewport-loading" aria-busy="true">
              Загрузка 3D-сцены…
            </div>
          }
        >
          <Viewport />
        </Suspense>
        <aside className="right">
          <WarningsPanel />
          <Inspector />
          <SceneTree />
          <CostPanel />
        </aside>
      </div>
      {message && <div className="toast">{message}</div>}
      <CutlistModal />
      <InstructionsModal />
      <LibraryModal />
      <ShortcutsModal />
      <ConfirmModal />
    </div>
  );
}
