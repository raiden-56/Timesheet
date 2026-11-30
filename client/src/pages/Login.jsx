import { useEffect, useState } from 'react';
import { Clock3, Eye, EyeOff, CalendarCheck, ShieldCheck, FileSpreadsheet, User, Briefcase, KeyRound } from 'lucide-react';
import { useAuth } from '../context.jsx';
import { api, IS_DEMO } from '../api.js';
import { Button, Field, StatusBadge } from '../components/ui.jsx';

const DEMO = [
  { role: 'Employee', email: 'employee@company.com', password: 'Employee@123', icon: User },
  { role: 'Manager', email: 'manager@company.com', password: 'Manager@123', icon: Briefcase },
  { role: 'Admin', email: 'admin@company.com', password: 'Admin@123', icon: KeyRound },
];

// A week as it appears on a submitted time card.
const WEEK = [
  ['Mon 23', 8, 'ATLAS'], ['Tue 24', 8, 'ATLAS'], ['Wed 25', 8.5, 'ATLAS'],
  ['Thu 26', 7.5, 'ORION'], ['Fri 27', 6.5, 'ATLAS'],
];

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(false);

  useEffect(() => {
    api.get('/auth/config').then((c) => setDemo(c.demo)).catch(() => {});
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(email.trim(), password);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const total = WEEK.reduce((s, d) => s + d[1], 0);

  return (
    <div className="login">
      <div className="login-panel">
        <div className="login-brand">
          <span className="brand-mark lg"><Clock3 size={18} /></span>
          <span>TimeTrack</span>
        </div>
        <h1>Sign in</h1>
        <p className="muted">Use your work email to log hours and apply for leave</p>
        <form onSubmit={submit} className="login-form" noValidate>
          <Field label="Work email">
            <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus placeholder="name@company.com" />
          </Field>
          <Field label="Password">
            <div className="input-affix">
              <input type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              <button type="button" className="affix-btn" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </Field>
          {error && <div className="alert alert-error">{error}</div>}
          <Button variant="primary" type="submit" loading={busy} className="btn-block">Sign in</Button>
        </form>
        {demo && (
          <div className="demo-box">
            <div className="demo-title">Demo accounts</div>
            {DEMO.map((d) => {
              const Icon = d.icon;
              return (
                <button key={d.email} type="button" className="demo-row" onClick={() => { setEmail(d.email); setPassword(d.password); setError(''); }}>
                  <span className="demo-dot"><Icon size={16} /></span>
                  <span className="demo-role">{d.role}</span>
                  <span className="muted">{d.email}</span>
                </button>
              );
            })}
            {IS_DEMO && (
              <p className="demo-note">
                This demo runs entirely in your browser. Data is saved on this device only.{' '}
                <button type="button" className="link-btn" onClick={() => import('@demo').then((m) => m.resetDemo())}>
                  Reset demo data
                </button>
              </p>
            )}
          </div>
        )}
      </div>
      <div className="login-aside">
        <div className="login-aside-inner">
          <h2>Log the week, submit it, get it approved</h2>
          <p>Daily hours against projects, leave requests and manager approval in one place</p>
          <div className="preview-card" aria-hidden="true">
            <div className="preview-top">
              <strong>Week of 23 Nov</strong>
              <StatusBadge status="approved" />
            </div>
            <div className="preview-rows">
              {WEEK.map(([day, h, proj], i) => (
                <div key={day} className={`preview-row ${i === WEEK.length - 1 ? 'today' : ''}`}>
                  <span className="pr-day">{day}</span>
                  <span className="pr-bar"><span style={{ width: `${(h / 8) * 100 > 100 ? 100 : (h / 8) * 100}%` }} /></span>
                  <span className="pr-h">{h.toFixed(2)}</span>
                </div>
              ))}
            </div>
            <div className="preview-foot">
              <span className="muted">5 days · ATLAS, ORION</span>
              <span className="fig">{total.toFixed(2)} h</span>
            </div>
          </div>
          <div className="login-features">
            <span><CalendarCheck size={16} /> Calendar timesheets</span>
            <span><ShieldCheck size={16} /> Weekly approval</span>
            <span><FileSpreadsheet size={16} /> CSV export</span>
          </div>
        </div>
      </div>
    </div>
  );
}
