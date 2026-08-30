import { test, expect } from '@playwright/test';

test('переключение языка RU ↔ EN меняет lang документа и текст кнопок', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await expect(page.getByTestId('cat-add')).toHaveText(/Добавить панель/);

  await page.getByTestId('tb-lang').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByTestId('cat-add')).toHaveText(/Add panel/);

  await page.getByTestId('tb-lang').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
});