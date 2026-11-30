import { Router } from 'express';
import { all, get, run, getSettings } from '../db.js';
import { ACTIVITIES } from './timesheet.js';
import { reviewableUserIds } from '../middleware/auth.js';

const r = Router();

/** Reference data every screen needs. */
r.get('/meta', (req, res) => {
  const managers =
    req.user.role === 'admin'
      ? all("SELECT id, name, emp_code FROM users WHERE role IN ('manager','admin') AND active = 1 ORDER BY name")
      : [];
  const team =
    req.user.role === 'employee'
      ? []
      : (() => {
          const ids = reviewableUserIds(req.user);
          if (!ids.length) return [];
          return all(`SELECT id, name, emp_code FROM users WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY name`, ...ids);
        })();
  res.json({
    settings: getSettings(),
    projects: all('SELECT id, code, name, client, billable FROM projects WHERE active = 1 ORDER BY code'),
    allProjects: all('SELECT id, code, name, active FROM projects ORDER BY code'),
    leaveTypes: all('SELECT * FROM leave_types WHERE active = 1 ORDER BY id'),
    activities: ACTIVITIES,
    managers,
    team,
  });
});

r.get('/notifications', (req, res) => {
  res.json({
    items: all('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 30', req.user.id),
    unread: get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0', req.user.id).n,
  });
});

r.post('/notifications/read-all', (req, res) => {
  run('UPDATE notifications SET read = 1 WHERE user_id = ?', req.user.id);
  res.json({ ok: true });
});

r.post('/notifications/:id/read', (req, res) => {
  run('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?', Number(req.params.id), req.user.id);
  res.json({ ok: true });
});

export default r;
