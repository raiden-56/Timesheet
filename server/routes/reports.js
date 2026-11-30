import { Router } from 'express';
import { z } from 'zod';
import { all } from '../db.js';
import { parseBody, forbidden, zDate } from '../lib/http.js';
import { reviewableUserIds } from '../middleware/auth.js';

const r = Router();

const q = z
  .object({
    from: zDate,
    to: zDate,
    userId: z.coerce.number().int().positive().optional(),
    projectId: z.coerce.number().int().positive().optional(),
    groupBy: z.enum(['project', 'user', 'activity', 'date']).default('project'),
  })
  .refine((v) => v.to >= v.from, { path: ['to'], message: 'must be on or after the start date' });

function scope(req, userId) {
  const allowed = [req.user.id, ...reviewableUserIds(req.user)];
  if (userId) {
    if (!allowed.includes(userId)) throw forbidden('You can only report on yourself or your team');
    return [userId];
  }
  return allowed;
}

function filtered(req) {
  const v = parseBody(q, req.query);
  const ids = scope(req, v.userId);
  const where = [`e.date BETWEEN ? AND ?`, `e.user_id IN (${ids.map(() => '?').join(',')})`];
  const params = [v.from, v.to, ...ids];
  if (v.projectId) {
    where.push('e.project_id = ?');
    params.push(v.projectId);
  }
  return { v, where: where.join(' AND '), params };
}

const GROUPS = {
  project: { key: 'p.id', label: "p.code || ' — ' || p.name" },
  user: { key: 'u.id', label: "u.name || ' (' || u.emp_code || ')'" },
  activity: { key: 'e.activity', label: 'e.activity' },
  date: { key: 'e.date', label: 'e.date' },
};

r.get('/summary', (req, res) => {
  const { v, where, params } = filtered(req);
  const g = GROUPS[v.groupBy];
  const rows = all(
    `SELECT ${g.label} AS label, SUM(e.hours) AS hours,
       SUM(CASE WHEN p.billable = 1 THEN e.hours ELSE 0 END) AS billable,
       COUNT(DISTINCT e.user_id) AS people, COUNT(DISTINCT e.date) AS days
     FROM time_entries e JOIN projects p ON p.id = e.project_id JOIN users u ON u.id = e.user_id
     WHERE ${where} GROUP BY ${g.key} ORDER BY ${v.groupBy === 'date' ? 'e.date' : 'hours DESC'}`,
    ...params,
  );
  const total = rows.reduce((s, x) => s + x.hours, 0);
  const billable = rows.reduce((s, x) => s + x.billable, 0);
  res.json({ groupBy: v.groupBy, rows, total, billable });
});

const DETAIL_SQL = (where) => `SELECT e.date, u.emp_code, u.name AS employee, p.code AS project_code, p.name AS project,
  CASE WHEN p.billable = 1 THEN 'Yes' ELSE 'No' END AS billable, e.activity, e.start_time, e.end_time, e.hours, e.description,
  COALESCE(w.status, 'draft') AS status
  FROM time_entries e JOIN projects p ON p.id = e.project_id JOIN users u ON u.id = e.user_id
  LEFT JOIN timesheet_weeks w ON w.user_id = e.user_id
    AND w.week_start = date(e.date, '-' || ((CAST(strftime('%w', e.date) AS INTEGER) + 6) % 7) || ' days')
  WHERE ${where} ORDER BY e.date, u.name`;

r.get('/detail', (req, res) => {
  const { where, params } = filtered(req);
  res.json(all(`${DETAIL_SQL(where)} LIMIT 2000`, ...params));
});

function csvCell(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  // Neutralise spreadsheet formula injection and quote when needed.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

r.get('/export.csv', (req, res) => {
  const { v, where, params } = filtered(req);
  const rows = all(DETAIL_SQL(where), ...params);
  const header = ['Date', 'Emp Code', 'Employee', 'Project Code', 'Project', 'Billable', 'Activity', 'Start', 'End', 'Hours', 'Description', 'Status'];
  const lines = [header.join(',')];
  for (const x of rows) {
    lines.push([x.date, x.emp_code, x.employee, x.project_code, x.project, x.billable, x.activity, x.start_time, x.end_time, x.hours, x.description, x.status].map(csvCell).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="timesheet_${v.from}_to_${v.to}.csv"`);
  res.send('﻿' + lines.join('\r\n'));
});

export default r;
