import { useEffect, useMemo, useState } from 'react';
import { UserPlus, Pencil, KeyRound, Wallet, Search, Users } from 'lucide-react';
import { api, qs } from '../api.js';
import { useAuth, useFetch, useToast } from '../context.jsx';
import { Button, IconButton, Card, Modal, Field, PageHeader, Spinner, ErrorState, Empty, Badge, Avatar, ConfirmDialog } from '../components/ui.jsx';
import { fmtDate, todayIso } from '../lib/format.js';

const ROLE_TONE = { admin: 'danger', manager: 'brand', employee: 'neutral' };

function UserModal({ open, onClose, user, onDone }) {
  const { meta, reloadMeta } = useAuth();
  const toast = useToast();
  const [f, setF] = useState({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);

  useEffect(() => {
    if (!open) return;
    setErr('');
    setCreated(null);
    setF(user
      ? { ...user, manager_id: user.manager_id ? String(user.manager_id) : '', active: !!user.active, join_date: user.join_date || '' }
      : { emp_code: '', name: '', email: '', role: 'employee', manager_id: '', department: '', designation: '', join_date: todayIso(), active: true });
  }, [open, user]);

  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    const body = {
      emp_code: f.emp_code, name: f.name, email: f.email, role: f.role,
      manager_id: f.manager_id ? Number(f.manager_id) : null,
      department: f.department || null, designation: f.designation || null, join_date: f.join_date || null, active: f.active,
    };
    try {
      if (user) {
        await api.put(`/admin/users/${user.id}`, body);
        toast.success('Employee updated');
        onClose();
      } else {
        const r = await api.post('/admin/users', body);
        setCreated(r);
        toast.success('Employee created');
      }
      onDone();
      reloadMeta();
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <Modal open={open} onClose={onClose} title="Employee created" width={460} footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
        <p>Share these sign-in details with <strong>{created.user.name}</strong>. They’ll be asked to change the password after signing in.</p>
        <div className="cred-box">
          <div><span className="muted">Email</span><code>{created.user.email}</code></div>
          <div><span className="muted">Temporary password</span><code>{created.tempPassword}</code></div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open={open} onClose={onClose} title={user ? `Edit ${user.name}` : 'Add employee'} width={600}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="user-form" loading={busy}>{user ? 'Save changes' : 'Create employee'}</Button></>}>
      <form id="user-form" className="form-grid" onSubmit={save}>
        <Field label="Full name"><input value={f.name || ''} onChange={set('name')} required /></Field>
        <Field label="Employee code"><input value={f.emp_code || ''} onChange={set('emp_code')} required /></Field>
        <Field label="Work email" className="span-2"><input type="email" value={f.email || ''} onChange={set('email')} required /></Field>
        <Field label="Role">
          <select value={f.role} onChange={set('role')}>
            <option value="employee">Employee</option>
            <option value="manager">Manager</option>
            <option value="admin">Admin</option>
          </select>
        </Field>
        <Field label="Reports to">
          <select value={f.manager_id} onChange={set('manager_id')}>
            <option value="">— None —</option>
            {meta.managers.filter((m) => m.id !== user?.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </Field>
        <Field label="Department"><input value={f.department || ''} onChange={set('department')} /></Field>
        <Field label="Designation"><input value={f.designation || ''} onChange={set('designation')} /></Field>
        <Field label="Joining date"><input type="date" value={f.join_date || ''} onChange={set('join_date')} /></Field>
        {user && <label className="check align-end"><input type="checkbox" checked={!!f.active} onChange={set('active')} /> Active</label>}
        {err && <div className="alert alert-error span-2">{err}</div>}
      </form>
    </Modal>
  );
}

function BalanceModal({ open, onClose, user, editable }) {
  const toast = useToast();
  const [year, setYear] = useState(Number(todayIso().slice(0, 4)));
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open || !user) return;
    setRows(null);
    api.get(editable ? `/admin/users/${user.id}/balances${qs({ year })}` : `/leaves/balance${qs({ userId: user.id, year })}`)
      .then(setRows).catch((e) => toast.error(e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user, year]);
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.put(`/admin/users/${user.id}/balances`, {
        year,
        allocations: rows.filter((x) => !x.unlimited).map((x) => ({ leave_type_id: x.leave_type_id, allocated: Number(x.allocated) })),
      });
      setRows(r);
      toast.success('Leave allocation saved');
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title={`Leave balance · ${user?.name || ''}`} width={620}
      footer={<><Button onClick={onClose}>Close</Button>{editable && <Button variant="primary" loading={busy} onClick={save} disabled={!rows}>Save allocation</Button>}</>}>
      <div className="year-switch inline">
        <Field label="Year">
          <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {[-1, 0, 1].map((d) => { const y = Number(todayIso().slice(0, 4)) + d; return <option key={y}>{y}</option>; })}
          </select>
        </Field>
      </div>
      {!rows ? <Spinner /> : (
        <table className="table compact">
          <thead><tr><th>Leave type</th><th className="num">Allocated</th><th className="num">Used</th><th className="num">Pending</th><th className="num">Available</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.leave_type_id}>
                <td><span className="type-pill" style={{ '--c': r.color }}>{r.code}</span> {r.name}</td>
                <td className="num">
                  {r.unlimited ? '∞' : editable ? (
                    <input className="num-input" type="number" min="0" max="365" step="0.5" value={r.allocated}
                      onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, allocated: e.target.value } : x)))} />
                  ) : r.allocated}
                </td>
                <td className="num">{r.used}</td>
                <td className="num">{r.pending}</td>
                <td className="num"><strong>{r.unlimited ? '—' : r.available}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}

