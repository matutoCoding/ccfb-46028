import { defineConfig } from 'vite';

// 相对路径构建,产物可直接放到任意静态目录/离线环境打开
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
  server: {
    port: 5173,
    host: '127.0.0.1',
  },
});
