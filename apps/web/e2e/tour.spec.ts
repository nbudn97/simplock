import { test, expect } from '@playwright/test';

const TOUR_KEY = 'simplock-tour-seen-v1';

// Автостарт тура отключён под webdriver (navigator.webdriver === true) —
// этот спек включает его принудительно, чтобы проверить сам тур.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  });
});

test('тур: приветствие, навигация Далее/Назад, пропуск сохраняет флаг', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByTestId('tour-tooltip')).toBeVisible();
  await expect(page.getByTestId('tour-tooltip')).toContainText('Добро пожаловать в SIMPLOCK');

  // Далее → шаг 2 (демо-секция), счётчик шагов
  await page.getByTestId('tour-next').click();
  await expect(page.getByTestId('tour-tooltip')).toContainText('Шаг 2 из 10');
  await expect(page.getByTestId('tour-tooltip')).toContainText('Начните с готового примера');

  // Назад вернул на приветствие
  await page.getByTestId('tour-back').click();
  await expect(page.getByTestId('tour-tooltip')).toContainText('Шаг 1 из 10');

  // Пропустить — тур закрыт, флаг записан (автостарт больше не сработает)
  await page.getByTestId('tour-skip').click();
  await expect(page.getByTestId('tour-tooltip')).toHaveCount(0);
  await page.waitForFunction((key) => localStorage.getItem(key) === '1', TOUR_KEY);
});

test('тур: на шаге «Размеры» появляется панель, Esc пропускает тур', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('tour-tooltip')).toBeVisible();

  // до шага 4 (инспектор размеров)
  for (let i = 0; i < 3; i++) await page.getByTestId('tour-next').click();
  await expect(page.getByTestId('tour-tooltip')).toContainText('Шаг 4 из 10');

  // onShow добавил первую панель в пустую сцену
  await page.waitForFunction(
    () =>
      Object.keys(
        (window as unknown as { __scene?: { getState: () => { panels: Record<string, unknown> } } }).__scene?.getState().panels ?? {},
      ).length >= 1,
  );

  // Esc — пропустить тур
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tour-tooltip')).toHaveCount(0);
  await page.waitForFunction((key) => localStorage.getItem(key) === '1', TOUR_KEY);
});

test('тур: завершение до конца и повторный запуск из меню «?»', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('tour-tooltip')).toBeVisible();

  // пройти все 10 шагов
  for (let i = 0; i < 9; i++) {
    await page.getByTestId('tour-next').click();
  }
  await expect(page.getByTestId('tour-tooltip')).toContainText('Готовы творить');
  await page.getByTestId('tour-finish').click();
  await expect(page.getByTestId('tour-tooltip')).toHaveCount(0);
  await page.waitForFunction((key) => localStorage.getItem(key) === '1', TOUR_KEY);

  // повторный запуск: «?» → кнопка «Пройти тур заново» в шпаргалке
  await page.getByRole('button', { name: '?' }).click();
  await expect(page.getByTestId('shortcuts-modal')).toBeVisible();
  await page.getByTestId('shortcuts-tour').click();
  await expect(page.getByTestId('tour-tooltip')).toBeVisible();
  await expect(page.getByTestId('tour-tooltip')).toContainText('Шаг 1 из 10');
});

test('тур: кнопка «Пройти обучение» в меню пустой сцены', async ({ page }) => {
  await page.goto('/');
  // сначала пропускаем автостарт тура, чтобы добраться до карточки пустой сцены
  await page.getByTestId('tour-skip').click();
  await expect(page.getByTestId('tour-tooltip')).toHaveCount(0);

  // сцена пуста, карточка предлагает обучение
  await expect(page.getByTestId('empty-tour')).toBeVisible();
  await page.getByTestId('empty-tour').click();
  await expect(page.getByTestId('tour-tooltip')).toBeVisible();
  await expect(page.getByTestId('tour-tooltip')).toContainText('Шаг 1 из 10');

  // тур не меняет сцену — панели не добавились
  const panels = await page.evaluate(
    () => Object.keys((window as unknown as { __scene?: { getState: () => { panels: Record<string, unknown> } } }).__scene?.getState().panels ?? {}).length,
  );
  expect(panels).toBe(0);
});