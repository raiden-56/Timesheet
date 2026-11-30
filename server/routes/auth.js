import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { get, run, audit } from '../db.js';
import { HttpError, parseBody, bad } from '../lib/http.js';
import { requireAuth, signToken, PUBLIC_USER_COLS } from '../middleware/auth.js';

const r = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please try again in a few minutes.' },
});

r.post('/login', loginLimiter, (req, res) => {
  const { email, password } = parseBody(
    z.object({ email: z.string().trim().email('enter a valid email'), password: z.string().min(1, 'is required') }),
    req.body,
  );
  const row = get('SELECT * FROM users WHERE email = ?', email);
  if (!row || !bcrypt.compareSync(password, row.password_hash)) {
    throw new HttpError(401, 'Incorrect email or password');
  }
  if (!row.active) throw new HttpError(403, 'Your account has been deactivated. Contact your administrator.');
  const user = get(`SELECT ${PUBLIC_USER_COLS} FROM users u WHERE u.id = ?`, row.id);
  audit(user.id, 'login', 'user', user.id);
  res.json({ token: signToken(user), user });
});

/** Public: tells the login page whether the demo accounts are present. */
r.get('/config', (_req, res) => {
  res.json({ demo: !!get("SELECT id FROM users WHERE email = 'employee@company.com' AND active = 1") });
});

r.get('/me', requireAuth, (req, res) => {
  const manager = req.user.manager_id ? get('SELECT id, name, email FROM users WHERE id = ?', req.user.manager_id) : null;
  res.json({ user: { ...req.user, manager } });
});

const strongPassword = z
  .string()
  .min(8, 'must be at least 8 characters')
  .regex(/[A-Za-z]/, 'must contain a letter')
  .regex(/\d/, 'must contain a number');

r.post('/change-password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = parseBody(
    z.object({ currentPassword: z.string().min(1, 'is required'), newPassword: strongPassword }),
    req.body,
  );
  const row = get('SELECT password_hash FROM users WHERE id = ?', req.user.id);
  if (!bcrypt.compareSync(currentPassword, row.password_hash)) throw bad('Current password is incorrect');
  if (currentPassword === newPassword) throw bad('New password must be different from the current one');
  run('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', bcrypt.hashSync(newPassword, 10), req.user.id);
  audit(req.user.id, 'change_password', 'user', req.user.id);
  res.json({ ok: true });
});

r.put('/profile', requireAuth, (req, res) => {
  const body = parseBody(z.object({ name: z.string().trim().min(2).max(80) }), req.body);
  run('UPDATE users SET name = ? WHERE id = ?', body.name, req.user.id);
  res.json({ user: get(`SELECT ${PUBLIC_USER_COLS} FROM users u WHERE u.id = ?`, req.user.id) });
});

export { strongPassword };
export default r;
