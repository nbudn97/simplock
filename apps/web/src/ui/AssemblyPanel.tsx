import { useEffect, useMemo } from 'react';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { buildAssembly } from '../engine/assembly';
import { setAssemblyHighlight } from '../three/assemblyHighlight';
import { stepText, useT } from '../i18n';

/**
 * Панель режима «Сборка»: шаги из buildAssembly (ярусы полок, группы стенок,
 * стыковки), навигация ‹ ›, подсветка объектов текущего шага в 3D через
 * module-state (см. assemblyHighlight).
 */
export function AssemblyPanel() {
  const panels = useScene((s) => s.panels);
  const joints = useScene((s) => s.joints);
  const version = useScene((s) => s.version);
  const mode = useUi((s) => s.assemblyMode);
  const index = useUi((s) => s.assemblyIndex);
  const setMode = useUi((s) => s.setAssemblyMode);
  const setIndex = useUi((s) => s.setAssemblyIndex);
  const t = useT();

  const steps = useMemo(
    () => buildAssembly(panels, joints).steps,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version, panels, joints],
  );

  // подсветка шага живёт вне React — экзенсеры забирают её в useFrame
  useEffect(() => {
    if (!mode || !steps.length) {
      setAssemblyHighlight(null);
      return;
    }
    const i = Math.min(index, steps.length - 1);
    const step = steps[i];
    setAssemblyHighlight({ jointIds: step.newJoints, panelIds: step.newPanels, active: true });
    return () => setAssemblyHighlight(null);
  }, [mode, index, steps]);

  if (!mode) return null;

  const step = steps.length ? steps[Math.min(index, steps.length - 1)] : null;
  return (
    <div className="assembly-panel">
      <div className="assembly-head">
        <strong>{t('asm.title')}</strong>
        <span className="hint">{steps.length ? `${Math.min(index, steps.length - 1) + 1} / ${steps.length}` : '—'}</span>
        <span style={{ flex: 1 }} />
        <button
          className="btn small"
          disabled={!step || index <= 0}
          onClick={() => setIndex(index - 1)}
          title={t('asm.prev')}
        >
          ‹
        </button>
        <button
          className="btn small"
          disabled={!step || index >= steps.length - 1}
          onClick={() => setIndex(index + 1)}
          title={t('asm.next')}
        >
          ›
        </button>
        <button className="btn small" onClick={() => setMode(false)} title={t('asm.exit')}>
          ✕
        </button>
      </div>
      {step ? (
        <p style={{ margin: '6px 0 0', fontSize: 13, lineHeight: 1.5 }}>
          {stepText(step.text, step.textKey, step.params)}
        </p>
      ) : (
        <p className="hint" style={{ margin: '6px 0 0' }}>
          {t('asm.noJoints')}
        </p>
      )}
    </div>
  );
}
