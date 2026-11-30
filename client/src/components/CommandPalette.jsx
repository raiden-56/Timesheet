import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search, LayoutDashboard, CalendarClock, Plane, CalendarDays, BarChart3, CheckSquare, Users, FolderKanban,
  Settings, LogOut, Play, Square, Clock, UserCircle, CornerDownLeft, ArrowUpDown,
} from 'lucide-react';
import { useAuth } from '../context.jsx';
import { useTimer } from './Timer.jsx';
import { todayIso } from '../lib/format.js';

/** Ctrl/Cmd + K quick switcher for pages and actions. */
export default function CommandPalette({ open, onClose }) {
  const nav = useNavigate();
  const { user, logout } = useAuth();
  const timer = useTimer();
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const items = useMemo(() => {
    const reviewer = user.role !== 'employee';
    const admin = user.role === 'admin';
    const go = (to) => () => nav(to);
    return [
      { group: 'Actions', label: 'Log time for today', icon: Clock, run: go(`/timesheet?date=${todayIso()}`), keys: 'add entry hours' },
      timer.running
        ? { group: 'Actions', label: 'Stop timer and log time', icon: Square, run: timer.stop, keys: 'timer stop' }
        : { group: 'Actions', label: 'Start work timer', icon: Play, run: () => timer.start(), keys: 'timer start track' },
      { group: 'Actions', label: 'Apply for leave', icon: Plane, run: go('/leave?apply=1'), keys: 'vacation holiday off' },
      { group: 'Go to', label: 'Dashboard', icon: LayoutDashboard, run: go('/') },
      { group: 'Go to', label: 'Timesheet', icon: CalendarClock, run: go('/timesheet'), keys: 'calendar' },
      { group: 'Go to', label: 'Leave', icon: Plane, run: go('/leave') },
      { group: 'Go to', label: 'Team calendar', icon: Users, run: go('/leave?tab=team'), keys: 'who is away' },
      { group: 'Go to', label: 'Holidays', icon: CalendarDays, run: go('/holidays') },
      { group: 'Go to', label: 'Reports', icon: BarChart3, run: go('/reports'), keys: 'export csv' },
      reviewer && { group: 'Go to', label: 'Approvals', icon: CheckSquare, run: go('/approvals'), keys: 'approve reject' },
      reviewer && { group: 'Go to', label: admin ? 'Employees' : 'My team', icon: Users, run: go('/team') },
      admin && { group: 'Go to', label: 'Projects', icon: FolderKanban, run: go('/admin/projects') },
      admin && { group: 'Go to', label: 'Settings', icon: Settings, run: go('/admin/settings'), keys: 'leave types audit' },
      { group: 'Account', label: 'Profile & password', icon: UserCircle, run: go('/profile') },
      { group: 'Account', label: 'Sign out', icon: LogOut, run: logout, keys: 'logout' },
    ].filter(Boolean);
  }, [user, timer, nav, logout]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return items;
    return items.filter((i) => `${i.label} ${i.keys || ''} ${i.group}`.toLowerCase().includes(s));
  }, [items, q]);

  useEffect(() => {
    if (open) {
      setQ('');
      setIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);
  useEffect(() => setIdx(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector('.palette-item.active')?.scrollIntoView({ block: 'nearest' });
  }, [idx]);

  if (!open) return null;

  const run = (item) => {
    onClose();
    setTimeout(item.run, 0);
  };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(filtered.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' && filtered[idx]) { e.preventDefault(); run(filtered[idx]); }
    else if (e.key === 'Escape') onClose();
  };

  let lastGroup = null;
  return (
    <div className="palette-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="palette-input">
          <Search size={18} />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey}
            placeholder="Search pages and actions…" aria-label="Search pages and actions" />
          <kbd>Esc</kbd>
        </div>
        <div className="palette-list" ref={listRef}>
          {filtered.length === 0 && <p className="muted" style={{ padding: 18, textAlign: 'center' }}>No matches for “{q}”</p>}
          {filtered.map((item, i) => {
            const header = item.group !== lastGroup ? <div className="palette-group" key={`g-${item.group}`}>{item.group}</div> : null;
            lastGroup = item.group;
            const Icon = item.icon;
            return [
              header,
              <button key={item.label} className={`palette-item ${i === idx ? 'active' : ''}`} style={{ '--c': item.c }}
                onMouseEnter={() => setIdx(i)} onClick={() => run(item)}>
                <span className="pi-icon"><Icon size={16} /></span>
                <span className="pi-label">{item.label}</span>
                {i === idx && <CornerDownLeft size={14} className="pi-hint" />}
              </button>,
            ];
          })}
        </div>
        <div className="palette-foot">
          <span><ArrowUpDown size={13} /> Navigate</span>
          <span><CornerDownLeft size={13} /> Open</span>
          <span><kbd>Ctrl</kbd> <kbd>K</kbd> Toggle</span>
        </div>
      </div>
    </div>
  );
}