export default function Team() {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user.role === 'admin';
  const { data, error, loading, reload } = useFetch('/admin/users');
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [edit, setEdit] = useState(null);
  const [bal, setBal] = useState(null);
  const [reset, setReset] = useState(null);
  const [resetResult, setResetResult] = useState(null);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data || []).filter((u) =>
      (!role || u.role === role) &&
      (!s || [u.name, u.email, u.emp_code, u.department, u.designation].some((x) => x?.toLowerCase().includes(s))));
  }, [data, q, role]);

  return (
    <div className="page">
      <PageHeader title={isAdmin ? 'Employees' : 'My team'} subtitle={data ? `${data.filter((u) => u.active).length} active` : ' '}
        actions={isAdmin && <Button variant="primary" icon={UserPlus} onClick={() => setEdit({})}>Add employee</Button>} />
      <Card pad={false}>
        <div className="toolbar">
          <div className="search"><Search size={16} /><input placeholder="Search name, email, code, department…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {isAdmin && (
            <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Filter by role">
              <option value="">All roles</option>
              <option value="employee">Employees</option>
              <option value="manager">Managers</option>
              <option value="admin">Admins</option>
            </select>
          )}
        </div>
        {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? <Spinner /> : rows.length === 0 ? (
          <Empty icon={Users} title="No people found" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Employee</th><th>Code</th><th>Role</th><th>Department</th><th>Reports to</th><th>Joined</th><th>Status</th><th /></tr></thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.id} className={u.active ? '' : 'row-muted'}>
                    <td><div className="person"><Avatar name={u.name} size={30} /><div><div>{u.name}</div><div className="muted small">{u.email}</div></div></div></td>
                    <td>{u.emp_code}</td>
                    <td><Badge tone={ROLE_TONE[u.role]}>{u.role[0].toUpperCase() + u.role.slice(1)}</Badge></td>
                    <td>{u.department || '—'}<div className="muted small">{u.designation}</div></td>
                    <td>{u.manager_name || '—'}</td>
                    <td className="nowrap">{fmtDate(u.join_date)}</td>
                    <td>{u.active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}</td>
                    <td className="actions-cell">
                      <IconButton icon={Wallet} label="Leave balance" onClick={() => setBal(u)} />
                      {isAdmin && <IconButton icon={KeyRound} label="Reset password" onClick={() => setReset(u)} />}
                      {isAdmin && <IconButton icon={Pencil} label="Edit" onClick={() => setEdit(u)} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {isAdmin && <UserModal open={!!edit} user={edit?.id ? edit : null} onClose={() => setEdit(null)} onDone={reload} />}
      <BalanceModal open={!!bal} user={bal} editable={isAdmin} onClose={() => setBal(null)} />
      <ConfirmDialog open={!!reset} onClose={() => setReset(null)} title="Reset password" confirmLabel="Reset password"
        message={reset && `Generate a new temporary password for ${reset.name}? Their current password will stop working.`}
        onConfirm={async () => {
          try { const r = await api.post(`/admin/users/${reset.id}/reset-password`); setResetResult({ user: reset, pw: r.tempPassword }); } catch (e) { toast.error(e); throw e; }
        }} />
      <Modal open={!!resetResult} onClose={() => setResetResult(null)} title="Password reset" width={440} footer={<Button variant="primary" onClick={() => setResetResult(null)}>Done</Button>}>
        {resetResult && (
          <>
            <p>Share this temporary password with <strong>{resetResult.user.name}</strong>. They’ll be asked to change it.</p>
            <div className="cred-box"><div><span className="muted">Temporary password</span><code>{resetResult.pw}</code></div></div>
          </>
        )}
      </Modal>
    </div>
  );
}
