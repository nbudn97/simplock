import { useEffect, useRef, useState } from 'react';
import { useUi } from '../store/uiStore';
import { useScene } from '../store/sceneStore';
import type { LibraryItem } from '../store/uiStore';

export function LibraryModal() {
  const ui = useUi();
  const loadFromFile = useScene((s) => s.loadFromFile);
  const setMessage = useScene((s) => s.setMessage);
  const [name, setName] = useState('');
  const importRef = useRef<HTMLInputElement>(null);

  const refresh = async () => {
    ui.setLibraryLoading(true);
    try {
      const res = await fetch('/api/v1/library');
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as LibraryItem[];
      ui.setLibrary(data);
    } catch {
      ui.setLibrary([], 'Бэкенд недоступен. Запустите FastAPI на порту 8200 — библиотека хранится на сервере.');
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
      ui.setLibraryError('Введите название изделия');
      return;
    }
    if (!Object.keys(s.panels).length && !Object.keys(s.joints).length) {
      ui.setLibraryError('Сцена пуста — нечего сохранять');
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
      ui.setLibrary([], 'Не удалось сохранить: бэкенд недоступен');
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
      ui.setLibraryError('Экспорт недоступен: бэкенд не отвечает');
    }
  };

  /** импорт файла библиотеки: каждому изделию сервер выдаёт новый id */
  const importFile = async (file: File) => {
    ui.setLibraryError(null);
    let items: unknown;
    try {
      items = JSON.parse(await file.text());
    } catch {
      ui.setLibraryError('Файл не читается как JSON');
      return;
    }
    // допускаем и «сырой» массив, и обёртку {items:[...]} из нашего экспорта
    const arr = Array.isArray(items) ? items : (items as { items?: unknown })?.items;
    if (!Array.isArray(arr)) {
      ui.setLibraryError('Ожидается массив изделий (файл экспорта библиотеки)');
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
      setMessage(out.imported > 0 ? `Импортировано изделий: ${out.imported}` : 'В файле нет изделий');
    } catch {
      ui.setLibrary([], 'Импорт недоступен: бэкенд не отвечает (порт 8200)');
    }
  };

  const loadItem = (item: LibraryItem) => {
    ui.closeConfirm();
    loadFromFile({
      panels: item.panels as never,
      joints: item.joints as never,
    });
    useScene.getState().setMessage(`Изделие «${item.name}» загружено из библиотеки`);
  };

  const askLoad = (item: LibraryItem) => {
    ui.askConfirm(
      'Загрузка из библиотеки',
      `Загрузить «${item.name}»? Текущая сцена будет заменена (можно отменить через Ctrl+Z).`,
      () => loadItem(item),
      'Загрузить',
    );
  };

  const askDelete = (item: LibraryItem) => {
    ui.askConfirm(
      'Удаление из библиотеки',
      `Удалить «${item.name}» из библиотеки? Это действие необратимо.`,
      async () => {
        try {
          await fetch(`/api/v1/library/${item.id}`, { method: 'DELETE' });
          await refresh();
        } catch {
          ui.setLibrary([], 'Не удалось удалить: бэкенд недоступен');
        }
      },
      'Удалить',
    );
  };

  const fmtDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString('ru-RU', {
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
          <h3>Библиотека изделий</h3>
          <button className="btn small" onClick={() => ui.setLibraryOpen(false)}>
            Закрыть
          </button>
        </div>

        <div className="field">
          <label>Сохранить текущее изделие</label>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              type="text"
              value={name}
              placeholder="Название (например, Стеллаж 3×3)"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') save();
              }}
            />
            <button className="btn primary" onClick={save} disabled={ui.libraryLoading}>
              Сохранить
            </button>
          </div>
        </div>

        {ui.libraryError && <p className="error">{ui.libraryError}</p>}
        {ui.libraryLoading && <p className="hint">Загрузка…</p>}

        <div className="divider" />
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
          <label style={{ margin: 0 }}>Сохранённые изделия</label>
          <span style={{ flex: 1 }} />
          <button className="btn small" onClick={exportFile} title="Скачать всю библиотеку JSON-файлом">
            Экспорт в файл
          </button>
          <button
            className="btn small"
            onClick={() => importRef.current?.click()}
            title="Добавить изделия из файла (каждому — новый id)"
          >
            Импорт из файла
          </button>
          <input
            ref={importRef}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importFile(f);
              e.target.value = '';
            }}
          />
        </div>
        {!ui.libraryLoading && ui.libraryItems.length === 0 && !ui.libraryError && (
          <p className="hint">Пока пусто. Создайте изделие и сохраните его в библиотеку.</p>
        )}
        <div className="library-list">
          {ui.libraryItems.map((item) => (
            <div key={item.id} className="library-item">
              <div className="library-item-info">
                <strong>{item.name}</strong>
                <span className="hint">
                  {fmtDate(item.createdAt)} · панелей: {Array.isArray(item.panels) ? item.panels.length : 0},
                  крепежей: {Array.isArray(item.joints) ? item.joints.length : 0}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn small" onClick={() => askLoad(item)}>
                  Загрузить
                </button>
                <button className="btn small danger" onClick={() => askDelete(item)}>
                  Удалить
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
