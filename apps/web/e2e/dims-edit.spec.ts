import { test, expect } from '@playwright/test';

test('редактирование габарита X через ЕСКД-размер: ввод → Enter → линии обновились', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('cat-demo').click();

  const label = page.getByTestId('dims-label-X');
  await expect(label).toBeVisible({ timeout: 20_000 });
  const text = (await label.textContent()) ?? '';
  const current = parseInt(text.replace(/\D+/g, ''), 10);
  expect(current).toBeGreaterThan(0);

  await label.click();
  const input = page.getByTestId('dims-input');
  await expect(input).toBeVisible();
  await input.fill(String(current + 200));
  await input.press('Enter');
  await expect(input).toBeHidden();

  await expect(page.getByTestId('dims-label-X')).toContainText(String(current + 200));
});

test('Esc отменяет редактирование габарита', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('cat-demo').click();

  const label = page.getByTestId('dims-label-X');
  await expect(label).toBeVisible({ timeout: 20_000 });
  const text = (await label.textContent()) ?? '';
  const current = parseInt(text.replace(/\D+/g, ''), 10);

  await label.click();
  const input = page.getByTestId('dims-input');
  await expect(input).toBeVisible();
  await input.fill(String(current + 999));
  await input.press('Escape');
  await expect(input).toBeHidden();
  await expect(page.getByTestId('dims-label-X')).toContainText(String(current));
});