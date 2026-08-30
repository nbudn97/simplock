import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // GitHub Pages публикует сайт по под-пути https://nbudn97.github.io/simplock/:
  // сборка для Pages идёт с VITE_BASE=/simplock/ (workflow pages.yml),
  // локальный dev/build — с базовым '/' по умолчанию
  base: (process.env.VITE_BASE as string | undefined) ?? '/',
  plugins: [react()],
  test: {
    // e2e/*.spec.ts — Playwright, не vitest
    exclude: ['**/node_modules/**', '**/dist/**', '**/e2e/**'],
  },
  build: {
    // сам three.js в minify ~780 кБ — чанк намеренный (ленивый, кэшируемый),
    // предупреждение о размере относится только к нему
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        // three.js/R3F — самый тяжёлый вендор: отдельный чанк грузится лениво
        // вместе с вьюпортом (React.lazy в App.tsx) и кэшируется независимо
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (/[\\/]node_modules[\\/](three|three-stdlib|@react-three)[\\/]/.test(id)) return 'three';
          return 'vendor';
        },
      },
    },
  },
  server: {
    port: 5174,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:8200',
        changeOrigin: true,
      },
    },
  },
});
