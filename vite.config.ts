import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import svgrPlugin from '@arco-plugins/vite-plugin-svgr';
import vitePluginForArco from '@arco-plugins/vite-react';
import setting from './src/settings.json';

// https://vitejs.dev/config/
export default defineConfig({
  // 静态资源走 /app-assets/：由后端 FastAPI 提供，可启用 gzip（nginx 的 /assets 不压缩）
  base: '/api/static/',
  resolve: {
    alias: [{ find: '@', replacement: '/src' }],
  },
  plugins: [
    react(),
    svgrPlugin({
      svgrOptions: {},
    }),
    vitePluginForArco({
      theme: '@arco-themes/react-arco-pro',
      modifyVars: {
        'arcoblue-6': setting.themeColor,
      },
    }),
  ],
  css: {
    preprocessorOptions: {
      less: {
        javascriptEnabled: true,
      },
    },
  },
  server: {
    watch: {
      // 编辑器/工具写入时产生的临时目录会让 chokidar 报 EBUSY 并崩溃
      ignored: ['**/.*tmpdir/**', '**/.*.tmp', '**/node_modules/**', '**/dist/**'],
    },
    proxy: {
      // 本地后端（FastAPI，默认 8789）
      '/api': {
        target: 'http://127.0.0.1:8789',
        changeOrigin: true,
      },
    },
  },
});
