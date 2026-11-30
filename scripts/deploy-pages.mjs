// Builds the browser-only demo and publishes it to the `gh-pages` branch of `origin`.
// Usage: npm run deploy:pages
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: 'inherit' });
const out = (cmd) => execSync(cmd, { cwd: root }).toString().trim();

run('npm run build:demo');

const remote = out('git remote get-url origin');
const commit = out('git rev-parse --short HEAD');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timetrack-pages-'));
fs.cpSync(path.join(root, 'dist-demo'), dir, { recursive: true });

run('git init -q -b gh-pages', dir);
run('git add -A', dir);
run(`git commit -q -m "Deploy demo from ${commit}"`, dir);
run(`git push -f "${remote}" gh-pages`, dir);
fs.rmSync(dir, { recursive: true, force: true });

const m = remote.match(/github\.com[/:]([^/]+)\/([^/.]+)/);
if (m) console.log(`\nPublished. Site: https://${m[1].toLowerCase()}.github.io/${m[2]}/`);
