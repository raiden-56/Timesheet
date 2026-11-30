import { z } from 'zod';
import { isValidIso } from './dates.js';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const bad = (msg, details) => new HttpError(400, msg, details);
export const forbidden = (msg = 'You do not have permission to do this') => new HttpError(403, msg);
export const notFound = (msg = 'Not found') => new HttpError(404, msg);
export const conflict = (msg) => new HttpError(409, msg);

export function parseBody(schema, data) {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    const first = r.error.issues[0];
    const field = first.path.join('.');
    throw bad(field ? `${field}: ${first.message}` : first.message, r.error.flatten().fieldErrors);
  }
  return r.data;
}

export const zDate = z.string().refine(isValidIso, 'must be a valid date (YYYY-MM-DD)');
export const zTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be HH:MM')
  .nullable()
  .optional();
export const zId = z.coerce.number().int().positive();
