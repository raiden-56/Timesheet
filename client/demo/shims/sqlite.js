// Browser stand-in for `node:sqlite`'s DatabaseSync, backed by sql.js (SQLite compiled to WebAssembly).
let SQL = null;
let initialBytes = null;
export let currentDb = null;

export function setSqlModule(mod, bytes) {
  SQL = mod;
  initialBytes = bytes;
}

export class DatabaseSync {
  constructor() {
    if (!SQL) throw new Error('sql.js is not initialised');
    try {
      this.db = initialBytes ? new SQL.Database(initialBytes) : new SQL.Database();
    } catch {
      this.db = new SQL.Database();
    }
    initialBytes = null;
    currentDb = this;
  }

  exec(sql) {
    this.db.exec(sql);
  }

  prepare(sql) {
    const db = this.db;
    const rows = (params, limit) => {
      const stmt = db.prepare(sql);
      try {
        stmt.bind(params);
        const out = [];
        while (stmt.step()) {
          out.push(stmt.getAsObject());
          if (out.length === limit) break;
        }
        return out;
      } finally {
        stmt.free();
      }
    };
    return {
      all: (...params) => rows(params),
      get: (...params) => rows(params, 1)[0],
      run: (...params) => {
        db.run(sql, params);
        const changes = db.getRowsModified();
        const lastInsertRowid = db.exec('SELECT last_insert_rowid()')[0].values[0][0];
        return { changes, lastInsertRowid };
      },
    };
  }

  /** Serialise the database; sql.js resets connection pragmas on export, so restore them. */
  export() {
    const bytes = this.db.export();
    this.db.exec('PRAGMA foreign_keys = ON');
    return bytes;
  }
}

export default { DatabaseSync };
