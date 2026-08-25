import { useRef, useState } from 'react';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { buildCutList } from '../engine/cost';
import { buildAssembly } from '../engine/assembly';
import { renderAssemblyFrames } from '../three/stepFrames';
import { exportScreenshot } from '../three/viewportState';
import { SHEET } from '../engine/constants';

/** Иконка бренда — переплетённая лента (из фирменного стиля Simple) */
function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={(size * 242) / 298}
      viewBox="0 0 298 242"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <defs>
        <linearGradient id="sm-acc" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FECC00" />
          <stop offset="1" stopColor="#EF7F1A" />
        </linearGradient>
        <linearGradient id="sm-vio" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#9089B0" />
          <stop offset="1" stopColor="#5F5D6B" />
        </linearGradient>
      </defs>
      {/* жёлто-оранжевое кольцо (нижний виток) */}
      <path
        fill="url(#sm-vio)"
        d="M207 158l-71 71c-5 5 -14 9 -24 10 -9 1 -20 -3 -29 -9l-73 -73c-5 -5 -7 -11 -7 -17 0 -6 2 -13 7 -17l14 -14 63 63c3 3 9 5 16 5 6 0 12 -1 16 -4l50 -50 9 -9c5 -5 13 -8 20 -8 6 0 13 2 17 7l12 13c5 5 7 12 7 18 0 6 -2 12 -7 17z"
      />
      {/* фиолетово-серое кольцо (верхний виток) */}
      <path
        fill="url(#sm-acc)"
        d="M91 84l71 -71c5 -5 14 -8 24 -10 9 -1 20 3 29 9l73 73c5 5 7 11 7 17 0 6 -2 12 -7 17l-14 14 -63 -63c-3 -3 -9 -5 -16 -5 -6 0 -12 1 -16 4l-50 50 -9 9c-5 5 -13 7 -20 7 -6 0 -13 -1 -17 -7l-12 -12c-5 -5 -7 -12 -7 -18 0 -6 2 -13 7 -18z"
      />
    </svg>
  );
}

