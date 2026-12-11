import { defineConfig } from 'vite';
import { rgcGameVitePlugin } from '@rgc/game-kit/vite';
import rgcConfig from './rgc.config';

export default defineConfig({
  base: './',
  plugins: [rgcGameVitePlugin(rgcConfig)],
  server: {
    host: true,
    port: 5173,
    watch: {
      ignored: ['**/android/**'],
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
});
