import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Toolbar } from './ui/Toolbar';
import { Catalog } from './ui/Catalog';
import { RightPanel } from './ui/RightPanel';
import { CutlistModal, InstructionsModal, ConfirmModal, ShortcutsModal, RecoveryModal } from './ui/Modals';
import { SpecModal } from './ui/SpecModal';
import { LibraryModal } from './ui/LibraryModal';
import { OnboardingTour } from './ui/OnboardingTour';
import { useScene } from './store/sceneStore';
import { useUi, hasSeenTour } from './store/uiStore';
import { t, useT } from './i18n';

// module-level t для обработчиков вне React-рендера: читает язык из стора в
// момент вызова (замыкание useEffect с [] не должно держать устаревший словарь)
const tI18n = t;

// Three.js/R3F (~1 МБ) грузится асинхронно: UI отрисовывается сразу
const Viewport = lazy(() => import('./three/Viewport').then((m) => ({ default: m.Viewport })));

/** Страховка от «белого экрана»: ошибка рендера показывает сообщение и стек. */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="crash-screen">
          <h1>{t('app.crashTitle')}</h1>
          <p className="hint">{String(this.state.error)}</p>
          <pre>{this.state.error.stack}</pre>
          <button className="btn" onClick={() => location.reload()}>
            {t('app.crashReload')}
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const message = useScene((s) => s.message);
  const setMessage = useScene((s) => s.setMessage);
  const t = useT();

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 5000);
    return () => clearTimeout(t);
  }, [message, setMessage]);

  // автостарт тура для новых пользователей: флаг не стоит и нет сеанса на восстановление
  useEffect(() => {
    const t = setTimeout(() => {
      const ui = useUi.getState();
      if (!ui.tourOpen && !hasSeenTour() && !ui.recovery && !navigator.webdriver) {
        ui.startTour();
      }
    }, 600);
    return () => clearTimeout(t);
  }, []);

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
        // тур закрывается раньше остального (Esc — пропустить)
        if (ui.tourOpen) {
          ui.skipTour();
          return;
        }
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
        useUi.getState().askConfirm(
          tI18n('insp.deleteTitle'),
          sel.type === 'panel'
            ? tI18n('insp.deleteText', { id: sel.id })
            : tI18n('insp.deleteJointText', { id: sel.id, type: s.joints[sel.id]?.type ?? '' }),
          () => {
            const st = useScene.getState();
            if (sel.type === 'panel') st.removePanel(sel.id);
            else st.removeJoint(sel.id);
          },
          tI18n('modal.delete'),
        );
        return;
      }
      if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') {
        if (s.selection?.type === 'panel') {
          const deg = e.shiftKey ? 45 : 90;
          if (useUi.getState().productMode) s.rotateProduct('Z', deg);
          else s.rotatePanel(s.selection.id, 'Z', deg);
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
    <ErrorBoundary>
      <div className="app">
        <Toolbar />
        <div className="main">
          <aside className="left">
            <Catalog />
          </aside>
          <Suspense
            fallback={
              <div className="viewport-loading" aria-busy="true">
                {t('vp.loading')}
              </div>
            }
          >
            <Viewport />
          </Suspense>
          <aside className="right">
            <RightPanel />
          </aside>
        </div>
        {message && <div className="toast">{message}</div>}
        <RecoveryModal />
        <CutlistModal />
        <InstructionsModal />
        <SpecModal />
        <LibraryModal />
        <ShortcutsModal />
        <ConfirmModal />
        <OnboardingTour />
      </div>
    </ErrorBoundary>
  );
}
