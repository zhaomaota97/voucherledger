import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import svgrPlugin from '@arco-plugins/vite-plugin-svgr';
import vitePluginForArco from '@arco-plugins/vite-react';
import setting from './src/settings.json';

// https://vitejs.dev/config/
export default defineConfig((config) => ({
  // 生产：静态资源走 /api/static/（由后端 gzip 输出）；
  // 开发：保持根路径，否则和 /api 代理冲突，dev 下接口会 404
  base: config.mode === 'production' ? '/api/static/' : '/',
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
}));
