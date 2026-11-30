import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, tx, getSettings, audit, notify } from '../db.js';
import { parseBody, bad, conflict, forbidden, notFound, zDate, zTime, zId } from '../lib/http.js';
import { addDays, today, weekStart, monthRange, isWeekend, eachDay } from '../lib/dates.js';
import { canView, approverIdsFor } from '../middleware/auth.js';

const r = Router();

export const ACTIVITIES = [
  'Development',
  'Design',
  'Testing / QA',
  'Code Review',
  'Meetings',
  'Documentation',
  'Support',
  'Training',
  'Planning',
  'Administration',
  'Other',
];

const ENTRY_SELECT = `SELECT e.id, e.user_id, e.date, e.project_id, p.code AS project_code, p.name AS project_name,
  p.billable, e.activity, e.hours, e.start_time, e.end_time, e.description, e.updated_at
  FROM time_entries e JOIN projects p ON p.id = e.project_id`;

function targetUser(req) {
  const id = req.query.userId ? Number(req.query.userId) : req.user.id;
  if (!canView(req.user, id)) throw forbidden('You can only view your own or your team’s timesheets');
  return id;
}

function weekStatus(userId, ws) {
  return get('SELECT * FROM timesheet_weeks WHERE user_id = ? AND week_start = ?', userId, ws);
}

/** Throws if the user may not create or change entries on this date. */
function assertEditable(userId, date) {
  const s = getSettings();
  const t = today();
  if (!s.allow_future_entries && date > t) throw bad('You can’t log time for a future date');
  if (s.lock_after_days > 0 && date < addDays(t, -s.lock_after_days)) {
    throw bad(`Entries older than ${s.lock_after_days} days are locked. Ask your manager or admin.`);
  }
  const w = weekStatus(userId, weekStart(date));
  if (w && w.status !== 'rejected') {
    throw conflict(`This week is ${w.status}. Withdraw the submission to make changes.`);
  }
  const leave = get(
    `SELECT id FROM leave_requests WHERE user_id = ? AND status = 'approved' AND half_day IS NULL
     AND start_date <= ? AND end_date >= ?`,
    userId,
    date,
    date,
  );
  if (leave) throw bad('You are on approved full-day leave on this date');
}

function assertDailyCap(userId, date, hours, excludeId = 0) {
  const { max_daily_hours } = getSettings();
  const { total } = get(
    'SELECT COALESCE(SUM(hours),0) AS total FROM time_entries WHERE user_id = ? AND date = ? AND id != ?',
    userId,
    date,
    excludeId,
  );
  if (total + hours > max_daily_hours) {
    throw bad(`Total for ${date} would be ${round(total + hours)}h, above the daily limit of ${max_daily_hours}h`);
  }
}

const round = (n) => Math.round(n * 100) / 100;

function minutesBetween(a, b) {
  const [ah, am] = a.split(':').map(Number);
  const [bh, bm] = b.split(':').map(Number);
  return bh * 60 + bm - (ah * 60 + am);
}

const entrySchema = z
  .object({
    date: zDate,
    project_id: zId,
    activity: z.string().trim().min(1, 'is required').max(60),
    hours: z.coerce.number().positive('must be more than 0').max(24).optional(),
    start_time: zTime,
    end_time: zTime,
    description: z.string().trim().max(500).optional().nullable(),
  })
  .transform((v, ctx) => {
    if (v.start_time && v.end_time) {
      const mins = minutesBetween(v.start_time, v.end_time);
      if (mins <= 0) {
        ctx.addIssue({ code: 'custom', path: ['end_time'], message: 'must be after start time' });
        return z.NEVER;
      }
      v.hours = round(mins / 60);
    }
    if (!v.hours) {
      ctx.addIssue({ code: 'custom', path: ['hours'], message: 'enter hours or a start and end time' });
      return z.NEVER;
    }
    // Store in quarter-hour precision.
    v.hours = Math.round(v.hours * 4) / 4 || 0.25;
    return v;
  });

function assertProject(id) {
  const p = get('SELECT id, active FROM projects WHERE id = ?', id);
  if (!p) throw bad('Project not found');
  if (!p.active) throw bad('This project is closed for time entry');
}

// ---------- Calendar / reads ----------

