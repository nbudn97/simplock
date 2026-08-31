import { defineConfig, devices } from '@playwright/test';

// E2E против dev-сервера (порт 5174, strictPort): dev-хуки window.__scene/__ui
// существуют только в DEV-сборке — по ним спеки читают состояние сцены.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  // SwiftShader-браузеры грузят CPU: >4 параллельных локально дают таймауты.
  // На CI — дефолт (половина ядер) + retries ниже.
  workers: process.env.CI ? undefined : 4,
  // тяжёлые WebGL-страницы под 4 параллельными браузерами на слабых машинах
  // выходят за дефолтные 30 с (наблюдали до 48 с) — даём запас
  timeout: 60_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:5174',
    trace: 'retain-on-failure',
    // софтверный WebGL: headless-браузер без GPU рендерит three.js через SwiftShader
    launchOptions: {
      args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5174',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});