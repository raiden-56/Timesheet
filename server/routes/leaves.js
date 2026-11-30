import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, audit, notify } from '../db.js';
import { parseBody, bad, conflict, forbidden, notFound, zDate, zId } from '../lib/http.js';
import { today, addDays, monthRange } from '../lib/dates.js';
import { canView, approverIdsFor } from '../middleware/auth.js';
import { balances, leaveDays, overlappingLeave, workingDays } from '../services/leave.js';

const r = Router();

const LEAVE_SELECT = `SELECT l.*, t.code, t.name AS type_name, t.color, u.name AS user_name, u.emp_code,
  rv.name AS reviewer_name
  FROM leave_requests l
  JOIN leave_types t ON t.id = l.leave_type_id
  JOIN users u ON u.id = l.user_id
  LEFT JOIN users rv ON rv.id = l.reviewed_by`;

const yearOf = (q) => (/^\d{4}$/.test(q || '') ? Number(q) : Number(today().slice(0, 4)));

r.get('/mine', (req, res) => {
  const year = yearOf(req.query.year);
  res.json(all(`${LEAVE_SELECT} WHERE l.user_id = ? AND substr(l.start_date,1,4) = ? ORDER BY l.start_date DESC`, req.user.id, String(year)));
});

r.get('/balance', (req, res) => {
  const userId = req.query.userId ? Number(req.query.userId) : req.user.id;
  if (!canView(req.user, userId)) throw forbidden();
  res.json(balances(userId, yearOf(req.query.year)));
});

const rangeSchema = z
  .object({
    start_date: zDate,
    end_date: zDate,
    half_day: z.enum(['first', 'second']).nullable().optional(),
  })
  .refine((v) => v.end_date >= v.start_date, { path: ['end_date'], message: 'must be on or after the start date' })
  .refine((v) => !v.half_day || v.start_date === v.end_date, {
    path: ['half_day'],
    message: 'half day is only available for a single-day leave',
  })
  .refine((v) => v.start_date.slice(0, 4) === v.end_date.slice(0, 4), {
    path: ['end_date'],
    message: 'a leave request can’t span two calendar years; split it into two requests',
  });

r.post('/preview', (req, res) => {
  const v = parseBody(rangeSchema, req.body);
  const hols = all('SELECT date, name FROM holidays WHERE date BETWEEN ? AND ?', v.start_date, v.end_date);
  res.json({
    days: leaveDays(v.start_date, v.end_date, v.half_day),
    working_dates: workingDays(v.start_date, v.end_date),
    holidays: hols,
  });
});

r.post('/', (req, res) => {
  const v = parseBody(
    rangeSchema.and(z.object({ leave_type_id: zId, reason: z.string().trim().min(3, 'please give a short reason').max(500) })),
    req.body,
  );
  const type = get('SELECT * FROM leave_types WHERE id = ? AND active = 1', v.leave_type_id);
  if (!type) throw bad('Choose a valid leave type');
  if (v.start_date < addDays(today(), -30)) throw bad('Leave can be applied at most 30 days in the past');
  const days = leaveDays(v.start_date, v.end_date, v.half_day);
  if (!days) throw bad('The selected dates fall on weekends or holidays — no leave is needed');
  const clash = overlappingLeave(req.user.id, v.start_date, v.end_date);
  if (clash) throw conflict(`You already have leave from ${clash.start_date} to ${clash.end_date} that overlaps these dates`);
  if (!type.unlimited) {
    const bal = balances(req.user.id, Number(v.start_date.slice(0, 4))).find((b) => b.leave_type_id === type.id);
    if (bal && days > bal.available) {
      throw bad(`Not enough ${type.name} balance: ${days} day(s) requested, ${bal.available} available`);
    }
  }
  const { id } = run(
    `INSERT INTO leave_requests (user_id, leave_type_id, start_date, end_date, half_day, days, reason)
     VALUES (?,?,?,?,?,?,?)`,
    req.user.id, type.id, v.start_date, v.end_date, v.half_day, days, v.reason,
  );
  for (const a of approverIdsFor(req.user.id)) {
    notify(a, 'Leave request awaiting approval',
      `${req.user.name} requested ${days} day(s) of ${type.name} (${v.start_date} → ${v.end_date})`, '/approvals');
  }
  audit(req.user.id, 'apply_leave', 'leave', id, { days, type: type.code });
  res.status(201).json(get(`${LEAVE_SELECT} WHERE l.id = ?`, id));
});

r.post('/:id/cancel', (req, res) => {
  const l = get('SELECT * FROM leave_requests WHERE id = ?', Number(req.params.id));
  if (!l) throw notFound('Leave request not found');
  if (l.user_id !== req.user.id) throw forbidden('You can only cancel your own leave');
  if (l.status === 'pending' || (l.status === 'approved' && l.start_date > today())) {
    run("UPDATE leave_requests SET status = 'cancelled' WHERE id = ?", l.id);
    if (l.status === 'approved') {
      for (const a of approverIdsFor(req.user.id)) {
        notify(a, 'Approved leave cancelled', `${req.user.name} cancelled leave from ${l.start_date} to ${l.end_date}`, '/leave');
      }
    }
    audit(req.user.id, 'cancel_leave', 'leave', l.id);
    return res.json(get(`${LEAVE_SELECT} WHERE l.id = ?`, l.id));
  }
  throw conflict(l.status === 'approved' ? 'Leave that has already started can’t be cancelled' : `This request is already ${l.status}`);
});

/** Team availability: who is away in a given month. */
r.get('/team', (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : today().slice(0, 7);
  const { first, last } = monthRange(month);
  const u = req.user;
  let ids;
  if (u.role === 'admin') ids = all('SELECT id FROM users WHERE active = 1').map((x) => x.id);
  else if (u.role === 'manager') ids = [u.id, ...all('SELECT id FROM users WHERE manager_id = ? AND active = 1', u.id).map((x) => x.id)];
  else {
    const mgr = u.manager_id;
    ids = mgr
      ? [mgr, ...all('SELECT id FROM users WHERE manager_id = ? AND active = 1', mgr).map((x) => x.id)]
      : [u.id];
  }
  const ph = ids.map(() => '?').join(',');
  const members = all(`SELECT id, name, emp_code, designation FROM users WHERE id IN (${ph}) ORDER BY name`, ...ids);
  const leaves = all(
    `${LEAVE_SELECT} WHERE l.user_id IN (${ph}) AND l.status IN ('approved','pending')
     AND l.start_date <= ? AND l.end_date >= ? ORDER BY l.start_date`,
    ...ids, last, first,
  ).map((l) => (l.user_id === u.id || canView(u, l.user_id) ? l : { ...l, reason: undefined }));
  const holidays = all('SELECT * FROM holidays WHERE date BETWEEN ? AND ?', first, last);
  res.json({ month, members, leaves, holidays });
});

export { LEAVE_SELECT };
export default r;
