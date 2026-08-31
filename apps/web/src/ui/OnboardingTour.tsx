import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useUi } from '../store/uiStore';
import { useT } from '../i18n';
import { TOUR_STEPS } from './tourSteps';
import type { TourPosition } from './tourSteps';

const GAP = 14;
const HOLE_PAD = 8;
const HOLE_RADIUS = 12;
const EDGE = 10;

interface Pos {
  top: number;
  left: number;
  place: TourPosition | null;
}

/** Модалки/дропдауны, открытые поверх тура: скрим прячется, тур ждёт закрытия. */
function useTourPaused(): boolean {
  const cutlistOpen = useUi((s) => s.cutlistOpen);
  const instructionsOpen = useUi((s) => s.instructionsOpen);
  const specOpen = useUi((s) => s.specOpen);
  const libraryOpen = useUi((s) => s.libraryOpen);
  const shortcutsOpen = useUi((s) => s.shortcutsOpen);
  const tweaksOpen = useUi((s) => s.tweaksOpen);
  const confirm = useUi((s) => s.confirm);
  const recovery = useUi((s) => s.recovery);
  return (
    cutlistOpen ||
    instructionsOpen ||
    specOpen ||
    libraryOpen ||
    shortcutsOpen ||
    tweaksOpen ||
    confirm !== null ||
    recovery !== null
  );
}

/** Скруглённый прямоугольник (path) для «дырки» спотлайта. */
function roundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h / 2);
  return `M${x + rr},${y} H${x + w - rr} A${rr},${rr} 0 0 1 ${x + w},${y + rr} V${y + h - rr} A${rr},${rr} 0 0 1 ${x + w - rr},${y + h} H${x + rr} A${rr},${rr} 0 0 1 ${x},${y + h - rr} V${y + rr} A${rr},${rr} 0 0 1 ${x + rr},${y} Z`;
}

/** Маска скрима: полный экран + дырка над целью (fillRule=evenodd). */
function holePath(rect: DOMRect | null, vw: number, vh: number): string {
  if (!rect) return `M0 0 H${vw} V${vh} H0 Z`;
  const x = Math.max(0, rect.left - HOLE_PAD);
  const y = Math.max(0, rect.top - HOLE_PAD);
  const w = Math.min(vw, rect.right + HOLE_PAD) - x;
  const h = Math.min(vh, rect.bottom + HOLE_PAD) - y;
  if (w <= 0 || h <= 0) return `M0 0 H${vw} V${vh} H0 Z`;
  return `M0 0 H${vw} V${vh} H0 Z ${roundedRectPath(x, y, w, h, HOLE_RADIUS)}`;
}

/** Позиция тултипа рядом с целью; при нехватке места — флип стороны (max 2 раза). */
function fit(rect: DOMRect, place: TourPosition, tipW: number, tipH: number, vw: number, vh: number, depth: number): Pos {
  let top = 0;
  let left = 0;
  switch (place) {
    case 'top':
      top = rect.top - tipH - GAP;
      left = rect.left + rect.width / 2 - tipW / 2;
      break;
    case 'bottom':
      top = rect.bottom + GAP;
      left = rect.left + rect.width / 2 - tipW / 2;
      break;
    case 'left':
      top = rect.top + rect.height / 2 - tipH / 2;
      left = rect.left - tipW - GAP;
      break;
    case 'right':
      top = rect.top + rect.height / 2 - tipH / 2;
      left = rect.right + GAP;
      break;
  }
  const horizontal = place === 'left' || place === 'right';
  const vertical = place === 'top' || place === 'bottom';
  if (depth < 2) {
    if (horizontal && (left < EDGE || left + tipW > vw - EDGE)) return fit(rect, 'bottom', tipW, tipH, vw, vh, depth + 1);
    if (vertical && top < EDGE) return fit(rect, 'bottom', tipW, tipH, vw, vh, depth + 1);
    if (vertical && top + tipH > vh - EDGE) return fit(rect, 'top', tipW, tipH, vw, vh, depth + 1);
  }
  return {
    top: Math.min(Math.max(EDGE, top), Math.max(EDGE, vh - tipH - EDGE)),
    left: Math.min(Math.max(EDGE, left), Math.max(EDGE, vw - tipW - EDGE)),
    place,
  };
}

function computePos(rect: DOMRect | null, place: TourPosition | undefined, tipW: number, tipH: number): Pos {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!rect) {
    return { top: Math.max(EDGE, (vh - tipH) / 2), left: Math.max(EDGE, (vw - tipW) / 2), place: null };
  }
  return fit(rect, place ?? 'bottom', tipW, tipH, vw, vh, 0);
}

