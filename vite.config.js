import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiPort = process.env.PORT || 4000;

export default defineConfig({
  root: 'client',
  plugins: [react()],
  resolve: {
    // The in-browser demo backend is only bundled by vite.demo.config.js.
    alias: { '@demo': path.join(here, 'client/src/demo-stub.js') },
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 800,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': `http://localhost:${apiPort}`,
    },
  },
});
