import { useState } from 'react';
import { useUi } from '../store/uiStore';
import { getLang, useT } from '../i18n';

export function RecoveryModal() {
  const ui = useUi();
  const t = useT();
  const r = ui.recovery;
  if (!r) return null;

  const saved = r.savedAt ? new Date(r.savedAt) : null;
  return (
    <div className="modal-backdrop" data-testid="recovery-modal">
      <div className="modal confirm-modal">
        <div className="modal-head">
          <h3>{t('recovery.title')}</h3>
        </div>
        <p className="hint" style={{ fontSize: 13.5, margin: '4px 0 14px' }}>
          {t('recovery.text')}
          {saved && !Number.isNaN(saved.getTime())
            ? ' ' + t('recovery.savedAt', { date: saved.toLocaleString() })
            : ''}
        </p>
        <div className="modal-actions">
          <button className="btn" data-testid="recovery-new" onClick={() => ui.dismissRecovery()}>
            {t('recovery.new')}
          </button>
          <button
            className="btn primary"
            data-testid="recovery-restore"
            onClick={() => ui.restoreRecovery()}
          >
            {t('recovery.restore')}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmModal() {
  const ui = useUi();
  const t = useT();
  if (!ui.confirm) return null;
  const { title, text, confirmLabel, onConfirm } = ui.confirm;
  return (
    <div className="modal-backdrop" data-testid="confirm-modal" onClick={() => ui.closeConfirm()}>
      <div className="modal confirm-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="btn small" onClick={() => ui.closeConfirm()}>
            {t('modal.cancel')}
          </button>
        </div>
        <p className="hint" style={{ fontSize: 13.5, margin: '4px 0 14px' }}>{text}</p>
        <div className="modal-actions">
          <button className="btn" onClick={() => ui.closeConfirm()}>
            {t('modal.cancel')}
          </button>
          <button
            className="btn danger"
            data-testid="confirm-ok"
            onClick={() => {
              ui.closeConfirm();
              onConfirm();
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function CutlistModal() {
  const ui = useUi();
  const t = useT();
  const [sheetIdx, setSheetIdx] = useState(0);
  if (!ui.cutlistOpen) return null;

  const svgs = ui.cutlistData?.svg ?? [];
  const activeIdx = Math.min(sheetIdx, Math.max(0, svgs.length - 1));

  const downloadDxf = async () => {
    if (!ui.cutlistPayload) return;
    try {
      const res = await fetch('/api/v1/cutlist?format=dxf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...ui.cutlistPayload, lang: getLang() }),
      });
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'simplock-cutlist.dxf';
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error('DXF:', e);
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => ui.setCutlistOpen(false)}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>
            {t('cutlist.title', {
              n: Math.max(1, ui.cutlistData?.totalSheets ?? 1),
              w: Math.round(ui.cutlistPayload?.sheet?.width ?? 2800),
              h: Math.round(ui.cutlistPayload?.sheet?.height ?? 2070),
            })}
          </h3>
          <button className="btn small" onClick={() => ui.setCutlistOpen(false)}>
            {t('modal.close')}
          </button>
        </div>
        {ui.cutlistLoading && (
          <div className="loading-row">
            <span className="spinner" /> {t('cutlist.loading')}
          </div>
        )}
        {ui.cutlistData?.error && <p className="error">{ui.cutlistData.error}</p>}
        {ui.cutlistData && !ui.cutlistData.error && (
          <>
            <p className="hint">
              {t('cutlist.summary', {
                sheets: ui.cutlistData.totalSheets,
                usage: Math.round(ui.cutlistData.usage * 100),
                waste: Math.round(ui.cutlistData.waste * 100),
              })}
            </p>
            <div className="modal-actions">
              <button className="btn primary" onClick={downloadDxf}>
                {t('cutlist.dxf')}
              </button>
            </div>
            {svgs.length > 1 && (
              <div className="sheet-tabs">
                {svgs.map((_, i) => (
                  <button
                    key={i}
                    className={i === activeIdx ? 'btn small on' : 'btn small'}
                    onClick={() => setSheetIdx(i)}
                  >
                    {t('cutlist.sheetTab', { n: i + 1 })}
                  </button>
                ))}
              </div>
            )}
            <div
              className="svg-wrap"
              dangerouslySetInnerHTML={{ __html: svgs[activeIdx] ?? '' }}
            />
          </>
        )}
      </div>
    </div>
  );
}

export function InstructionsModal() {
  const ui = useUi();
  const t = useT();
  if (!ui.instructionsOpen) return null;

  return (
    <div className="modal-backdrop" onClick={() => ui.setInstructionsOpen(false)}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{t('instructions.title')}</h3>
          <button className="btn small" onClick={() => ui.setInstructionsOpen(false)}>
            {t('modal.close')}
          </button>
        </div>
        {ui.instructionsLoading && (
          <div className="loading-row">
            <span className="spinner" /> {t('instructions.loading')}
          </div>
        )}
        <ol className="steps">
          {ui.instructionsText.map((txt, i) => (
            <li key={i}>{txt}</li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/** Список клавиш и жестов (открывается по «?», F1 или кнопке в тулбаре). */
const SHORTCUTS: [string, string][] = [
  ['Клик по панели / крепежу', 'выбрать объект (оранжевая подсветка)'],
  ['Перетаскивание', 'переместить; к торцу — примагнитить и поставить крепеж'],
  ['Del / Backspace', 'удалить выбранное (с подтверждением)'],
  ['R', 'повернуть панель на 90° вокруг Z (в режиме изделия — всё изделие)'],
  ['F', 'развернуть выбранный крепёж зеркально'],
  ['Ручки на выделенной панели', 'тянуть за угол/грань — изменить размер (противоположный угол неподвижен)'],
  ['Ctrl+D', 'дублировать выбранную панель'],
  ['Ctrl+Z', 'отменить'],
  ['Ctrl+Shift+Z / Ctrl+Y', 'повторить'],
  ['Esc', 'отменить перетаскивание, выйти из режима установки крепежа'],
  ['Изо / Сверху / Спереди / Сбоку', 'пресеты камеры над сценой'],
  ['? или F1', 'эта шпаргалка'],
];

const SHORTCUTS_EN: [string, string][] = [
  ['Click a panel / fastener', 'select the object (orange highlight)'],
  ['Drag', 'move; to an edge — magnet and place a fastener'],
  ['Del / Backspace', 'delete the selection (with confirmation)'],
  ['R', 'rotate the panel 90° around Z (in product mode — the whole product)'],
  ['F', 'flip the selected fastener'],
  ['Handles on the selected panel', 'drag a corner/edge — resize (the opposite corner stays fixed)'],
  ['Ctrl+D', 'duplicate the selected panel'],
  ['Ctrl+Z', 'undo'],
  ['Ctrl+Shift+Z / Ctrl+Y', 'redo'],
  ['Esc', 'cancel the drag, exit the fastener placement mode'],
  ['Iso / Top / Front / Side', 'camera presets above the scene'],
  ['? or F1', 'this cheat sheet'],
];

export function ShortcutsModal() {
  const ui = useUi();
  const t = useT();
  const lang = useUi((s) => s.lang);
  if (!ui.shortcutsOpen) return null;
  const list = lang === 'en' ? SHORTCUTS_EN : SHORTCUTS;
  return (
    <div className="modal-backdrop" data-testid="shortcuts-modal" onClick={() => ui.setShortcutsOpen(false)}>
      <div className="modal shortcuts-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{t('shortcuts.title')}</h3>
          <button className="btn small" onClick={() => ui.setShortcutsOpen(false)}>
            {t('modal.close')}
          </button>
        </div>
        <table className="shortcuts-table">
          <tbody>
            {list.map(([k, v]) => (
              <tr key={k}>
                <td className="key-cell">{k}</td>
                <td>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hint" style={{ marginTop: 10 }}>
          {t('shortcuts.hint')}
        </p>
        <div className="modal-actions" style={{ marginTop: 12 }}>
          <button
            className="btn primary"
            data-testid="shortcuts-tour"
            onClick={() => {
              ui.setShortcutsOpen(false);
              ui.startTour();
            }}
          >
            {t('tour.restart')}
          </button>
        </div>
      </div>
    </div>
  );
}
