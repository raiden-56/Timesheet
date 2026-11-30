import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { z } from 'zod';
import { all, get, run, tx, audit, getSettings } from '../db.js';
import { parseBody, bad, conflict, notFound, zDate, zId } from '../lib/http.js';
import { requireRole, PUBLIC_USER_COLS } from '../middleware/auth.js';
import { strongPassword } from './auth.js';
import { balances } from '../services/leave.js';
import { today } from '../lib/dates.js';

const r = Router();

// ---------- Users (admin; managers may read their team) ----------

r.get('/users', requireRole('admin', 'manager'), (req, res) => {
  const where = req.user.role === 'admin' ? '1=1' : 'u.manager_id = ?';
  const params = req.user.role === 'admin' ? [] : [req.user.id];
  res.json(
    all(
      `SELECT ${PUBLIC_USER_COLS}, m.name AS manager_name FROM users u LEFT JOIN users m ON m.id = u.manager_id
       WHERE ${where} ORDER BY u.active DESC, u.name`,
      ...params,
    ),
  );
});

const userSchema = z.object({
  emp_code: z.string().trim().min(1, 'is required').max(20),
  name: z.string().trim().min(2, 'is required').max(80),
  email: z.string().trim().toLowerCase().email('enter a valid email'),
  role: z.enum(['employee', 'manager', 'admin']),
  manager_id: zId.nullable().optional(),
  department: z.string().trim().max(60).optional().nullable(),
  designation: z.string().trim().max(60).optional().nullable(),
  join_date: zDate.optional().nullable().or(z.literal('').transform(() => null)),
  active: z.boolean().optional(),
});

function assertUnique(v, id = 0) {
  if (get('SELECT id FROM users WHERE email = ? AND id != ?', v.email, id)) throw conflict('That email is already in use');
  if (get('SELECT id FROM users WHERE emp_code = ? AND id != ?', v.emp_code, id)) throw conflict('That employee code is already in use');
  if (v.manager_id) {
    if (v.manager_id === id) throw bad('A user can’t be their own manager');
    const m = get('SELECT role, active FROM users WHERE id = ?', v.manager_id);
    if (!m || !m.active) throw bad('Selected manager not found');
    if (m.role === 'employee') throw bad('The selected manager must have the Manager or Admin role');
  }
}

r.post('/users', requireRole('admin'), (req, res) => {
  const v = parseBody(userSchema.extend({ password: strongPassword.optional() }), req.body);
  assertUnique(v);
  const tempPassword = v.password || `Tt-${crypto.randomBytes(4).toString('hex')}1`;
  const { id } = run(
    `INSERT INTO users (emp_code, name, email, password_hash, role, manager_id, department, designation, join_date, must_change_password)
     VALUES (?,?,?,?,?,?,?,?,?,1)`,
    v.emp_code, v.name, v.email, bcrypt.hashSync(tempPassword, 10), v.role, v.manager_id, v.department, v.designation, v.join_date,
  );
  audit(req.user.id, 'create_user', 'user', id, { email: v.email, role: v.role });
  res.status(201).json({ user: get(`SELECT ${PUBLIC_USER_COLS} FROM users u WHERE u.id = ?`, id), tempPassword });
});

r.put('/users/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  if (!get('SELECT id FROM users WHERE id = ?', id)) throw notFound('User not found');
  const v = parseBody(userSchema, req.body);
  assertUnique(v, id);
  if (id === req.user.id && (v.role !== 'admin' || v.active === false)) {
    throw bad('You can’t remove your own admin access or deactivate yourself');
  }
  run(
    `UPDATE users SET emp_code=?, name=?, email=?, role=?, manager_id=?, department=?, designation=?, join_date=?, active=? WHERE id=?`,
    v.emp_code, v.name, v.email, v.role, v.manager_id, v.department, v.designation, v.join_date, v.active ?? true, id,
  );
  audit(req.user.id, 'update_user', 'user', id, { role: v.role, active: v.active });
  res.json(get(`SELECT ${PUBLIC_USER_COLS} FROM users u WHERE u.id = ?`, id));
});

r.post('/users/:id/reset-password', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  if (!get('SELECT id FROM users WHERE id = ?', id)) throw notFound('User not found');
  const tempPassword = `Tt-${crypto.randomBytes(4).toString('hex')}1`;
  run('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', bcrypt.hashSync(tempPassword, 10), id);
  audit(req.user.id, 'reset_password', 'user', id);
  res.json({ tempPassword });
});

r.get('/users/:id/balances', requireRole('admin'), (req, res) => {
  const year = /^\d{4}$/.test(req.query.year || '') ? Number(req.query.year) : Number(today().slice(0, 4));
  res.json(balances(Number(req.params.id), year));
});

r.put('/users/:id/balances', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const v = parseBody(
    z.object({
      year: z.coerce.number().int().min(2000).max(2100),
      allocations: z.array(z.object({ leave_type_id: zId, allocated: z.coerce.number().min(0).max(365) })),
    }),
    req.body,
  );
  tx(() => {
    for (const a of v.allocations) {
      run(
        `INSERT INTO leave_allocations (user_id, leave_type_id, year, allocated) VALUES (?,?,?,?)
         ON CONFLICT(user_id, leave_type_id, year) DO UPDATE SET allocated = excluded.allocated`,
        id, a.leave_type_id, v.year, a.allocated,
      );
    }
  });
  audit(req.user.id, 'set_balances', 'user', id, v);
  res.json(balances(id, v.year));
});

