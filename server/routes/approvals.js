import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx, audit, notify } from '../db.js';
import { parseBody, bad, conflict, forbidden, notFound, zId } from '../lib/http.js';
import { addDays } from '../lib/dates.js';
import { reviewableUserIds, requireRole } from '../middleware/auth.js';
import { LEAVE_SELECT } from './leaves.js';
import { balances } from '../services/leave.js';

const r = Router();
r.use(requireRole('manager', 'admin'));

const ph = (ids) => (ids.length ? ids.map(() => '?').join(',') : 'NULL');

r.get('/', (req, res) => {
  const ids = reviewableUserIds(req.user);
  const status = ['submitted', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'submitted';
  const leaveStatus = status === 'submitted' ? 'pending' : status;
  const timesheets = all(
    `SELECT w.*, u.name AS user_name, u.emp_code, u.designation, rv.name AS reviewer_name
     FROM timesheet_weeks w JOIN users u ON u.id = w.user_id LEFT JOIN users rv ON rv.id = w.reviewed_by
     WHERE w.user_id IN (${ph(ids)}) AND w.status = ?
     ORDER BY ${status === 'submitted' ? 'w.submitted_at ASC' : 'w.reviewed_at DESC'} LIMIT 200`,
    ...ids, status,
  );
  const leaves = all(
    `${LEAVE_SELECT} WHERE l.user_id IN (${ph(ids)}) AND l.status = ?
     ORDER BY ${status === 'submitted' ? 'l.applied_at ASC' : 'l.reviewed_at DESC'} LIMIT 200`,
    ...ids, leaveStatus,
  );
  res.json({ timesheets, leaves });
});

r.get('/counts', (req, res) => {
  const ids = reviewableUserIds(req.user);
  const t = get(`SELECT COUNT(*) AS n FROM timesheet_weeks WHERE status = 'submitted' AND user_id IN (${ph(ids)})`, ...ids).n;
  const l = get(`SELECT COUNT(*) AS n FROM leave_requests WHERE status = 'pending' AND user_id IN (${ph(ids)})`, ...ids).n;
  res.json({ timesheets: t, leaves: l, total: t + l });
});

function reviewableWeek(req) {
  const w = get('SELECT * FROM timesheet_weeks WHERE id = ?', Number(req.params.id));
  if (!w) throw notFound('Timesheet not found');
  if (!reviewableUserIds(req.user).includes(w.user_id)) throw forbidden('This timesheet is not in your team');
  return w;
}

r.get('/timesheets/:id', (req, res) => {
  const w = reviewableWeek(req);
  const end = addDays(w.week_start, 6);
  res.json({
    week: { ...w, ...get('SELECT name AS user_name, emp_code FROM users WHERE id = ?', w.user_id) },
    entries: all(
      `SELECT e.*, p.code AS project_code, p.name AS project_name FROM time_entries e
       JOIN projects p ON p.id = e.project_id WHERE e.user_id = ? AND e.date BETWEEN ? AND ? ORDER BY e.date, e.id`,
      w.user_id, w.week_start, end,
    ),
    leaves: all(
      `SELECT l.start_date, l.end_date, l.half_day, t.name FROM leave_requests l JOIN leave_types t ON t.id = l.leave_type_id
       WHERE l.user_id = ? AND l.status = 'approved' AND l.start_date <= ? AND l.end_date >= ?`,
      w.user_id, end, w.week_start,
    ),
    holidays: all('SELECT * FROM holidays WHERE date BETWEEN ? AND ?', w.week_start, end),
  });
});

const decision = z
  .object({ action: z.enum(['approve', 'reject']), comment: z.string().trim().max(500).optional() })
  .refine((v) => v.action !== 'reject' || (v.comment && v.comment.length >= 3), {
    path: ['comment'],
    message: 'please tell the employee why it was rejected',
  });

function reviewWeek(user, w, action, comment) {
  if (w.status !== 'submitted') throw conflict(`This timesheet is already ${w.status}`);
  const status = action === 'approve' ? 'approved' : 'rejected';
  run(`UPDATE timesheet_weeks SET status=?, reviewed_by=?, reviewed_at=datetime('now'), review_comment=? WHERE id=?`,
    status, user.id, comment, w.id);
  notify(w.user_id, `Timesheet ${status}`,
    `Your timesheet for the week of ${w.week_start} was ${status} by ${user.name}${comment ? `: “${comment}”` : ''}`, '/timesheet');
  audit(user.id, `${action}_week`, 'timesheet', w.id);
}

r.post('/timesheets/:id', (req, res) => {
  const w = reviewableWeek(req);
  const v = parseBody(decision, req.body);
  reviewWeek(req.user, w, v.action, v.comment);
  res.json(get('SELECT * FROM timesheet_weeks WHERE id = ?', w.id));
});

function reviewLeave(user, l, action, comment) {
  if (l.status !== 'pending') throw conflict(`This request is already ${l.status}`);
  if (action === 'approve') {
    const type = get('SELECT * FROM leave_types WHERE id = ?', l.leave_type_id);
    if (!type.unlimited) {
      const b = balances(l.user_id, Number(l.start_date.slice(0, 4))).find((x) => x.leave_type_id === l.leave_type_id);
      // `available` already excludes this pending request, so compare against what's left after approved leave.
      if (b && b.allocated - b.used < l.days) throw bad(`Employee no longer has enough ${type.name} balance`);
    }
  }
  const status = action === 'approve' ? 'approved' : 'rejected';
  run(`UPDATE leave_requests SET status=?, reviewed_by=?, reviewed_at=datetime('now'), review_comment=? WHERE id=?`,
    status, user.id, comment, l.id);
  notify(l.user_id, `Leave ${status}`,
    `Your leave from ${l.start_date} to ${l.end_date} was ${status} by ${user.name}${comment ? `: “${comment}”` : ''}`, '/leave');
  audit(user.id, `${action}_leave`, 'leave', l.id);
}

r.post('/leaves/:id', (req, res) => {
  const l = get('SELECT * FROM leave_requests WHERE id = ?', Number(req.params.id));
  if (!l) throw notFound('Leave request not found');
  if (!reviewableUserIds(req.user).includes(l.user_id)) throw forbidden('This request is not in your team');
  const v = parseBody(decision, req.body);
  reviewLeave(req.user, l, v.action, v.comment);
  res.json(get(`${LEAVE_SELECT} WHERE l.id = ?`, l.id));
});

/** Approve many items at once. Rejections need a comment, so bulk is approve-only. */
r.post('/bulk-approve', (req, res) => {
  const v = parseBody(
    z.object({ timesheets: z.array(zId).default([]), leaves: z.array(zId).default([]) }),
    req.body,
  );
  const ids = reviewableUserIds(req.user);
  const results = { approved: 0, failed: [] };
  tx(() => {
    for (const id of v.timesheets) {
      const w = get('SELECT * FROM timesheet_weeks WHERE id = ?', id);
      try {
        if (!w || !ids.includes(w.user_id)) throw forbidden();
        reviewWeek(req.user, w, 'approve');
        results.approved++;
      } catch (e) {
        results.failed.push({ kind: 'timesheet', id, error: e.message });
      }
    }
    for (const id of v.leaves) {
      const l = get('SELECT * FROM leave_requests WHERE id = ?', id);
      try {
        if (!l || !ids.includes(l.user_id)) throw forbidden();
        reviewLeave(req.user, l, 'approve');
        results.approved++;
      } catch (e) {
        results.failed.push({ kind: 'leave', id, error: e.message });
      }
    }
  });
  res.json(results);
});

export default r;
