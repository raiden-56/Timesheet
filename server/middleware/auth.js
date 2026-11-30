import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { get, all } from '../db.js';
import { HttpError, forbidden } from '../lib/http.js';

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

export const PUBLIC_USER_COLS = `u.id, u.emp_code, u.name, u.email, u.role, u.manager_id, u.department,
  u.designation, u.join_date, u.active, u.must_change_password, u.created_at`;

export function requireAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(new HttpError(401, 'Please sign in'));
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const user = get(`SELECT ${PUBLIC_USER_COLS} FROM users u WHERE u.id = ?`, payload.sub);
    if (!user || !user.active) return next(new HttpError(401, 'Your account is inactive or no longer exists'));
    req.user = user;
    next();
  } catch {
    next(new HttpError(401, 'Your session has expired. Please sign in again'));
  }
}

export const requireRole = (...roles) => (req, _res, next) => {
  if (!roles.includes(req.user.role)) return next(forbidden());
  next();
};

/** IDs of users whose timesheets/leaves the given user may review. */
export function reviewableUserIds(user) {
  if (user.role === 'admin') {
    return all('SELECT id FROM users WHERE id != ?', user.id).map((r) => r.id);
  }
  if (user.role === 'manager') {
    return all('SELECT id FROM users WHERE manager_id = ? AND id != ?', user.id, user.id).map((r) => r.id);
  }
  return [];
}

/** Whether `viewer` may see data for `targetId` (self, direct report, or admin). */
export function canView(viewer, targetId) {
  if (viewer.id === targetId) return true;
  return reviewableUserIds(viewer).includes(targetId);
}

/** Who should approve requests for this user: manager, else any admin. */
export function approverIdsFor(userId) {
  const u = get('SELECT manager_id FROM users WHERE id = ?', userId);
  if (u?.manager_id) return [u.manager_id];
  return all("SELECT id FROM users WHERE role = 'admin' AND active = 1 AND id != ?", userId).map((r) => r.id);
}
