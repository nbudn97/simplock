import { test, expect } from '@playwright/test';
import { sceneState, addPanelViaCatalog } from './helpers';

test('удаление панели с подтверждением', async ({ page }) => {
  await page.goto('/');
  await addPanelViaCatalog(page);
  await page.getByTestId('tab-scene').click();
  await page.getByTestId('tree-panel-p1').click();

  await page.getByTestId('insp-delete').click();
  await expect(page.getByTestId('confirm-ok')).toBeVisible();

  await page.getByTestId('confirm-ok').click();
  await expect.poll(async () => (await sceneState(page)).panels.length).toBe(0);
});

test('отмена удаления оставляет панель', async ({ page }) => {
  await page.goto('/');
  await addPanelViaCatalog(page);
  await page.getByTestId('tab-scene').click();
  await page.getByTestId('tree-panel-p1').click();

  await page.getByTestId('insp-delete').click();
  await page.locator('[data-testid="confirm-modal"] .modal-actions button').first().click();

  await expect(page.getByTestId('confirm-ok')).toBeHidden();
  expect((await sceneState(page)).panels.length).toBe(1);
});