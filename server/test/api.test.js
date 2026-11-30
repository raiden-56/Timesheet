import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../db.js';
import { createApp } from '../app.js';
import { seed } from '../seed.js';
import { today, addDays, weekStart, isWeekend } from '../lib/dates.js';

let server;
let base;
const tokens = {};

async function call(method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, body: ct.includes('json') ? await res.json() : await res.text() };
}

before(async () => {
  openDb(':memory:');
  seed({ demo: true });
  server = createApp({ logging: false }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [k, email, pw] of [
    ['emp', 'employee@company.com', 'Employee@123'],
    ['mgr', 'manager@company.com', 'Manager@123'],
    ['admin', 'admin@company.com', 'Admin@123'],
    ['arjun', 'arjun@company.com', 'Employee@123'],
  ]) {
    const r = await call('POST', '/auth/login', { body: { email, password: pw } });
    assert.equal(r.status, 200, `login ${email}`);
    tokens[k] = r.body.token;
  }
});

after(() => server?.close());

test('rejects bad credentials and unauthenticated access', async () => {
  assert.equal((await call('POST', '/auth/login', { body: { email: 'employee@company.com', password: 'nope' } })).status, 401);
  assert.equal((await call('GET', '/dashboard')).status, 401);
  assert.equal((await call('GET', '/dashboard', { token: 'garbage' })).status, 401);
});

test('employee can log, edit and delete time for today', async () => {
  const t = today();
  const meta = (await call('GET', '/meta', { token: tokens.emp })).body;
  const r = await call('POST', '/timesheet/entries', {
    token: tokens.emp,
    body: { date: t, project_id: meta.projects[0].id, activity: 'Development', hours: 3.1, description: 'Test' },
  });
  assert.equal(r.status, 201);
  assert.equal(r.body.hours, 3, 'rounded to the quarter hour');
  const u = await call('PUT', `/timesheet/entries/${r.body.id}`, {
    token: tokens.emp,
    body: { date: t, project_id: meta.projects[0].id, activity: 'Testing / QA', start_time: '09:00', end_time: '11:30' },
  });
  assert.equal(u.status, 200);
  assert.equal(u.body.hours, 2.5, 'computed from start/end');
  assert.equal((await call('DELETE', `/timesheet/entries/${r.body.id}`, { token: tokens.emp })).status, 200);
});

test('validation: future dates, daily cap, end before start', async () => {
  const meta = (await call('GET', '/meta', { token: tokens.emp })).body;
  const pid = meta.projects[0].id;
  const future = await call('POST', '/timesheet/entries', { token: tokens.emp, body: { date: addDays(today(), 3), project_id: pid, activity: 'Development', hours: 2 } });
  assert.equal(future.status, 400);
  const cap = await call('POST', '/timesheet/entries', { token: tokens.emp, body: { date: today(), project_id: pid, activity: 'Development', hours: 17 } });
  assert.equal(cap.status, 400);
  const times = await call('POST', '/timesheet/entries', { token: tokens.emp, body: { date: today(), project_id: pid, activity: 'Development', start_time: '10:00', end_time: '09:00' } });
  assert.equal(times.status, 400);
});

test('submitted week is locked; employee cannot edit another user’s entry', async () => {
  const lastWeek = addDays(weekStart(today()), -7);
  const cal = (await call('GET', `/timesheet/week?start=${lastWeek}`, { token: tokens.emp })).body;
  assert.equal(cal.status.status, 'submitted');
  const e = cal.entries[0];
  const r = await call('DELETE', `/timesheet/entries/${e.id}`, { token: tokens.emp });
  assert.equal(r.status, 409);
  const other = await call('DELETE', `/timesheet/entries/${e.id}`, { token: tokens.arjun });
  assert.equal(other.status, 403);
});