// ---------- Projects ----------

r.get('/projects', requireRole('admin'), (_req, res) => {
  res.json(
    all(`SELECT p.*, (SELECT COALESCE(SUM(hours),0) FROM time_entries e WHERE e.project_id = p.id) AS total_hours
         FROM projects p ORDER BY p.active DESC, p.code`),
  );
});

const projectSchema = z.object({
  code: z.string().trim().toUpperCase().min(2, 'is required').max(20).regex(/^[A-Z0-9-_]+$/, 'use letters, numbers, - or _'),
  name: z.string().trim().min(2, 'is required').max(100),
  client: z.string().trim().max(100).optional().nullable(),
  billable: z.boolean().default(true),
  active: z.boolean().default(true),
});

r.post('/projects', requireRole('admin'), (req, res) => {
  const v = parseBody(projectSchema, req.body);
  if (get('SELECT id FROM projects WHERE code = ?', v.code)) throw conflict('That project code already exists');
  const { id } = run('INSERT INTO projects (code, name, client, billable, active) VALUES (?,?,?,?,?)', v.code, v.name, v.client, v.billable, v.active);
  audit(req.user.id, 'create_project', 'project', id, v);
  res.status(201).json(get('SELECT * FROM projects WHERE id = ?', id));
});

r.put('/projects/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  if (!get('SELECT id FROM projects WHERE id = ?', id)) throw notFound('Project not found');
  const v = parseBody(projectSchema, req.body);
  if (get('SELECT id FROM projects WHERE code = ? AND id != ?', v.code, id)) throw conflict('That project code already exists');
  run('UPDATE projects SET code=?, name=?, client=?, billable=?, active=? WHERE id=?', v.code, v.name, v.client, v.billable, v.active, id);
  audit(req.user.id, 'update_project', 'project', id, v);
  res.json(get('SELECT * FROM projects WHERE id = ?', id));
});

// ---------- Leave types ----------

r.get('/leave-types', requireRole('admin'), (_req, res) => res.json(all('SELECT * FROM leave_types ORDER BY id')));

const leaveTypeSchema = z.object({
  code: z.string().trim().toUpperCase().min(1).max(10),
  name: z.string().trim().min(2).max(60),
  annual_quota: z.coerce.number().min(0).max(365),
  paid: z.boolean().default(true),
  unlimited: z.boolean().default(false),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a hex colour').default('#2563eb'),
  active: z.boolean().default(true),
});

r.post('/leave-types', requireRole('admin'), (req, res) => {
  const v = parseBody(leaveTypeSchema, req.body);
  if (get('SELECT id FROM leave_types WHERE code = ?', v.code)) throw conflict('That leave code already exists');
  const { id } = run('INSERT INTO leave_types (code, name, annual_quota, paid, unlimited, color, active) VALUES (?,?,?,?,?,?,?)',
    v.code, v.name, v.annual_quota, v.paid, v.unlimited, v.color, v.active);
  audit(req.user.id, 'create_leave_type', 'leave_type', id, v);
  res.status(201).json(get('SELECT * FROM leave_types WHERE id = ?', id));
});

r.put('/leave-types/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  if (!get('SELECT id FROM leave_types WHERE id = ?', id)) throw notFound('Leave type not found');
  const v = parseBody(leaveTypeSchema, req.body);
  if (get('SELECT id FROM leave_types WHERE code = ? AND id != ?', v.code, id)) throw conflict('That leave code already exists');
  run('UPDATE leave_types SET code=?, name=?, annual_quota=?, paid=?, unlimited=?, color=?, active=? WHERE id=?',
    v.code, v.name, v.annual_quota, v.paid, v.unlimited, v.color, v.active, id);
  audit(req.user.id, 'update_leave_type', 'leave_type', id, v);
  res.json(get('SELECT * FROM leave_types WHERE id = ?', id));
});

// ---------- Settings & audit ----------

r.get('/settings', requireRole('admin'), (_req, res) => res.json(getSettings()));

r.put('/settings', requireRole('admin'), (req, res) => {
  const v = parseBody(
    z.object({
      company_name: z.string().trim().min(1).max(80),
      daily_target_hours: z.coerce.number().min(1).max(24),
      max_daily_hours: z.coerce.number().min(1).max(24),
      allow_future_entries: z.boolean(),
      lock_after_days: z.coerce.number().int().min(0).max(365),
    }),
    req.body,
  );
  if (v.max_daily_hours < v.daily_target_hours) throw bad('Maximum daily hours must be at least the daily target');
  tx(() => {
    for (const [k, val] of Object.entries(v)) {
      run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, String(val));
    }
  });
  audit(req.user.id, 'update_settings', 'settings', null, v);
  res.json(getSettings());
});

r.get('/audit', requireRole('admin'), (_req, res) => {
  res.json(
    all(`SELECT a.*, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
         ORDER BY a.id DESC LIMIT 300`),
  );
});

export default r;