r.get('/calendar', (req, res) => {
  const userId = targetUser(req);
  const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : today().slice(0, 7);
  const { first, last } = monthRange(month);
  const from = weekStart(first);
  const to = addDays(weekStart(last), 6);
  res.json({
    month,
    from,
    to,
    entries: all(`${ENTRY_SELECT} WHERE e.user_id = ? AND e.date BETWEEN ? AND ? ORDER BY e.date, e.id`, userId, from, to),
    holidays: all('SELECT * FROM holidays WHERE date BETWEEN ? AND ? ORDER BY date', from, to),
    leaves: all(
      `SELECT l.id, l.start_date, l.end_date, l.half_day, l.days, l.status, t.code, t.name, t.color
       FROM leave_requests l JOIN leave_types t ON t.id = l.leave_type_id
       WHERE l.user_id = ? AND l.status IN ('pending','approved') AND l.start_date <= ? AND l.end_date >= ?`,
      userId,
      to,
      from,
    ),
    weeks: all('SELECT * FROM timesheet_weeks WHERE user_id = ? AND week_start BETWEEN ? AND ?', userId, from, to),
  });
});

r.get('/week', (req, res) => {
  const userId = targetUser(req);
  const start = weekStart(parseBody(z.object({ start: zDate }), req.query).start);
  const end = addDays(start, 6);
  res.json({
    start,
    end,
    status: weekStatus(userId, start) || null,
    entries: all(`${ENTRY_SELECT} WHERE e.user_id = ? AND e.date BETWEEN ? AND ? ORDER BY e.date, e.id`, userId, start, end),
    holidays: all('SELECT * FROM holidays WHERE date BETWEEN ? AND ?', start, end),
  });
});

r.get('/history', (req, res) => {
  const userId = targetUser(req);
  res.json(
    all(
      `SELECT w.*, rv.name AS reviewer_name FROM timesheet_weeks w
       LEFT JOIN users rv ON rv.id = w.reviewed_by
       WHERE w.user_id = ? ORDER BY w.week_start DESC LIMIT 52`,
      userId,
    ),
  );
});

// ---------- Entries CRUD ----------

r.post('/entries', (req, res) => {
  const v = parseBody(entrySchema, req.body);
  assertProject(v.project_id);
  assertEditable(req.user.id, v.date);
  assertDailyCap(req.user.id, v.date, v.hours);
  const { id } = run(
    `INSERT INTO time_entries (user_id, date, project_id, activity, hours, start_time, end_time, description)
     VALUES (?,?,?,?,?,?,?,?)`,
    req.user.id, v.date, v.project_id, v.activity, v.hours, v.start_time, v.end_time, v.description,
  );
  res.status(201).json(get(`${ENTRY_SELECT} WHERE e.id = ?`, id));
});

function ownEntry(req) {
  const e = get('SELECT * FROM time_entries WHERE id = ?', Number(req.params.id));
  if (!e) throw notFound('Entry not found');
  if (e.user_id !== req.user.id) throw forbidden('You can only change your own entries');
  return e;
}

r.put('/entries/:id', (req, res) => {
  const e = ownEntry(req);
  const v = parseBody(entrySchema, req.body);
  assertProject(v.project_id);
  assertEditable(req.user.id, e.date);
  if (v.date !== e.date) assertEditable(req.user.id, v.date);
  assertDailyCap(req.user.id, v.date, v.hours, e.id);
  run(
    `UPDATE time_entries SET date=?, project_id=?, activity=?, hours=?, start_time=?, end_time=?, description=?,
     updated_at = datetime('now') WHERE id = ?`,
    v.date, v.project_id, v.activity, v.hours, v.start_time, v.end_time, v.description, e.id,
  );
  res.json(get(`${ENTRY_SELECT} WHERE e.id = ?`, e.id));
});

r.delete('/entries/:id', (req, res) => {
  const e = ownEntry(req);
  assertEditable(req.user.id, e.date);
  run('DELETE FROM time_entries WHERE id = ?', e.id);
  res.json({ ok: true });
});

