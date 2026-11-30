import { Router } from 'express';
import { all, get, getSettings } from '../db.js';
import { addDays, today, weekStart, monthRange, eachDay, isWeekend } from '../lib/dates.js';
import { balances, workingDays } from '../services/leave.js';
import { reviewableUserIds } from '../middleware/auth.js';

const r = Router();

const sumHours = (userId, from, to) =>
  get('SELECT COALESCE(SUM(hours),0) AS h FROM time_entries WHERE user_id = ? AND date BETWEEN ? AND ?', userId, from, to).h;

/** Expected hours in a range: working days minus approved leave, times the daily target. */
function expectedHours(userId, from, to) {
  const target = getSettings().daily_target_hours;
  const days = workingDays(from, to);
  const leaves = all(
    `SELECT start_date, end_date, half_day FROM leave_requests WHERE user_id = ? AND status = 'approved'
     AND start_date <= ? AND end_date >= ?`,
    userId, to, from,
  );
  let leaveDays = 0;
  for (const d of days) {
    const l = leaves.find((x) => x.start_date <= d && x.end_date >= d);
    if (l) leaveDays += l.half_day ? 0.5 : 1;
  }
  return (days.length - leaveDays) * target;
}

r.get('/', (req, res) => {
  const u = req.user;
  const t = today();
  const ws = weekStart(t);
  const we = addDays(ws, 6);
  const { first, last } = monthRange(t.slice(0, 7));
  const effectiveTo = (end) => (end < t ? end : t);

  const last7 = eachDay(addDays(t, -13), t).map((d) => ({
    date: d,
    weekend: isWeekend(d),
    hours: sumHours(u.id, d, d),
  }));

  // 26 weeks of daily totals for the activity heatmap (Monday-aligned).
  const heatFrom = addDays(ws, -25 * 7);
  const heatTotals = new Map(
    all('SELECT date, SUM(hours) AS h FROM time_entries WHERE user_id = ? AND date BETWEEN ? AND ? GROUP BY date', u.id, heatFrom, we)
      .map((r) => [r.date, r.h]),
  );
  const heatLeave = all(
    `SELECT start_date, end_date FROM leave_requests WHERE user_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ?`,
    u.id, we, heatFrom,
  );
  const heatHols = new Set(all("SELECT date FROM holidays WHERE type='public' AND date BETWEEN ? AND ?", heatFrom, we).map((h) => h.date));
  const heatmap = eachDay(heatFrom, we).map((d) => ({
    date: d,
    hours: heatTotals.get(d) || 0,
    future: d > t,
    off: isWeekend(d) || heatHols.has(d),
    leave: heatLeave.some((l) => l.start_date <= d && l.end_date >= d),
  }));

  const byProject = all(
    `SELECT p.code, p.name, SUM(e.hours) AS hours FROM time_entries e JOIN projects p ON p.id = e.project_id
     WHERE e.user_id = ? AND e.date BETWEEN ? AND ? GROUP BY p.id ORDER BY hours DESC`,
    u.id, first, last,
  );

  // Past working days this month with no entries and no leave.
  const leavesThisMonth = all(
    `SELECT start_date, end_date FROM leave_requests WHERE user_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ?`,
    u.id, last, first,
  );
  const logged = new Set(all('SELECT DISTINCT date FROM time_entries WHERE user_id = ? AND date BETWEEN ? AND ?', u.id, first, t).map((x) => x.date));
  const missingDays = workingDays(first, addDays(t, -1) < first ? first : addDays(t, -1))
    .filter((d) => d < t && !logged.has(d) && !leavesThisMonth.some((l) => l.start_date <= d && l.end_date >= d));

  const pendingWeeks = all(
    `SELECT week_start, status, review_comment FROM timesheet_weeks WHERE user_id = ? AND status IN ('submitted','rejected')
     ORDER BY week_start DESC LIMIT 5`,
    u.id,
  );

  // Last 4 completed weeks that have entries but were never submitted.
  const unsubmitted = [];
  for (let i = 1; i <= 4; i++) {
    const s = addDays(ws, -7 * i);
    const hours = sumHours(u.id, s, addDays(s, 6));
    const w = get('SELECT status FROM timesheet_weeks WHERE user_id = ? AND week_start = ?', u.id, s);
    if (!w && hours > 0) unsubmitted.push({ week_start: s, hours });
  }

  const data = {
    today: t,
    settings: getSettings(),
    week: { start: ws, end: we, hours: sumHours(u.id, ws, we), expected: expectedHours(u.id, ws, effectiveTo(we)), expectedFull: expectedHours(u.id, ws, we) },
    month: { start: first, end: last, hours: sumHours(u.id, first, last), expected: expectedHours(u.id, first, effectiveTo(last)) },
    weekStatus: get('SELECT * FROM timesheet_weeks WHERE user_id = ? AND week_start = ?', u.id, ws) || null,
    recentDays: last7,
    todayHours: sumHours(u.id, t, t),
    heatmap,
    byProject,
    missingDays,
    pendingWeeks,
    unsubmitted,
    balances: balances(u.id, Number(t.slice(0, 4))),
    upcomingHolidays: all('SELECT * FROM holidays WHERE date >= ? ORDER BY date LIMIT 5', t),
    upcomingLeave: all(
      `SELECT l.*, t.name AS type_name, t.color FROM leave_requests l JOIN leave_types t ON t.id = l.leave_type_id
       WHERE l.user_id = ? AND l.end_date >= ? AND l.status IN ('approved','pending') ORDER BY l.start_date LIMIT 5`,
      u.id, t,
    ),
  };

  if (u.role !== 'employee') {
    const ids = reviewableUserIds(u);
    const ph = ids.length ? ids.map(() => '?').join(',') : 'NULL';
    const lastWeek = addDays(ws, -7);
    data.team = {
      size: ids.length,
      pendingTimesheets: get(`SELECT COUNT(*) AS n FROM timesheet_weeks WHERE status='submitted' AND user_id IN (${ph})`, ...ids).n,
      pendingLeaves: get(`SELECT COUNT(*) AS n FROM leave_requests WHERE status='pending' AND user_id IN (${ph})`, ...ids).n,
      outToday: all(
        `SELECT u.name, t.name AS type_name, l.end_date, l.half_day FROM leave_requests l
         JOIN users u ON u.id = l.user_id JOIN leave_types t ON t.id = l.leave_type_id
         WHERE l.status='approved' AND l.start_date <= ? AND l.end_date >= ? AND l.user_id IN (${ph})`,
        t, t, ...ids,
      ),
      lastWeek: {
        start: lastWeek,
        members: all(
          `SELECT u.id, u.name, u.emp_code,
             (SELECT COALESCE(SUM(hours),0) FROM time_entries e WHERE e.user_id = u.id AND e.date BETWEEN ? AND ?) AS hours,
             (SELECT status FROM timesheet_weeks w WHERE w.user_id = u.id AND w.week_start = ?) AS status
           FROM users u WHERE u.active = 1 AND u.id IN (${ph}) ORDER BY u.name`,
          lastWeek, addDays(lastWeek, 6), lastWeek, ...ids,
        ).map((m) => ({ ...m, expected: expectedHours(m.id, lastWeek, addDays(lastWeek, 6)) })),
      },
    };
  }
  res.json(data);
});

export default r;
