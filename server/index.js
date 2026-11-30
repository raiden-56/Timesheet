import { config } from './config.js';
import { openDb, get } from './db.js';
import { createApp } from './app.js';
import { seed } from './seed.js';

openDb();
if (!get('SELECT id FROM users LIMIT 1')) {
  // Demo data by default in development; a clean database with one admin in production.
  const demo = process.env.SEED_DEMO ? process.env.SEED_DEMO === 'true' : !config.isProd;
  console.log(`Empty database detected — ${demo ? 'loading demo data' : 'creating the first administrator'}…`);
  seed({ demo });
}

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`TimeTrack API listening on http://localhost:${config.port} (${config.isProd ? 'production' : 'development'})`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