export function Toolbar() {
  const panels = useScene((s) => s.panels);
  const joints = useScene((s) => s.joints);
  const saveToFile = useScene((s) => s.saveToFile);
  const loadFromFile = useScene((s) => s.loadFromFile);
  const setMessage = useScene((s) => s.setMessage);
  const undo = useScene((s) => s.undo);
  const redo = useScene((s) => s.redo);
  const canUndo = useScene((s) => s.past.length > 0);
  const canRedo = useScene((s) => s.future.length > 0);
  const pastDepth = useScene((s) => s.past.length);
  const [historyOpen, setHistoryOpen] = useState(false);
  const dimsVisible = useUi((s) => s.dimsVisible);
  const setDimsVisible = useUi((s) => s.setDimsVisible);
  const slotsVisible = useUi((s) => s.slotsVisible);
  const setSlotsVisible = useUi((s) => s.setSlotsVisible);
  const setLibraryOpen = useUi((s) => s.setLibraryOpen);
  const setCutlistLoading = useUi((s) => s.setCutlistLoading);
  const setCutlistOpen = useUi((s) => s.setCutlistOpen);
  const setCutlistData = useUi((s) => s.setCutlistData);
  const setInstructionsOpen = useUi((s) => s.setInstructionsOpen);
  const setInstructionsText = useUi((s) => s.setInstructionsText);
  const setInstructionsLoading = useUi((s) => s.setInstructionsLoading);
  const assemblyMode = useUi((s) => s.assemblyMode);
  const setAssemblyMode = useUi((s) => s.setAssemblyMode);
  const theme = useUi((s) => s.theme);
  const setTheme = useUi((s) => s.setTheme);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const generateCutlist = async () => {
    const cutPanels = buildCutList(Object.values(panels));
    if (!cutPanels.length) {
      setMessage('Сцена пуста — добавьте панели');
      return;
    }
    setCutlistLoading(true);
    setCutlistOpen(true);
    try {
      const res = await fetch('/api/v1/cutlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheet: SHEET, panels: cutPanels }),
      });
      const data = await res.json();
      setCutlistData(data);
    } catch (e) {
      setCutlistData({
        totalSheets: 0,
        usage: 0,
        waste: 0,
        svg: '',
        sheets: [],
        error: 'Бэкенд недоступен. Запустите FastAPI: uvicorn app.main:app (порт 8200)',
      });
    }
    setCutlistLoading(false);
  };

  const generateInstructions = async () => {
    const { steps } = buildAssembly(panels, joints);
    if (!steps.length) {
      setMessage('Нет соединений — нечего собирать');
      return;
    }
    setInstructionsOpen(true);
    setInstructionsText(steps.map((s) => s.text));
    setInstructionsLoading(true);

    // кадры реальных 3D-моделей (клиентский рендер, как в рабочем окне).
    // При сбое WebGL/моделей — запрос без кадров, бэкенд построит векторный вид.
    let frames: string[] | undefined;
    try {
      frames = await renderAssemblyFrames(panels, joints, steps);
    } catch (e) {
      console.error('renderAssemblyFrames:', e);
    }

    try {
      const res = await fetch('/api/v1/instructions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          panels: Object.values(panels),
          joints: Object.values(joints),
          steps,
          frames,
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'инструкция-по-сборке.pdf';
      a.click();
      URL.revokeObjectURL(url);
      setMessage('PDF-инструкция сформирована');
    } catch (e) {
      setMessage('PDF недоступен (бэкенд выключен) — показаны текстовые шаги');
    }
    setInstructionsLoading(false);
  };

  return (
    <div className="toolbar">
      <span className="brand">
        <BrandMark />
        <span className="brand-text">
          <span className="brand-name">SIMPLOCK</span>
          <span className="brand-sub">конструктор модульной мебели</span>
        </span>
      </span>
      <div className="toolbar-actions">
        <button className="btn icon" disabled={!canUndo} onClick={undo} title="Отменить (Ctrl+Z)">
          ↩
        </button>
        <div className="history-wrap">
          <button
            className="btn caret"
            disabled={!canUndo}
            onClick={() => setHistoryOpen(!historyOpen)}
            title="История изменений"
          >
            ▾
          </button>
          {historyOpen && (
            <div
              className="history-dropdown"
              onMouseLeave={() => setHistoryOpen(false)}
            >
              {Array.from({ length: pastDepth }, (_, i) => pastDepth - i).map((depth) => (
                <button
                  key={depth}
                  className="history-item"
                  onClick={() => {
                    for (let k = 0; k < depth; k++) useScene.getState().undo();
                    setHistoryOpen(false);
                  }}
                >
                  Шаг {pastDepth - depth + 1}
                </button>
              ))}
              {!pastDepth && <span className="hint">Нет действий</span>}
            </div>
          )}
        </div>
        <button className="btn icon" disabled={!canRedo} onClick={redo} title="Повторить (Ctrl+Shift+Z / Ctrl+Y)">
          ↪
        </button>

        <span className="toolbar-sep" />

        <button
          className={dimsVisible ? 'btn on' : 'btn'}
          onClick={() => setDimsVisible(!dimsVisible)}
          title="Показать/скрыть габаритные размеры (ЕСКД)"
        >
          Размеры
        </button>
        <button
          className={slotsVisible ? 'btn on' : 'btn'}
          onClick={() => setSlotsVisible(!slotsVisible)}
          title="Зелёные конусы — свободные пазы крепежей, тёмные — занятые"
        >
          Пазы
        </button>
        <button className="btn icon" onClick={exportScreenshot} title="Скриншот сцены → simplock-view.png">
          📷
        </button>

        <span className="toolbar-sep" />

        <button className="btn primary" onClick={generateCutlist} title="Сгенерировать раскладку">
          Раскладка
        </button>
        <button className="btn primary" onClick={generateInstructions} title="Инструкция по сборке">
          Инструкция PDF
        </button>
        <button
          className={assemblyMode ? 'btn on' : 'btn'}
          onClick={() => setAssemblyMode(!assemblyMode)}
          disabled={!Object.keys(joints).length}
          title="Пошаговая сборка: подсветка следующего узла прямо в сцене"
        >
          Сборка
        </button>

        <span className="toolbar-sep" />

        <div className="history-wrap">
          <button className="btn" onClick={() => setFileMenuOpen(!fileMenuOpen)}>
            Файл ▾
          </button>
          {fileMenuOpen && (
            <div className="history-dropdown" onMouseLeave={() => setFileMenuOpen(false)}>
              <button
                className="history-item"
                onClick={() => {
                  saveToFile();
                  setFileMenuOpen(false);
                }}
              >
                Сохранить
              </button>
              <button
                className="history-item"
                onClick={() => {
                  fileRef.current?.click();
                  setFileMenuOpen(false);
                }}
              >
                Загрузить…
              </button>
              <button
                className="history-item"
                onClick={() => {
                  setLibraryOpen(true);
                  setFileMenuOpen(false);
                }}
              >
                Библиотека изделий
              </button>
            </div>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          className="hidden-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            f.text()
              .then((t) => JSON.parse(t))
              .then((data) => {
                loadFromFile(data);
                setMessage('Проект загружен');
              })
              .catch(() => setMessage('Не удалось прочитать файл'));
            e.target.value = '';
          }}
        />

        <span className="toolbar-sep" />

        <button
          className="btn icon"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          title="Тёмная/светлая тема"
        >
          {theme === 'dark' ? '☀' : '🌙'}
        </button>
        <button
          className="btn icon"
          onClick={() => useUi.getState().setShortcutsOpen(true)}
          title="Горячие клавиши (? или F1)"
        >
          ?
        </button>
      </div>
    </div>
  );
}
