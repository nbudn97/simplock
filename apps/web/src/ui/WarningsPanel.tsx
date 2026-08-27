import { useMemo, useState } from 'react';
import { useScene } from '../store/sceneStore';
import { validateScene, type SceneIssue } from '../engine/validation';
import { issueText, useT } from '../i18n';

const LEVEL_STYLE: Record<SceneIssue['level'], { icon: string }> = {
  error: { icon: '✕' },
  warn: { icon: '!' },
};

export function WarningsPanel() {
  const panels = useScene((s) => s.panels);
  const joints = useScene((s) => s.joints);
  const version = useScene((s) => s.version);
  const select = useScene((s) => s.select);
  const [open, setOpen] = useState(true);
  const t = useT();

  const issues = useMemo(
    () => validateScene(panels, joints),
    // version — прокси «сцена изменилась» (панели/крепежи иммутабельно заменяются)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [panels, joints, version],
  );

  const errors = issues.filter((i) => i.level === 'error').length;
  const warns = issues.length - errors;

  return (
    <div className="panel warnings">
      <button className="warnings-head" onClick={() => setOpen(!open)}>
        <span>{t('warn.title')}</span>
        <span className="warnings-badges">
          {errors > 0 && <span className="badge badge-error">{errors}</span>}
          {warns > 0 && <span className="badge badge-warn">{warns}</span>}
          {issues.length === 0 && <span className="badge badge-ok">✓</span>}
        </span>
        <span className="warnings-chevron">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <ul className="warnings-list">
          {issues.length === 0 && <li className="hint">{t('warn.none')}</li>}
          {issues.map((iss, i) => {
            const st = LEVEL_STYLE[iss.level];
            return (
              <li key={`${iss.kind}:${iss.target.id}:${i}`}>
                <button
                  className={`issue issue-${iss.level}`}
                  onClick={() => select(iss.target)}
                  title={t('warn.select')}
                >
                  <span className={`issue-icon issue-icon-${iss.level}`}>{st.icon}</span>
                  <span>{issueText(iss.message, iss.messageKey, iss.params)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
