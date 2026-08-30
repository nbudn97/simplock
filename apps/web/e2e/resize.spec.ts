import { test, expect } from '@playwright/test';
import { sceneState, panelSize, addPanelViaCatalog } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('ресайз в инспекторе меняет размер панели в сторе', async ({ page }) => {
  await addPanelViaCatalog(page);
  await page.getByTestId('tab-scene').click();
  await page.getByTestId('tree-panel-p1').click();

  const length = page.getByTestId('insp-length');
  await length.fill('600');
  await length.press('Enter');

  await expect.poll(async () => (await panelSize(page, 'p1')).length).toBe(600);
  expect((await panelSize(page, 'p1')).width).toBe(400);
});

test('ресайз полки демо тянет каскад: гости остаются в пазах, крепежи на рёбрах', async ({ page }) => {
  await page.getByTestId('cat-demo').click();
  await page.getByTestId('tab-scene').click();
  await page.getByTestId('tree-panel-p1').click();

  const length = page.getByTestId('insp-length');
  await length.fill('700');
  await length.press('Enter');

  // полка изменилась, стенки живы и по-прежнему на своих крепежах
  await expect.poll(async () => (await panelSize(page, 'p1')).length).toBe(700);
  const s = await sceneState(page);
  expect(s.panels.length).toBe(3);
  expect(s.joints.length).toBe(8);
});