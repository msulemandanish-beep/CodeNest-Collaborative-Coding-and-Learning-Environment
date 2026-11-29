import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: { dedupe: ['monaco-editor', 'yjs'] },
  // Python and tutor execute in separate browser workers.
  worker: { format: 'es' },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:8787', ws: true, changeOrigin: false },
    },
  },
  build: { outDir: 'dist', chunkSizeWarningLimit: 1500 },
});