/** Copy all entries from one day to another. */
r.post('/entries/copy-day', (req, res) => {
  const { from, to } = parseBody(z.object({ from: zDate, to: zDate }), req.body);
  if (from === to) throw bad('Pick a different day to copy to');
  const src = all('SELECT * FROM time_entries WHERE user_id = ? AND date = ?', req.user.id, from);
  if (!src.length) throw bad(`No entries on ${from} to copy`);
  assertEditable(req.user.id, to);
  assertDailyCap(req.user.id, to, src.reduce((s, e) => s + e.hours, 0));
  tx(() => {
    for (const e of src) {
      run(
        `INSERT INTO time_entries (user_id, date, project_id, activity, hours, start_time, end_time, description)
         VALUES (?,?,?,?,?,?,?,?)`,
        req.user.id, to, e.project_id, e.activity, e.hours, e.start_time, e.end_time, e.description,
      );
    }
  });
  res.json({ copied: src.length });
});

/** Copy last week's working-day entries into the given week, skipping days that can't take entries. */
r.post('/entries/copy-week', (req, res) => {
  const start = weekStart(parseBody(z.object({ weekStart: zDate }), req.body).weekStart);
  const prev = addDays(start, -7);
  const src = all('SELECT * FROM time_entries WHERE user_id = ? AND date BETWEEN ? AND ?', req.user.id, prev, addDays(prev, 6));
  if (!src.length) throw bad('Last week has no entries to copy');
  const hols = new Set(all('SELECT date FROM holidays WHERE date BETWEEN ? AND ?', start, addDays(start, 6)).map((h) => h.date));
  let copied = 0;
  const skipped = [];
  tx(() => {
    for (const day of eachDay(start, addDays(start, 6))) {
      const items = src.filter((e) => e.date === addDays(day, -7));
      if (!items.length) continue;
      const existing = get('SELECT COUNT(*) AS n FROM time_entries WHERE user_id = ? AND date = ?', req.user.id, day).n;
      if (existing || hols.has(day) || isWeekend(day)) {
        skipped.push(day);
        continue;
      }
      try {
        assertEditable(req.user.id, day);
      } catch {
        skipped.push(day);
        continue;
      }
      for (const e of items) {
        run(
          `INSERT INTO time_entries (user_id, date, project_id, activity, hours, start_time, end_time, description)
           VALUES (?,?,?,?,?,?,?,?)`,
          req.user.id, day, e.project_id, e.activity, e.hours, e.start_time, e.end_time, e.description,
        );
        copied++;
      }
    }
  });
  res.json({ copied, skipped });
});

// ---------- Submission workflow ----------

r.post('/submit', (req, res) => {
  const body = parseBody(z.object({ weekStart: zDate, note: z.string().trim().max(500).optional() }), req.body);
  const start = weekStart(body.weekStart);
  const end = addDays(start, 6);
  if (start > today()) throw bad('You can’t submit a week that hasn’t started yet');
  const { total, n } = get(
    'SELECT COALESCE(SUM(hours),0) AS total, COUNT(*) AS n FROM time_entries WHERE user_id = ? AND date BETWEEN ? AND ?',
    req.user.id,
    start,
    end,
  );
  if (!n) throw bad('Add at least one time entry before submitting this week');
  const existing = weekStatus(req.user.id, start);
  if (existing && existing.status !== 'rejected') throw conflict(`This week is already ${existing.status}`);
  if (existing) {
    run(
      `UPDATE timesheet_weeks SET status='submitted', total_hours=?, note=?, submitted_at=datetime('now'),
       reviewed_by=NULL, reviewed_at=NULL, review_comment=NULL WHERE id = ?`,
      total, body.note, existing.id,
    );
  } else {
    run('INSERT INTO timesheet_weeks (user_id, week_start, status, total_hours, note) VALUES (?,?,?,?,?)',
      req.user.id, start, 'submitted', total, body.note);
  }
  for (const a of approverIdsFor(req.user.id)) {
    notify(a, 'Timesheet awaiting approval', `${req.user.name} submitted ${round(total)}h for the week of ${start}`, '/approvals');
  }
  audit(req.user.id, 'submit_week', 'timesheet', null, { start, total });
  res.json(weekStatus(req.user.id, start));
});

r.post('/withdraw', (req, res) => {
  const start = weekStart(parseBody(z.object({ weekStart: zDate }), req.body).weekStart);
  const w = weekStatus(req.user.id, start);
  if (!w) throw notFound('This week has not been submitted');
  if (w.status !== 'submitted') throw conflict(`An ${w.status} week can’t be withdrawn`);
  run('DELETE FROM timesheet_weeks WHERE id = ?', w.id);
  audit(req.user.id, 'withdraw_week', 'timesheet', w.id, { start });
  res.json({ ok: true });
});

export default r;
