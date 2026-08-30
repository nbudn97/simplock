import { test, expect } from '@playwright/test';
import { sceneState, addPanelViaCatalog } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('undo/redo панели через тулбар', async ({ page }) => {
  await addPanelViaCatalog(page);
  expect((await sceneState(page)).panels.length).toBe(1);

  await page.getByTestId('tb-undo').click();
  await expect.poll(async () => (await sceneState(page)).panels.length).toBe(0);

  await page.getByTestId('tb-redo').click();
  await expect.poll(async () => (await sceneState(page)).panels.length).toBe(1);
});

test('горячие клавиши Ctrl+Z / Ctrl+Shift+Z', async ({ page }) => {
  await addPanelViaCatalog(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await sceneState(page)).panels.length).toBe(0);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(async () => (await sceneState(page)).panels.length).toBe(1);
});