import { all, get } from '../db.js';
import { eachDay, isWeekend } from '../lib/dates.js';

export function holidaySet(from, to) {
  return new Set(all("SELECT date FROM holidays WHERE type = 'public' AND date BETWEEN ? AND ?", from, to).map((h) => h.date));
}

/** Working days between two dates (inclusive), excluding weekends and public holidays. */
export function workingDays(from, to) {
  const hols = holidaySet(from, to);
  return eachDay(from, to).filter((d) => !isWeekend(d) && !hols.has(d));
}

export function leaveDays(start, end, halfDay) {
  const days = workingDays(start, end).length;
  if (halfDay && start === end) return days ? 0.5 : 0;
  return days;
}

/** Balance per leave type for a user and year. */
export function balances(userId, year) {
  const types = all('SELECT * FROM leave_types WHERE active = 1 ORDER BY id');
  const alloc = new Map(
    all('SELECT leave_type_id, allocated FROM leave_allocations WHERE user_id = ? AND year = ?', userId, year).map((a) => [
      a.leave_type_id,
      a.allocated,
    ]),
  );
  const usage = all(
    `SELECT leave_type_id, status, SUM(days) AS days FROM leave_requests
     WHERE user_id = ? AND substr(start_date,1,4) = ? AND status IN ('approved','pending')
     GROUP BY leave_type_id, status`,
    userId,
    String(year),
  );
  return types.map((t) => {
    const allocated = alloc.has(t.id) ? alloc.get(t.id) : t.annual_quota;
    const used = usage.find((u) => u.leave_type_id === t.id && u.status === 'approved')?.days || 0;
    const pending = usage.find((u) => u.leave_type_id === t.id && u.status === 'pending')?.days || 0;
    return {
      leave_type_id: t.id,
      code: t.code,
      name: t.name,
      color: t.color,
      paid: !!t.paid,
      unlimited: !!t.unlimited,
      allocated,
      used,
      pending,
      available: t.unlimited ? null : Math.max(0, allocated - used - pending),
    };
  });
}

export function overlappingLeave(userId, start, end, excludeId = 0) {
  return get(
    `SELECT id, start_date, end_date FROM leave_requests
     WHERE user_id = ? AND status IN ('pending','approved') AND id != ?
       AND start_date <= ? AND end_date >= ?`,
    userId,
    excludeId,
    end,
    start,
  );
}
