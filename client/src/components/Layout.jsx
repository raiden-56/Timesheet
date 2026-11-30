import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, CalendarClock, Plane, CalendarDays, CheckSquare, BarChart3, Users, FolderKanban,
  Settings, Bell, LogOut, Menu, KeyRound, RotateCcw, ChevronDown, Clock3, Search, CheckCircle2, XCircle, Send, Sparkles,
} from 'lucide-react';
import { useAuth, useToast } from '../context.jsx';
import { api, IS_DEMO } from '../api.js';
import { Avatar } from './ui.jsx';
import { TimerPill } from './Timer.jsx';
import CommandPalette from './CommandPalette.jsx';
import { timeAgo } from '../lib/format.js';

function useApprovalCount(enabled) {
  const [n, setN] = useState(0);
  const loc = useLocation();
  useEffect(() => {
    if (!enabled) return;
    api.get('/approvals/counts').then((c) => setN(c.total)).catch(() => {});
  }, [enabled, loc.pathname]);
  return n;
}

function notifStyle(title) {
  if (/approved/i.test(title)) return { icon: CheckCircle2, c: 'var(--pos)' };
  if (/rejected|cancelled/i.test(title)) return { icon: XCircle, c: 'var(--neg)' };
  if (/awaiting/i.test(title)) return { icon: Send, c: '#d97706' };
  return { icon: Sparkles, c: 'var(--muted)' };
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ items: [], unread: 0 });
  const nav = useNavigate();
  const loc = useLocation();
  const ref = useRef(null);

  const load = () => api.get('/notifications').then(setData).catch(() => {});
  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [loc.pathname]);
  useEffect(() => {
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const openItem = async (n) => {
    setOpen(false);
    if (!n.read) await api.post(`/notifications/${n.id}/read`).catch(() => {});
    load();
    if (n.link) nav(n.link);
  };

  return (
    <div className="dropdown" ref={ref}>
      <button className="icon-btn topbar-btn" aria-label="Notifications" onClick={() => setOpen((o) => !o)}>
        <Bell size={19} />
        {data.unread > 0 && <span className="dot-count" key={data.unread}>{data.unread > 9 ? '9+' : data.unread}</span>}
      </button>
      {open && (
        <div className="dropdown-menu notif-menu">
          <div className="notif-head">
            <strong>Notifications</strong>
            {data.unread > 0 && (
              <button className="link-btn" onClick={() => api.post('/notifications/read-all').then(load)}>Mark all as read</button>
            )}
          </div>
          {data.items.length === 0 && <p className="muted notif-empty">You’re all caught up.</p>}
          <ul>
            {data.items.map((n) => {
              const s = notifStyle(n.title);
              const Icon = s.icon;
              return (
                <li key={n.id} className={n.read ? '' : 'unread'} onClick={() => openItem(n)}>
                  <span className="notif-icon" style={{ '--c': s.c }}><Icon size={16} /></span>
                  <div>
                    <div className="notif-title">{n.title}</div>
                    {n.body && <div className="notif-body">{n.body}</div>}
                    <div className="notif-time">{timeAgo(n.created_at)}</div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const nav = useNavigate();
  useEffect(() => {
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  return (
    <div className="dropdown" ref={ref}>
      <button className="user-chip" onClick={() => setOpen((o) => !o)} aria-label="Account menu">
        <Avatar name={user.name} size={32} />
        <span className="user-chip-text">
          <span className="user-chip-name">{user.name}</span>
          <span className="user-chip-role">{user.designation || user.role}</span>
        </span>
        <ChevronDown size={16} />
      </button>
      {open && (
        <div className="dropdown-menu user-menu">
          <div className="user-menu-head">
            <strong>{user.name}</strong>
            <span className="muted">{user.email}</span>
          </div>
          <button onClick={() => { setOpen(false); nav('/profile'); }}><KeyRound size={16} /> Profile & password</button>
          {IS_DEMO && (
            <button onClick={() => import('@demo').then((m) => m.resetDemo())}><RotateCcw size={16} /> Reset demo data</button>
          )}
          <button onClick={logout}><LogOut size={16} /> Sign out</button>
        </div>
      )}
    </div>
  );
}

export default function Layout() {
  const { user, meta } = useAuth();
  const [navOpen, setNavOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const loc = useLocation();
  const isReviewer = user.role !== 'employee';
  const approvals = useApprovalCount(isReviewer);
  const toast = useToast();

  useEffect(() => setNavOpen(false), [loc.pathname]);
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (user.must_change_password && loc.pathname !== '/profile') {
      toast.info('Please set a new password to secure your account.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.must_change_password]);

  const link = (to, Icon, label, extra) => (
    <NavLink to={to} end={to === '/'} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
      <Icon size={18} />
      <span>{label}</span>
      {extra}
    </NavLink>
  );

  return (
    <div className={`shell ${navOpen ? 'nav-open' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark"><Clock3 size={18} /></span>
          <div>
            <div className="brand-name">TimeTrack</div>
            <div className="brand-co">{meta?.settings.company_name}</div>
          </div>
        </div>
        <nav>
          <div className="nav-group">Workspace</div>
          {link('/', LayoutDashboard, 'Dashboard')}
          {link('/timesheet', CalendarClock, 'Timesheet')}
          {link('/leave', Plane, 'Leave')}
          {link('/holidays', CalendarDays, 'Holidays')}
          {link('/reports', BarChart3, 'Reports')}
          {isReviewer && (
            <>
              <div className="nav-group">Manage</div>
              {link('/approvals', CheckSquare, 'Approvals', approvals > 0 && <span className="nav-count">{approvals}</span>)}
              {link('/team', Users, user.role === 'admin' ? 'Employees' : 'My team')}
            </>
          )}
          {user.role === 'admin' && (
            <>
              <div className="nav-group">Administration</div>
              {link('/admin/projects', FolderKanban, 'Projects')}
              {link('/admin/settings', Settings, 'Settings')}
            </>
          )}
        </nav>
        <div className="sidebar-foot">
          <Avatar name={user.name} size={34} />
          <div className="sidebar-foot-text">
            <strong>{user.name}</strong>
            <span>{user.emp_code} · {user.role}</span>
          </div>
        </div>
      </aside>
      <div className="nav-scrim" onClick={() => setNavOpen(false)} />
      <div className="main">
        <header className="topbar">
          <button className="icon-btn topbar-btn menu-btn" aria-label="Open menu" onClick={() => setNavOpen(true)}>
            <Menu size={20} />
          </button>
          <button className="search-trigger" onClick={() => setPalette(true)} aria-label="Search or jump to">
            <Search size={16} />
            <span>Search</span>
            <kbd>Ctrl K</kbd>
          </button>
          <div className="topbar-spacer" />
          <TimerPill />
          <Notifications />
          <UserMenu />
        </header>
        <main className="content">
          <div key={loc.pathname} className="route-wrap">
            <Outlet />
          </div>
        </main>
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  );
}
