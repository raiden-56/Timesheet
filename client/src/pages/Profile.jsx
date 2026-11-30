import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, useToast } from '../context.jsx';
import { Button, Card, Field, PageHeader, Avatar, Badge } from '../components/ui.jsx';
import { fmtDate } from '../lib/format.js';

export default function Profile() {
  const { user, refreshUser } = useAuth();
  const toast = useToast();
  const [f, setF] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  const change = async (e) => {
    e.preventDefault();
    setErr('');
    if (f.newPassword !== f.confirm) return setErr('New passwords don’t match');
    setBusy(true);
    try {
      await api.post('/auth/change-password', { currentPassword: f.currentPassword, newPassword: f.newPassword });
      toast.success('Password changed');
      setF({ currentPassword: '', newPassword: '', confirm: '' });
      refreshUser();
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };

  const rows = [
    ['Employee code', user.emp_code],
    ['Email', user.email],
    ['Role', user.role[0].toUpperCase() + user.role.slice(1)],
    ['Department', user.department || '—'],
    ['Designation', user.designation || '—'],
    ['Reports to', user.manager?.name || '—'],
    ['Joined', fmtDate(user.join_date)],
  ];

  return (
    <div className="page narrow">
      <PageHeader title="My profile" />
      {!!user.must_change_password && <div className="alert alert-warn">You’re using a temporary password. Please set a new one below.</div>}
      <div className="grid-2">
        <Card>
          <div className="profile-head">
            <Avatar name={user.name} size={56} />
            <div>
              <h2>{user.name}</h2>
              <Badge tone="brand">{user.designation || user.role}</Badge>
            </div>
          </div>
          <dl className="dl">
            {rows.map(([k, v]) => (<div key={k}><dt>{k}</dt><dd>{v}</dd></div>))}
          </dl>
          <p className="muted small">To change these details, contact your administrator.</p>
        </Card>
        <Card title="Change password">
          <form className="form-grid one" onSubmit={change}>
            <Field label="Current password"><input type="password" autoComplete="current-password" value={f.currentPassword} onChange={set('currentPassword')} required /></Field>
            <Field label="New password" hint="At least 8 characters, with a letter and a number"><input type="password" autoComplete="new-password" value={f.newPassword} onChange={set('newPassword')} required minLength={8} /></Field>
            <Field label="Confirm new password"><input type="password" autoComplete="new-password" value={f.confirm} onChange={set('confirm')} required /></Field>
            {err && <div className="alert alert-error">{err}</div>}
            <div><Button variant="primary" icon={KeyRound} type="submit" loading={busy}>Update password</Button></div>
          </form>
        </Card>
      </div>
    </div>
  );
}
