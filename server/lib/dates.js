// All dates are handled as 'YYYY-MM-DD' strings in local calendar terms (no time zones).

export const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parse(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function fmt(date) {
  return date.toISOString().slice(0, 10);
}

export function addDays(iso, n) {
  const d = parse(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
}

export function today() {
  const n = new Date();
  return fmt(new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())));
}

/** 0 = Sunday ... 6 = Saturday */
export function dow(iso) {
  return parse(iso).getUTCDay();
}

export function isWeekend(iso) {
  const d = dow(iso);
  return d === 0 || d === 6;
}

/** Monday of the week containing iso */
export function weekStart(iso) {
  const d = dow(iso);
  return addDays(iso, d === 0 ? -6 : 1 - d);
}

export function eachDay(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function isValidIso(s) {
  if (typeof s !== 'string' || !ISO_RE.test(s)) return false;
  return fmt(parse(s)) === s;
}

export function monthRange(ym) {
  const [y, m] = ym.split('-').map(Number);
  const first = fmt(new Date(Date.UTC(y, m - 1, 1)));
  const last = fmt(new Date(Date.UTC(y, m, 0)));
  return { first, last };
}
