import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 本地开发 / 容器内均监听 0.0.0.0；构建产物为纯静态文件，由 nginx 或 vite preview 托管。
export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 8080,
    strictPort: true,
  },
  build: {
    target: 'ES2020',
    chunkSizeWarningLimit: 1200,
  },
});
