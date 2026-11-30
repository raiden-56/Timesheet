import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');

// Load .env from the project root if present (Node >= 21.7 built-in).
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}

const isProd = process.env.NODE_ENV === 'production';

function resolveSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (isProd) {
    throw new Error('JWT_SECRET must be set in production. Copy .env.example to .env and set it.');
  }
  // Dev fallback: a stable per-machine secret stored next to the database.
  const dataDir = path.join(ROOT, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, '.dev-secret');
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(48).toString('hex'));
  return fs.readFileSync(file, 'utf8').trim();
}

export const config = {
  isProd,
  port: Number(process.env.PORT) || 4000,
  dbFile: process.env.DB_FILE
    ? path.resolve(ROOT, process.env.DB_FILE)
    : path.join(ROOT, 'data', 'timetrack.db'),
  jwtSecret: resolveSecret(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  clientDist: path.join(ROOT, 'dist'),
};
