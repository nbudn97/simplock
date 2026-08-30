import type { Page } from '@playwright/test';

export const AUTOSAVE_KEY = 'furniture-scene-v1';

interface SceneSummary {
  panels: string[];
  joints: string[];
}

/** Снимок состояния сцены через dev-хук window.__scene (только DEV-сборка). */
export function sceneState(page: Page): Promise<SceneSummary> {
  return page.evaluate(() => {
    const s = (window as unknown as { __scene?: { getState: () => { panels: Record<string, unknown>; joints: Record<string, unknown> } } }).__scene?.getState();
    return {
      panels: Object.keys(s?.panels ?? {}),
      joints: Object.keys(s?.joints ?? {}),
    };
  });
}

export function panelSize(page: Page, id: string): Promise<{ length: number; width: number }> {
  return page.evaluate((panelId) => {
    const s = (window as unknown as { __scene?: { getState: () => { panels: Record<string, { actual: { length: number; width: number } }> } } }).__scene?.getState();
    const p = s?.panels[panelId];
    return p ? { length: p.actual.length, width: p.actual.width } : { length: 0, width: 0 };
  }, id);
}

/** Сбор ошибок консоли страницы для спека (smoke): assert-empty в конце. */
export function collectConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

/** Добавить панель через каталог (дефолт 500×400) и дождаться её в сторе. */
export async function addPanelViaCatalog(page: Page) {
  await page.getByTestId('cat-add').click();
  await page.waitForFunction(() => Object.keys((window as unknown as { __scene?: { getState: () => { panels: Record<string, unknown> } } }).__scene?.getState().panels ?? {}).length >= 1);
}

/** Создать автосейв в localStorage через UI: панель + debounce 600 мс. */
export async function seedAutosave(page: Page) {
  await page.goto('/');
  await addPanelViaCatalog(page);
  await page.waitForFunction(
    (key) => localStorage.getItem(key) !== null,
    AUTOSAVE_KEY,
  );
  await page.waitForTimeout(700);
}