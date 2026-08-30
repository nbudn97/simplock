import { test, expect } from '@playwright/test';
import { addPanelViaCatalog } from './helpers';

test('раскладка без бэкенда: graceful error в модалке, а не краш', async ({ page }) => {
  await page.goto('/');
  await addPanelViaCatalog(page);

  // имитируем недоступный бэкенд детерминированно (даже если FastAPI запущен локально)
  await page.route('**/api/v1/cutlist', (route) => route.abort());

  await page.getByTestId('tb-cutlist').click();
  await expect(page.getByText(/Бэкенд недоступен/)).toBeVisible({ timeout: 15_000 });
});