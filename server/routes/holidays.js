import { Router } from 'express';
import { z } from 'zod';
import { all, get, run, audit } from '../db.js';
import { parseBody, conflict, notFound, zDate } from '../lib/http.js';
import { requireRole } from '../middleware/auth.js';
import { today } from '../lib/dates.js';

const r = Router();

r.get('/', (req, res) => {
  const year = /^\d{4}$/.test(req.query.year || '') ? req.query.year : today().slice(0, 4);
  res.json(all("SELECT * FROM holidays WHERE substr(date,1,4) = ? ORDER BY date", year));
});

const schema = z.object({
  date: zDate,
  name: z.string().trim().min(2, 'is required').max(80),
  type: z.enum(['public', 'optional']).default('public'),
});

r.post('/', requireRole('admin'), (req, res) => {
  const v = parseBody(schema, req.body);
  if (get('SELECT id FROM holidays WHERE date = ?', v.date)) throw conflict(`A holiday already exists on ${v.date}`);
  const { id } = run('INSERT INTO holidays (date, name, type) VALUES (?,?,?)', v.date, v.name, v.type);
  audit(req.user.id, 'create_holiday', 'holiday', id, v);
  res.status(201).json(get('SELECT * FROM holidays WHERE id = ?', id));
});

r.put('/:id', requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  if (!get('SELECT id FROM holidays WHERE id = ?', id)) throw notFound('Holiday not found');
  const v = parseBody(schema, req.body);
  if (get('SELECT id FROM holidays WHERE date = ? AND id != ?', v.date, id)) throw conflict(`A holiday already exists on ${v.date}`);
  run('UPDATE holidays SET date=?, name=?, type=? WHERE id=?', v.date, v.name, v.type, id);
  audit(req.user.id, 'update_holiday', 'holiday', id, v);
  res.json(get('SELECT * FROM holidays WHERE id = ?', id));
});

r.delete('/:id', requireRole('admin'), (req, res) => {
  const { changes } = run('DELETE FROM holidays WHERE id = ?', Number(req.params.id));
  if (!changes) throw notFound('Holiday not found');
  audit(req.user.id, 'delete_holiday', 'holiday', Number(req.params.id));
  res.json({ ok: true });
});

export default r;
