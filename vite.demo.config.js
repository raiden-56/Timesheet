// Static demo build for GitHub Pages: the API runs in the browser (see client/demo).
// Build: npm run build:demo   Deploy: npm run deploy:pages
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const here = path.dirname(fileURLToPath(import.meta.url));
const shim = (f) => path.join(here, 'client/demo/shims', f);
const serverDir = path.join(here, 'server').replace(/\\/g, '/');

// server/config.js reads the file system and env; swap it for a browser config.
const serverConfigShim = {
  name: 'demo-server-config',
  enforce: 'pre',
  resolveId(source, importer) {
    if (!importer) return null;
    const from = importer.replace(/\\/g, '/');
    if (from.startsWith(serverDir) && /(^|\/)config\.js$/.test(source)) return shim('config.js');
    return null;
  },
};

// GitHub Pages serves 404.html for unknown paths, so deep links still load the app.
const pagesFiles = {
  name: 'pages-files',
  closeBundle() {
    const out = path.join(here, 'dist-demo');
    fs.copyFileSync(path.join(out, 'index.html'), path.join(out, '404.html'));
    fs.writeFileSync(path.join(out, '.nojekyll'), '');
  },
};

export default defineConfig({
  root: 'client',
  base: process.env.PAGES_BASE || '/Timesheet/',
  plugins: [serverConfigShim, react(), pagesFiles],
  resolve: {
    alias: {
      '@demo': path.join(here, 'client/demo/boot.js'),
      'node:sqlite': shim('sqlite.js'),
      'node:fs': shim('fs.js'),
      'node:path': shim('path.js'),
      'node:url': shim('url.js'),
      'node:crypto': shim('crypto.js'),
      express: shim('express.js'),
      'express-rate-limit': shim('rate-limit.js'),
      jsonwebtoken: shim('jwt.js'),
    },
  },
  build: {
    outDir: '../dist-demo',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
  },
});
