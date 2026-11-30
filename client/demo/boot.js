// Loads the in-browser demo backend on first use. Nothing here ships in the normal build.
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { setSqlModule, currentDb } from './shims/sqlite.js';

const KEY = 'tt_demo_db_v1';
let ready = null;

function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(str) {
  const s = atob(str);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function save() {
  if (!currentDb) return;
  try {
    localStorage.setItem(KEY, toB64(currentDb.export()));
  } catch {
    /* storage full or blocked: the demo still works until the page is closed */
  }
}

export function ensure() {
  if (!ready) {
    ready = (async () => {
      // Server modules read `process`; give them a harmless one before they load.
      globalThis.process = globalThis.process || { argv: [], env: {} };
      const SQL = await initSqlJs({ locateFile: () => wasmUrl });
      let bytes = null;
      try {
        const saved = localStorage.getItem(KEY);
        if (saved) bytes = fromB64(saved);
      } catch {
        bytes = null;
      }
      setSqlModule(SQL, bytes);
      const server = await import('./server.js');
      if (server.init()) save();
      return server;
    })();
  }
  return ready;
}

/** Wipes this browser's demo data and starts again with fresh sample data. */
export function resetDemo() {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem('tt_token');
    for (const k of Object.keys(localStorage)) if (k.startsWith('tt_timer')) localStorage.removeItem(k);
  } catch {
    /* ignore */
  }
  window.location.href = import.meta.env.BASE_URL;
}
