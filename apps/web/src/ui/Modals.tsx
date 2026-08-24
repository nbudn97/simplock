import { useUi } from '../store/uiStore';

export function ConfirmModal() {
  const ui = useUi();
  if (!ui.confirm) return null;
  const { title, text, confirmLabel, onConfirm } = ui.confirm;
  return (
    <div className="modal-backdrop" onClick={() => ui.closeConfirm()}>
      <div className="modal confirm-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="btn small" onClick={() => ui.closeConfirm()}>
            Отмена
          </button>
        </div>
        <p className="hint" style={{ fontSize: 13.5, margin: '4px 0 14px' }}>{text}</p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn" onClick={() => ui.closeConfirm()}>
            Отмена
          </button>
          <button
            className="btn danger"
            style={{ marginTop: 0 }}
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
  if (!ui.cutlistOpen) return null;

  return (
    <div className="modal-backdrop" onClick={() => ui.setCutlistOpen(false)}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Карта кроя (лист 2800×2070)</h3>
          <button className="btn small" onClick={() => ui.setCutlistOpen(false)}>
            Закрыть
          </button>
        </div>
        {ui.cutlistLoading && (
          <div className="loading-row">
            <span className="spinner" /> Считаем раскладку…
          </div>
        )}
        {ui.cutlistData?.error && <p className="error">{ui.cutlistData.error}</p>}
        {ui.cutlistData && !ui.cutlistData.error && (
          <>
            <p className="hint">
              Листов: {ui.cutlistData.totalSheets}, заполнение:{' '}
              {Math.round(ui.cutlistData.usage * 100)}%, отходы:{' '}
              {Math.round(ui.cutlistData.waste * 100)}%
            </p>
            <div
              className="svg-wrap"
              dangerouslySetInnerHTML={{ __html: ui.cutlistData.svg }}
            />
          </>
        )}
      </div>
    </div>
  );
}

export function InstructionsModal() {
  const ui = useUi();
  if (!ui.instructionsOpen) return null;

  return (
    <div className="modal-backdrop" onClick={() => ui.setInstructionsOpen(false)}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Инструкция по сборке</h3>
          <button className="btn small" onClick={() => ui.setInstructionsOpen(false)}>
            Закрыть
          </button>
        </div>
        {ui.instructionsLoading && (
          <div className="loading-row">
            <span className="spinner" /> Формируем PDF…
          </div>
        )}
        <ol className="steps">
          {ui.instructionsText.map((t, i) => (
            <li key={i}>{t}</li>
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
  ['Ctrl+D', 'дублировать выбранную панель'],
  ['Ctrl+Z', 'отменить'],
  ['Ctrl+Shift+Z / Ctrl+Y', 'повторить'],
  ['Esc', 'отменить перетаскивание, выйти из режима установки крепежа'],
  ['Изо / Сверху / Спереди / Всё', 'пресеты камеры над сценой'],
  ['? или F1', 'эта шпаргалка'],
];

export function ShortcutsModal() {
  const ui = useUi();
  if (!ui.shortcutsOpen) return null;
  return (
    <div className="modal-backdrop" onClick={() => ui.setShortcutsOpen(false)}>
      <div className="modal shortcuts-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Горячие клавиши</h3>
          <button className="btn small" onClick={() => ui.setShortcutsOpen(false)}>
            Закрыть
          </button>
        </div>
        <table className="shortcuts-table">
          <tbody>
            {SHORTCUTS.map(([k, v]) => (
              <tr key={k}>
                <td className="key-cell">{k}</td>
                <td>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hint" style={{ marginTop: 10 }}>
          Клавиши не срабатывают при вводе в полях инспектора.
        </p>
      </div>
    </div>
  );
}
