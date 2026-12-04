import { defineConfig } from 'vite';

// 燃气灶火焰仿真系统 —— 纯前端 Vite + TypeScript
export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5186,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 46028,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
});
