import { test, expect } from '@playwright/test';
import { sceneState, addPanelViaCatalog } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('добавить панель: появляется в дереве и сторе', async ({ page }) => {
  await addPanelViaCatalog(page);
  await page.getByTestId('tab-scene').click();
  await expect(page.getByTestId('tree-panel-p1')).toBeVisible();
  expect((await sceneState(page)).panels).toEqual(['p1']);
});

test('демо-сцена: полка + две стенки и крепежи L/T', async ({ page }) => {
  await page.getByTestId('cat-demo').click();
  const s = await sceneState(page);
  expect(s.panels.length).toBe(3);
  // 4 L на полке (рёбра 1/3 × t 0.08/0.92) + 2 T на каждой стенке
  expect(s.joints.length).toBe(8);
});

test('очистить сцену: панели и крепежи удаляются', async ({ page }) => {
  await page.getByTestId('cat-demo').click();
  await page.getByTestId('cat-clear').click();
  const s = await sceneState(page);
  expect(s.panels.length).toBe(0);
  expect(s.joints.length).toBe(0);
});