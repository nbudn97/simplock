import { useEffect, useRef, useState } from 'react';
import { useUi } from '../store/uiStore';
import { useScene } from '../store/sceneStore';
import { useT } from '../i18n';
import type { LibraryItem } from '../store/uiStore';

export function LibraryModal() {
  const ui = useUi();
  const loadFromFile = useScene((s) => s.loadFromFile);
  const setMessage = useScene((s) => s.setMessage);
  const [name, setName] = useState('');
  const importRef = useRef<HTMLInputElement>(null);
  const t = useT();

  const refresh = async () => {
    ui.setLibraryLoading(true);
    try {
      const res = await fetch('/api/v1/library');
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as LibraryItem[];
      ui.setLibrary(data);
    } catch {
      ui.setLibrary([], t('lib.backendDown'));
    }
  };

  useEffect(() => {
    if (ui.libraryOpen) {
      ui.setLibraryLoading(true);
      refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui.libraryOpen]);

  if (!ui.libraryOpen) return null;

  const save = async () => {
    const s = useScene.getState();
    const trimmed = name.trim();
    if (!trimmed) {
      ui.setLibraryError(t('lib.enterName'));
      return;
    }
    if (!Object.keys(s.panels).length && !Object.keys(s.joints).length) {
      ui.setLibraryError(t('lib.sceneEmpty'));
      return;
    }
    ui.setLibraryLoading(true);
    ui.setLibraryError(null);
    try {
      const res = await fetch('/api/v1/library', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmed,
          description: '',
          panels: Object.values(s.panels),
          joints: Object.values(s.joints),
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setName('');
      await refresh();
    } catch {
      ui.setLibrary([], t('lib.saveFail'));
    }
  };

  /** вся библиотека одним JSON-файлом (бэкап / перенос) */
  const exportFile = async () => {
    try {
      const res = await fetch('/api/v1/library/export');
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'simplock-library.json';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      ui.setLibraryError(t('lib.exportFail'));
    }
  };

  /** импорт файла библиотеки: каждому изделию сервер выдаёт новый id */
  const importFile = async (file: File) => {
    ui.setLibraryError(null);
    let items: unknown;
    try {
      items = JSON.parse(await file.text());
    } catch {
      ui.setLibraryError(t('lib.notJson'));
      return;
    }
    // допускаем и «сырой» массив, и обёртку {items:[...]} из нашего экспорта
    const arr = Array.isArray(items) ? items : (items as { items?: unknown })?.items;
    if (!Array.isArray(arr)) {
      ui.setLibraryError(t('lib.expectArray'));
      return;
    }
    ui.setLibraryLoading(true);
    try {
      const res = await fetch('/api/v1/library/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: arr }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const out = (await res.json()) as { imported: number };
      await refresh();
      setMessage(out.imported > 0 ? t('lib.imported', { n: out.imported }) : t('lib.noItems'));
    } catch {
      ui.setLibrary([], t('lib.importFail'));
    }
  };

  const loadItem = (item: LibraryItem) => {
    ui.closeConfirm();
    loadFromFile({
      panels: item.panels as never,
      joints: item.joints as never,
    });
    useScene.getState().setMessage(t('lib.loaded', { name: item.name }));
  };

  const askLoad = (item: LibraryItem) => {
    ui.askConfirm(
      t('lib.loadTitle'),
      t('lib.loadText', { name: item.name }),
      () => loadItem(item),
      t('lib.loadLabel'),
    );
  };

  const askDelete = (item: LibraryItem) => {
    ui.askConfirm(
      t('lib.deleteTitle'),
      t('lib.deleteText', { name: item.name }),
      async () => {
        try {
          await fetch(`/api/v1/library/${item.id}`, { method: 'DELETE' });
          await refresh();
        } catch {
          ui.setLibrary([], t('lib.deleteFail'));
        }
      },
      t('modal.delete'),
    );
  };

  const fmtDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString(useUi.getState().lang === 'en' ? 'en-GB' : 'ru-RU', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => ui.setLibraryOpen(false)}>
      <div className="modal library-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{t('lib.title')}</h3>
          <button className="btn small" onClick={() => ui.setLibraryOpen(false)}>
            {t('modal.close')}
          </button>
        </div>

        <div className="field">
          <label>{t('lib.saveCurrent')}</label>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              type="text"
              value={name}
              placeholder={t('lib.namePlaceholder')}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') save();
              }}
            />
            <button className="btn primary" onClick={save} disabled={ui.libraryLoading}>
              {t('lib.save')}
            </button>
          </div>
        </div>

        {ui.libraryError && <p className="error">{ui.libraryError}</p>}
        {ui.libraryLoading && <p className="hint">{t('lib.loading')}</p>}

        <div className="divider" />
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
          <label style={{ margin: 0 }}>{t('lib.savedItems')}</label>
          <span style={{ flex: 1 }} />
          <button className="btn small" onClick={exportFile} title={t('lib.exportTitle')}>
            {t('lib.export')}
          </button>
          <button
            className="btn small"
            onClick={() => importRef.current?.click()}
            title={t('lib.importTitle')}
          >
            {t('lib.import')}
          </button>
          <input
            ref={importRef}
            type="file"
            accept="application/json"
            className="hidden-input"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importFile(f);
              e.target.value = '';
            }}
          />
        </div>
        {!ui.libraryLoading && ui.libraryItems.length === 0 && !ui.libraryError && (
          <p className="hint">{t('lib.empty')}</p>
        )}
        <div className="library-list">
          {ui.libraryItems.map((item) => (
            <div key={item.id} className="library-item">
              <div className="library-item-info">
                <strong>{item.name}</strong>
                <span className="hint">
                  {fmtDate(item.createdAt)} · {t('lib.panels', { n: Array.isArray(item.panels) ? item.panels.length : 0 })}
                  , {t('lib.joints', { n: Array.isArray(item.joints) ? item.joints.length : 0 })}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn small" onClick={() => askLoad(item)}>
                  {t('lib.load')}
                </button>
                <button className="btn small danger" onClick={() => askDelete(item)}>
                  {t('lib.delete')}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
