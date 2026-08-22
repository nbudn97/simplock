import { useEffect, useState } from 'react';
import { useUi } from '../store/uiStore';
import { useScene } from '../store/sceneStore';
import type { LibraryItem } from '../store/uiStore';

export function LibraryModal() {
  const ui = useUi();
  const loadFromFile = useScene((s) => s.loadFromFile);
  const [name, setName] = useState('');

  const refresh = async () => {
    ui.setLibraryLoading(true);
    try {
      const res = await fetch('/api/v1/library');
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as LibraryItem[];
      ui.setLibrary(data);
    } catch {
      ui.setLibrary([], 'Бэкенд недоступен. Запустите FastAPI на порту 8000 — библиотека хранится на сервере.');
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
        <label>Сохранённые изделия</label>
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