/** Направление анимации появления: сдвиг от цели. */
function slideVars(place: TourPosition | null): CSSProperties {
  switch (place) {
    case 'top':
      return { ['--tour-from-y' as string]: '12px' };
    case 'bottom':
      return { ['--tour-from-y' as string]: '-12px' };
    case 'left':
      return { ['--tour-from-x' as string]: '12px' };
    case 'right':
      return { ['--tour-from-x' as string]: '-12px' };
    default:
      return {};
  }
}

/** Сторона стрелки тултипа (смотрит на цель). */
function arrowSide(place: TourPosition): 'top' | 'right' | 'bottom' | 'left' {
  switch (place) {
    case 'top':
      return 'bottom';
    case 'bottom':
      return 'top';
    case 'left':
      return 'right';
    case 'right':
      return 'left';
  }
}

/** Текущий прямоугольник целевого элемента (с пересчётом при ресайзе/скролле). */
function useTargetRect(selector: string | null, stepKey: number): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    if (!selector) {
      setRect(null);
      return;
    }
    let alive = true;
    let raf = 0;
    const update = () => {
      if (!alive) return;
      const el = document.querySelector(selector);
      setRect(el ? el.getBoundingClientRect() : null);
    };
    // цель может появиться после onShow (переключение вкладки/выделение) — чуть подождём
    raf = requestAnimationFrame(update);
    const t = setTimeout(update, 80);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      clearTimeout(t);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [selector, stepKey]);
  return rect;
}

export function OnboardingTour() {
  const tourOpen = useUi((s) => s.tourOpen);
  const skipTour = useUi((s) => s.skipTour);
  const finishTour = useUi((s) => s.finishTour);
  const paused = useTourPaused();
  const t = useT();
  const [stepIndex, setStepIndex] = useState(0);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<Pos | null>(null);

  const step = TOUR_STEPS[Math.min(stepIndex, TOUR_STEPS.length - 1)];
  const rect = useTargetRect(tourOpen && !paused ? step.target : null, stepIndex);
  const total = TOUR_STEPS.length;

  // при открытии тур всегда начинается с приветствия
  useEffect(() => {
    if (tourOpen) setStepIndex(0);
  }, [tourOpen]);

  // подготовка сцены к шагу (выделение панели, переключение вкладок)
  useEffect(() => {
    step.onShow?.();
    // onShow зависит только от шага
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepIndex]);

  // измерение тултипа и позиционирование после рендера
  useLayoutEffect(() => {
    const el = tooltipRef.current;
    if (!el) {
      setPos(null);
      return;
    }
    setPos(computePos(rect, step.position, el.offsetWidth, el.offsetHeight));
  }, [rect, step, tourOpen, paused]);

  // дропдауны (меню «Файл») поверх скрима во время тура
  useEffect(() => {
    if (!tourOpen || paused) return;
    document.body.classList.add('tour-active');
    return () => document.body.classList.remove('tour-active');
  }, [tourOpen, paused]);

  if (!tourOpen || paused) return null;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const stepNo = stepIndex + 1;
  const last = stepNo >= total;
  const next = () => (last ? finishTour() : setStepIndex(stepIndex + 1));
  const back = () => setStepIndex(Math.max(0, stepIndex - 1));

  return (
    <>
      <svg className="tour-scrim" width={vw} height={vh} aria-hidden="true">
        <path d={holePath(rect, vw, vh)} fill="var(--scrim)" fillRule="evenodd" />
      </svg>
      <div
        ref={tooltipRef}
        className="tour-tooltip"
        role="dialog"
        aria-label={t(step.titleKey)}
        data-testid="tour-tooltip"
        style={pos ? { top: pos.top, left: pos.left, ...slideVars(pos.place) } : { visibility: 'hidden' }}
      >
        {pos?.place && <div className={`tour-arrow tour-arrow-${arrowSide(pos.place)}`} />}
        <div className="tour-progress-track">
          <div className="tour-progress-bar" style={{ width: `${(stepNo / total) * 100}%` }} data-testid="tour-progress" />
        </div>
        <h3>{t(step.titleKey)}</h3>
        <p>{t(step.descKey)}</p>
        <div className="tour-footer">
          <span className="tour-counter">{t('tour.progress', { n: stepNo, m: total })}</span>
          <div className="tour-actions">
            <button className="btn" data-testid="tour-skip" onClick={skipTour}>
              {t('tour.controls.skip')}
            </button>
            {stepIndex > 0 && (
              <button className="btn" data-testid="tour-back" onClick={back}>
                {t('tour.controls.back')}
              </button>
            )}
            <button className="btn primary" data-testid={last ? 'tour-finish' : 'tour-next'} onClick={next}>
              {last ? t('tour.controls.finish') : t('tour.controls.next')}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}