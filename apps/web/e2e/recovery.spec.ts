import { test, expect } from '@playwright/test';
import { AUTOSAVE_KEY, sceneState, seedAutosave } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate((key) => localStorage.removeItem(key), AUTOSAVE_KEY);
  await page.reload();
});

test('при старте с автосейвом показывается окно восстановления', async ({ page }) => {
  await seedAutosave(page);
  await page.reload();
  await expect(page.getByTestId('recovery-modal')).toBeVisible();
});

test('«Восстановить» грузит сохранённую сцену и закрывает окно', async ({ page }) => {
  await seedAutosave(page);
  await page.reload();
  await page.getByTestId('recovery-restore').click();

  await expect.poll(async () => (await sceneState(page)).panels.length).toBe(1);
  await expect(page.getByTestId('recovery-modal')).toBeHidden();
  // автосейв продолжает работать: ключ может быть переписан снова (сцена не пуста)
});

test('«Начать новый» не грузит сцену и чистит автосейв', async ({ page }) => {
  await seedAutosave(page);
  await page.reload();
  await page.getByTestId('recovery-new').click();

  await expect(page.getByTestId('recovery-modal')).toBeHidden();
  expect((await sceneState(page)).panels.length).toBe(0);
  const key = await page.evaluate((k) => localStorage.getItem(k), AUTOSAVE_KEY);
  expect(key).toBeNull();
});

test('без автосейва окно восстановления не появляется', async ({ page }) => {
  await page.goto('/');
  await page.reload();
  await expect(page.getByTestId('recovery-modal')).toBeHidden();
});