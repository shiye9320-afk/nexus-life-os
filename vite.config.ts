import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  build: {
    target: 'es2022',
    sourcemap: false,
    // Capacitor WebView 均为现代 Chromium，无需注入 modulepreload polyfill
    modulePreload: { polyfill: false },
    rollupOptions: {
      output: {
        // 第三方依赖按库拆分：首屏只加载必需部分，其余页面按需拆包
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('react-router') || id.includes('@remix-run')) return 'vendor-router';
            if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/'))
              return 'vendor-react';
            if (id.includes('dexie')) return 'vendor-dexie';
            if (id.includes('@capacitor')) return 'vendor-capacitor';
            if (id.includes('lucide-react')) return 'vendor-icons';
          }
          return undefined;
        },
      },
    },
  },
});
