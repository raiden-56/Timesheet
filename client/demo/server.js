// Runs TimeTrack's real API route modules inside the browser for the GitHub Pages demo.
import { openDb, get } from '../../server/db.js';
import { seed } from '../../server/seed.js';
import { HttpError } from '../../server/lib/http.js';
import { requireAuth } from '../../server/middleware/auth.js';
import authRoutes from '../../server/routes/auth.js';
import timesheetRoutes from '../../server/routes/timesheet.js';
import leaveRoutes from '../../server/routes/leaves.js';
import approvalRoutes from '../../server/routes/approvals.js';
import holidayRoutes from '../../server/routes/holidays.js';
import dashboardRoutes from '../../server/routes/dashboard.js';
import reportRoutes from '../../server/routes/reports.js';
import adminRoutes from '../../server/routes/admin.js';
import miscRoutes from '../../server/routes/misc.js';
import { dispatch, runChain } from './shims/express.js';

// Same mount points as server/app.js; `true` means sign-in required.
const MOUNTS = [
  ['/auth', authRoutes, false],
  ['/timesheet', timesheetRoutes, true],
  ['/leaves', leaveRoutes, true],
  ['/approvals', approvalRoutes, true],
  ['/holidays', holidayRoutes, true],
  ['/dashboard', dashboardRoutes, true],
  ['/reports', reportRoutes, true],
  ['/admin', adminRoutes, true],
  ['', miscRoutes, true],
];

/** Opens the database; seeds demo data when it is empty. Returns true if it seeded. */
export function init() {
  openDb(':memory:');
  if (!get('SELECT id FROM users LIMIT 1')) {
    seed({ demo: true });
    return true;
  }
  return false;
}

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    done: false,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(obj) {
      this.body = obj === undefined ? null : JSON.parse(JSON.stringify(obj));
      this.done = true;
      return this;
    },
    send(text) {
      this.body = text;
      this.done = true;
      return this;
    },
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
  };
}

/** Handles one API call: url is relative to /api, e.g. "/timesheet/calendar?month=2026-11". */
export function handle({ method, url, body, token }) {
  const u = new URL(url, 'http://demo.local');
  const path = u.pathname;
  const req = {
    method,
    path,
    query: Object.fromEntries(u.searchParams),
    body: body === undefined ? {} : JSON.parse(JSON.stringify(body)),
    headers: token ? { authorization: `Bearer ${token}` } : {},
    params: {},
  };
  const res = makeRes();
  try {
    if (path === '/health') return { status: 200, body: { status: 'ok', demo: true }, headers: {} };
    for (const [prefix, router, auth] of MOUNTS) {
      if (prefix && path !== prefix && !path.startsWith(`${prefix}/`)) continue;
      if (auth && !req.user && runChain([requireAuth], req, res) === 'done') break;
      const sub = prefix ? path.slice(prefix.length) || '/' : path;
      if (dispatch(router, method, sub, req, res)) break;
    }
    if (!res.done) throw new HttpError(404, 'API endpoint not found');
    return { status: res.statusCode, body: res.body, headers: res.headers };
  } catch (err) {
    if (err instanceof HttpError) return { status: err.status, body: { error: err.message, details: err.details }, headers: {} };
    if (String(err?.message).includes('UNIQUE constraint failed')) {
      return { status: 409, body: { error: 'A record with these details already exists' }, headers: {} };
    }
    console.error(err);
    return { status: 500, body: { error: 'Something went wrong in the demo. Try resetting the demo data.' }, headers: {} };
  }
}