test('submit → manager approves; employees cannot approve', async () => {
  // Arjun has not submitted last week in the demo data.
  const lastWeek = addDays(weekStart(today()), -7);
  const sub = await call('POST', '/timesheet/submit', { token: tokens.arjun, body: { weekStart: lastWeek } });
  assert.equal(sub.status, 200);
  assert.equal(sub.body.status, 'submitted');
  assert.equal((await call('POST', '/timesheet/submit', { token: tokens.arjun, body: { weekStart: lastWeek } })).status, 409);
  assert.equal((await call('POST', `/approvals/timesheets/${sub.body.id}`, { token: tokens.emp, body: { action: 'approve' } })).status, 403);
  const noReason = await call('POST', `/approvals/timesheets/${sub.body.id}`, { token: tokens.mgr, body: { action: 'reject' } });
  assert.equal(noReason.status, 400, 'rejection requires a comment');
  const ok = await call('POST', `/approvals/timesheets/${sub.body.id}`, { token: tokens.mgr, body: { action: 'approve', comment: 'Thanks' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, 'approved');
  const notes = (await call('GET', '/notifications', { token: tokens.arjun })).body;
  assert.ok(notes.items.some((n) => n.title === 'Timesheet approved'));
});

test('leave: working-day count, balance check, overlap, approve and cancel', async () => {
  const meta = (await call('GET', '/meta', { token: tokens.arjun })).body;
  const cl = meta.leaveTypes.find((t) => t.code === 'CL').id;
  // Find a Monday-Friday span 5 weeks out
  const mon = addDays(weekStart(today()), 35);
  const fri = addDays(mon, 4);
  const prev = await call('POST', '/leaves/preview', { token: tokens.arjun, body: { start_date: mon, end_date: addDays(mon, 6) } });
  assert.ok(prev.body.days <= 5, 'weekends excluded');

  const tooMany = await call('POST', '/leaves', { token: tokens.arjun, body: { leave_type_id: cl, start_date: mon, end_date: addDays(mon, 20), reason: 'Long trip' } });
  assert.equal(tooMany.status, 400, 'exceeds CL balance of 12');

  const ok = await call('POST', '/leaves', { token: tokens.arjun, body: { leave_type_id: cl, start_date: mon, end_date: fri, reason: 'Family trip' } });
  assert.equal(ok.status, 201);
  const overlap = await call('POST', '/leaves', { token: tokens.arjun, body: { leave_type_id: cl, start_date: fri, end_date: fri, reason: 'Again' } });
  assert.equal(overlap.status, 409);

  const appr = await call('POST', `/approvals/leaves/${ok.body.id}`, { token: tokens.mgr, body: { action: 'approve' } });
  assert.equal(appr.body.status, 'approved');
  const bal = (await call('GET', `/leaves/balance?year=${mon.slice(0, 4)}`, { token: tokens.arjun })).body.find((b) => b.code === 'CL');
  assert.equal(bal.used, ok.body.days);

  const cancel = await call('POST', `/leaves/${ok.body.id}/cancel`, { token: tokens.arjun });
  assert.equal(cancel.body.status, 'cancelled');
});

test('half-day leave counts as 0.5 and weekend-only leave is refused', async () => {
  const meta = (await call('GET', '/meta', { token: tokens.arjun })).body;
  const sl = meta.leaveTypes.find((t) => t.code === 'SL').id;
  let d = addDays(today(), 50);
  while (isWeekend(d)) d = addDays(d, 1);
  const half = await call('POST', '/leaves', { token: tokens.arjun, body: { leave_type_id: sl, start_date: d, end_date: d, half_day: 'first', reason: 'Doctor visit' } });
  assert.equal(half.status, 201);
  assert.equal(half.body.days, 0.5);
  let sat = addDays(today(), 60);
  while (!isWeekend(sat)) sat = addDays(sat, 1);
  const we = await call('POST', '/leaves', { token: tokens.arjun, body: { leave_type_id: sl, start_date: sat, end_date: sat, reason: 'Weekend' } });
  assert.equal(we.status, 400);
});

test('role guards on admin endpoints', async () => {
  assert.equal((await call('GET', '/admin/projects', { token: tokens.emp })).status, 403);
  assert.equal((await call('GET', '/admin/projects', { token: tokens.mgr })).status, 403);
  assert.equal((await call('POST', '/holidays', { token: tokens.mgr, body: { date: '2027-06-01', name: 'X' } })).status, 403);
  const team = await call('GET', '/admin/users', { token: tokens.mgr });
  assert.equal(team.status, 200);
  assert.ok(team.body.every((u) => u.manager_id !== null), 'manager sees only direct reports');
});

test('admin can create a user who can then sign in', async () => {
  const r = await call('POST', '/admin/users', {
    token: tokens.admin,
    body: { emp_code: 'EMP900', name: 'Test User', email: 'test.user@company.com', role: 'employee', manager_id: null },
  });
  assert.equal(r.status, 201);
  const login = await call('POST', '/auth/login', { body: { email: 'test.user@company.com', password: r.body.tempPassword } });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.must_change_password, 1);
  const dup = await call('POST', '/admin/users', {
    token: tokens.admin,
    body: { emp_code: 'EMP901', name: 'Dup', email: 'TEST.USER@company.com', role: 'employee' },
  });
  assert.equal(dup.status, 409);
});

test('reports: employees only see their own data; CSV export works', async () => {
  const from = addDays(today(), -30);
  const to = today();
  const mine = await call('GET', `/reports/summary?from=${from}&to=${to}&groupBy=user`, { token: tokens.emp });
  assert.equal(mine.body.rows.length, 1);
  const forbidden = await call('GET', `/reports/summary?from=${from}&to=${to}&userId=4`, { token: tokens.emp });
  assert.equal(forbidden.status, 403);
  const csv = await call('GET', `/reports/export.csv?from=${from}&to=${to}`, { token: tokens.mgr });
  assert.equal(csv.status, 200);
  assert.match(csv.body, /Date,Emp Code,Employee/);
});
