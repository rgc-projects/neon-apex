import { defineConfig } from 'vite';
import { rgcGameVitePlugin } from '@rgc/game-kit/vite';
import rgcConfig from './rgc.config';
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

export default defineConfig({
  base: './',
  plugins: [rgcGameVitePlugin(rgcConfig), {
    name: 'minify-prod-html',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').trim();
    },
  }, {
    name: 'release-module-audit',
    apply: 'build',
    enforce: 'post',
    writeBundle(_, bundle) {
      const chunks = Object.values(bundle).flatMap(item => item.type === 'chunk' ? [{
        file: item.fileName, entry: item.isEntry,
        hash: createHash('sha256').update(item.code).digest('hex'),
        modules: Object.keys(item.modules).map(id => id.replaceAll('\\', '/')),
      }] : []);
      if (chunks.some(chunk => chunk.modules.some(id => /\/src\/dev\//i.test(id)))) {
        this.error('Development module in production bundle');
      }
      // Never ship the audit manifest or its absolute build paths inside dist/.
      if (process.env.APEX_AUDIT_FILE) writeFileSync(process.env.APEX_AUDIT_FILE,
        JSON.stringify({ target: process.env.RGC_TARGET, chunks }));
    },
  }],
  server: {
    host: true,
    port: 5173,
    watch: {
      ignored: ['**/android/**'],
    },
  },
  esbuild: {
    legalComments: 'none',
    drop: ['debugger'],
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
