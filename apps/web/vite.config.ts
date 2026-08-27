import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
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
