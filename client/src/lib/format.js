import { format, parseISO, startOfWeek, addDays as dfAddDays } from 'date-fns';

export const iso = (d) => format(d, 'yyyy-MM-dd');
export const todayIso = () => iso(new Date());
export const fromIso = (s) => parseISO(s);
export const addDaysIso = (s, n) => iso(dfAddDays(parseISO(s), n));
export const weekStartIso = (s) => iso(startOfWeek(parseISO(s), { weekStartsOn: 1 }));
export const isWeekendIso = (s) => {
  const d = parseISO(s).getDay();
  return d === 0 || d === 6;
};

export const fmtDate = (s, pattern = 'dd MMM yyyy') => (s ? format(parseISO(s), pattern) : '—');
export const fmtDay = (s) => format(parseISO(s), 'EEE, dd MMM');
export const fmtDateTime = (s) => {
  if (!s) return '—';
  // SQLite datetime('now') is UTC without a zone marker.
  const d = new Date(s.includes('T') ? s : `${s.replace(' ', 'T')}Z`);
  return format(d, 'dd MMM yyyy, HH:mm');
};

export const fmtRange = (a, b) => {
  if (a === b) return fmtDate(a);
  const da = parseISO(a);
  const db = parseISO(b);
  if (da.getFullYear() === db.getFullYear()) {
    if (da.getMonth() === db.getMonth()) return `${format(da, 'dd')}–${format(db, 'dd MMM yyyy')}`;
    return `${format(da, 'dd MMM')} – ${format(db, 'dd MMM yyyy')}`;
  }
  return `${fmtDate(a)} – ${fmtDate(b)}`;
};

export const hrs = (n) => {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return `${v % 1 === 0 ? v : v.toFixed(2).replace(/0$/, '')}h`;
};

export const days = (n) => `${n} day${n === 1 ? '' : 's'}`;

export const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

export const timeAgo = (s) => {
  const d = new Date(s.includes('T') ? s : `${s.replace(' ', 'T')}Z`);
  const sec = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (sec < 60) return 'just now';
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  if (sec < 86400 * 7) return `${Math.floor(sec / 86400)}d ago`;
  return format(d, 'dd MMM');
};
