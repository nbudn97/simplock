import { test, expect } from '@playwright/test';
import { collectConsoleErrors } from './helpers';

test('страница грузится: тулбар, каталог, canvas сцены, чистая консоль', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  await page.goto('/');

  await expect(page.getByText('SIMPLOCK')).toBeVisible();
  await expect(page.getByTestId('cat-add')).toBeVisible();
  await expect(page.getByTestId('tb-undo')).toBeVisible();

  // вьюпорт подгружается лениво (three.js чанк) — даём ему появиться
  await expect(page.locator('canvas')).toBeVisible({ timeout: 20_000 });

  await expect.poll(() => errors.length).toBe(0);
});

test('window.__scene доступен в dev-сборке (нужен E2E для проверки каскада)', async ({ page }) => {
  await page.goto('/');
  // zustand-хук — функция с .getState/.setState (typeof 'function', не 'object')
  const hasHook = await page.evaluate(
    () => typeof (window as unknown as { __scene?: { getState: unknown } }).__scene?.getState === 'function',
  );
  expect(hasHook).toBe(true);
});