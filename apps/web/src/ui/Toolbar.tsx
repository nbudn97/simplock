import { useRef, useState } from 'react';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { buildCutList } from '../engine/cost';
import { buildAssembly } from '../engine/assembly';
import { renderAssemblyFrames } from '../three/stepFrames';
import { exportScreenshot } from '../three/viewportState';
import { SHEET } from '../engine/constants';
import { getLang, stepText, useT } from '../i18n';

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
  const setCutlistPayload = useUi((s) => s.setCutlistPayload);
  const setInstructionsOpen = useUi((s) => s.setInstructionsOpen);
  const setInstructionsText = useUi((s) => s.setInstructionsText);
  const setInstructionsLoading = useUi((s) => s.setInstructionsLoading);
  const setSpecOpen = useUi((s) => s.setSpecOpen);
  const assemblyMode = useUi((s) => s.assemblyMode);
  const setAssemblyMode = useUi((s) => s.setAssemblyMode);
  const theme = useUi((s) => s.theme);
  const setTheme = useUi((s) => s.setTheme);
  const lang = useUi((s) => s.lang);
  const setLang = useUi((s) => s.setLang);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const t = useT();

  const generateCutlist = async () => {
    const cutPanels = buildCutList(Object.values(panels));
    if (!cutPanels.length) {
      setMessage(t('toolbar.cutlistEmpty'));
      return;
    }
    setCutlistLoading(true);
    setCutlistOpen(true);
    try {
      const payload = { sheet: SHEET, panels: cutPanels, lang: getLang() };
      setCutlistPayload(payload);
      const res = await fetch('/api/v1/cutlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      setCutlistData(data);
    } catch (e) {
      setCutlistData({
        totalSheets: 0,
        usage: 0,
        waste: 0,
        svg: [],
        sheets: [],
        error: t('toolbar.cutlistBackend'),
      });
    }
    setCutlistLoading(false);
  };

  const generateInstructions = async () => {
    const { steps } = buildAssembly(panels, joints);
    if (!steps.length) {
      setMessage(t('toolbar.noJoints'));
      return;
    }
    setInstructionsOpen(true);
    setInstructionsText(steps.map((s) => stepText(s.text, s.textKey, s.params)));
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
          steps: steps.map((s) => ({ ...s, text: stepText(s.text, s.textKey, s.params) })),
          frames,
          lang: getLang(),
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = getLang() === 'en' ? 'assembly-instructions.pdf' : 'инструкция-по-сборке.pdf';
      a.click();
      URL.revokeObjectURL(url);
      setMessage(t('toolbar.pdfOk'));
    } catch (e) {
      setMessage(t('toolbar.pdfFail'));
    }
    setInstructionsLoading(false);
  };

  return (
    <div className="toolbar">
      <span className="brand">
        <BrandMark />
        <span className="brand-text">
          <span className="brand-name">SIMPLOCK</span>
          <span className="brand-sub">{t('brand.sub')}</span>
        </span>
      </span>
      <div className="toolbar-actions">
        <button
          className="btn icon"
          data-testid="tb-undo"
          disabled={!canUndo}
          onClick={undo}
          title={t('toolbar.undo')}
        >
          ↩
        </button>
        <div className="history-wrap">
          <button
            className="btn caret"
            disabled={!canUndo}
            onClick={() => setHistoryOpen(!historyOpen)}
            title={t('toolbar.history')}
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
                  {t('toolbar.step', { n: pastDepth - depth + 1 })}
                </button>
              ))}
              {!pastDepth && <span className="hint">{t('toolbar.noHistory')}</span>}
            </div>
          )}
        </div>
        <button
          className="btn icon"
          data-testid="tb-redo"
          disabled={!canRedo}
          onClick={redo}
          title={t('toolbar.redo')}
        >
          ↪
        </button>

        <span className="toolbar-sep" />

        <button
          className={dimsVisible ? 'btn on' : 'btn'}
          onClick={() => setDimsVisible(!dimsVisible)}
          title={t('toolbar.dims')}
        >
          {t('toolbar.dimsBtn')}
        </button>
        <button
          className={slotsVisible ? 'btn on' : 'btn'}
          onClick={() => setSlotsVisible(!slotsVisible)}
          title={t('toolbar.slots')}
        >
          {t('toolbar.slotsBtn')}
        </button>
        <button className="btn icon" onClick={exportScreenshot} title={t('toolbar.screenshot')}>
          📷
        </button>

        <span className="toolbar-sep" />

        <button
          className="btn primary"
          data-testid="tb-cutlist"
          data-tour="export-menu"
          onClick={generateCutlist}
          title={t('toolbar.cutlist')}
        >
          {t('toolbar.cutlistBtn')}
        </button>
        <button
          className="btn primary"
          data-tour="export-menu"
          onClick={generateInstructions}
          title={t('toolbar.instructions')}
        >
          {t('toolbar.instructionsBtn')}
        </button>
        <button
          className="btn primary"
          data-tour="export-menu"
          onClick={() => {
            if (!Object.keys(panels).length) {
              setMessage(t('toolbar.specEmpty'));
              return;
            }
            setSpecOpen(true);
          }}
          title={t('toolbar.spec')}
        >
          {t('toolbar.specBtn')}
        </button>
        <button
          className={assemblyMode ? 'btn on' : 'btn'}
          onClick={() => setAssemblyMode(!assemblyMode)}
          disabled={!Object.keys(joints).length}
          title={t('toolbar.assembly')}
        >
          {t('toolbar.assemblyBtn')}
        </button>

        <span className="toolbar-sep" />

        <div className="history-wrap">
          <button
            className="btn"
            data-tour="library-button"
            onClick={() => setFileMenuOpen(!fileMenuOpen)}
          >
            {t('toolbar.file')} ▾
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
                {t('toolbar.save')}
              </button>
              <button
                className="history-item"
                onClick={() => {
                  fileRef.current?.click();
                  setFileMenuOpen(false);
                }}
              >
                {t('toolbar.load')}
              </button>
              <button
                className="history-item"
                onClick={() => {
                  setLibraryOpen(true);
                  setFileMenuOpen(false);
                }}
              >
                {t('toolbar.library')}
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
              .then((txt) => JSON.parse(txt))
              .then((data) => {
                loadFromFile(data);
                setMessage(t('toolbar.loaded'));
              })
              .catch(() => setMessage(t('toolbar.badFile')));
            e.target.value = '';
          }}
        />

        <span className="toolbar-sep" />

        <button
          className="btn icon"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          title={t('toolbar.theme')}
        >
          {theme === 'dark' ? '☀' : '🌙'}
        </button>
        <button
          className="btn icon"
          data-testid="tb-lang"
          onClick={() => setLang(lang === 'ru' ? 'en' : 'ru')}
          title={t('toolbar.lang')}
        >
          {lang === 'ru' ? 'EN' : 'RU'}
        </button>
        <button
          className="btn icon"
          onClick={() => useUi.getState().setShortcutsOpen(true)}
          title={t('toolbar.shortcuts')}
        >
          ?
        </button>
      </div>
    </div>
  );
}
