import { useEffect, useState } from 'react';
import { Plus, Pencil, Save } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, useFetch, useToast } from '../context.jsx';
import { Button, IconButton, Card, Modal, Field, PageHeader, Spinner, ErrorState, Badge, Tabs } from '../components/ui.jsx';
import { fmtDateTime } from '../lib/format.js';

function GeneralSettings() {
  const toast = useToast();
  const { reloadMeta } = useAuth();
  const { data, error, reload } = useFetch('/admin/settings');
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) setF(data); }, [data]);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!f) return <Spinner />;
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.put('/admin/settings', {
        ...f,
        daily_target_hours: Number(f.daily_target_hours),
        max_daily_hours: Number(f.max_daily_hours),
        lock_after_days: Number(f.lock_after_days),
      });
      toast.success('Settings saved');
      reloadMeta();
    } catch (ex) {
      toast.error(ex);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Organisation & timesheet rules">
      <form className="form-grid settings-form" onSubmit={save}>
        <Field label="Company name" className="span-2"><input value={f.company_name} onChange={set('company_name')} required /></Field>
        <Field label="Daily target hours" hint="Used for expected hours and progress"><input type="number" min="1" max="24" step="0.5" value={f.daily_target_hours} onChange={set('daily_target_hours')} /></Field>
        <Field label="Maximum hours per day" hint="Entries above this are blocked"><input type="number" min="1" max="24" step="0.5" value={f.max_daily_hours} onChange={set('max_daily_hours')} /></Field>
        <Field label="Lock entries older than (days)" hint="0 = never lock"><input type="number" min="0" max="365" value={f.lock_after_days} onChange={set('lock_after_days')} /></Field>
        <label className="check align-end"><input type="checkbox" checked={f.allow_future_entries} onChange={set('allow_future_entries')} /> Allow logging time for future dates</label>
        <div className="span-2"><Button variant="primary" icon={Save} type="submit" loading={busy}>Save settings</Button></div>
      </form>
    </Card>
  );
}

function LeaveTypeModal({ open, onClose, lt, onDone }) {
  const toast = useToast();
  const { reloadMeta } = useAuth();
  const [f, setF] = useState({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setErr('');
    setF(lt ? { ...lt, paid: !!lt.paid, unlimited: !!lt.unlimited, active: !!lt.active } : { code: '', name: '', annual_quota: 0, paid: true, unlimited: false, color: '#0891b2', active: true });
  }, [open, lt]);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    const body = { code: f.code, name: f.name, annual_quota: Number(f.annual_quota), paid: f.paid, unlimited: f.unlimited, color: f.color, active: f.active };
    try {
      if (lt) await api.put(`/admin/leave-types/${lt.id}`, body);
      else await api.post('/admin/leave-types', body);
      toast.success('Leave type saved');
      onDone();
      reloadMeta();
      onClose();
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title={lt ? 'Edit leave type' : 'New leave type'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="lt-form" loading={busy}>Save</Button></>}>
      <form id="lt-form" className="form-grid" onSubmit={save}>
        <Field label="Code"><input value={f.code || ''} onChange={set('code')} required maxLength={10} /></Field>
        <Field label="Colour"><input type="color" value={f.color || '#0891b2'} onChange={set('color')} /></Field>
        <Field label="Name" className="span-2"><input value={f.name || ''} onChange={set('name')} required /></Field>
        <Field label="Days per year" hint="Default allocation"><input type="number" min="0" max="365" step="0.5" value={f.annual_quota ?? 0} onChange={set('annual_quota')} disabled={f.unlimited} /></Field>
        <div className="checks">
          <label className="check"><input type="checkbox" checked={!!f.paid} onChange={set('paid')} /> Paid</label>
          <label className="check"><input type="checkbox" checked={!!f.unlimited} onChange={set('unlimited')} /> No balance limit</label>
          <label className="check"><input type="checkbox" checked={!!f.active} onChange={set('active')} /> Active</label>
        </div>
        {err && <div className="alert alert-error span-2">{err}</div>}
      </form>
    </Modal>
  );
}

function LeaveTypes() {
  const { data, error, reload } = useFetch('/admin/leave-types');
  const [edit, setEdit] = useState(null);
  return (
    <Card title="Leave types" actions={<Button size="sm" icon={Plus} onClick={() => setEdit({})}>New type</Button>} pad={false}>
      {error ? <ErrorState error={error} onRetry={reload} /> : !data ? <Spinner /> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Code</th><th>Name</th><th className="num">Days / year</th><th>Paid</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data.map((t) => (
                <tr key={t.id} className={t.active ? '' : 'row-muted'}>
                  <td><span className="type-pill" style={{ '--c': t.color }}>{t.code}</span></td>
                  <td>{t.name}</td>
                  <td className="num">{t.unlimited ? 'Unlimited' : t.annual_quota}</td>
                  <td>{t.paid ? 'Paid' : 'Unpaid'}</td>
                  <td>{t.active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}</td>
                  <td className="actions-cell"><IconButton icon={Pencil} label="Edit" onClick={() => setEdit(t)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <LeaveTypeModal open={!!edit} lt={edit?.id ? edit : null} onClose={() => setEdit(null)} onDone={reload} />
    </Card>
  );
}

function AuditLog() {
  const { data, error, reload } = useFetch('/admin/audit');
  return (
    <Card title="Audit log" pad={false}>
      {error ? <ErrorState error={error} onRetry={reload} /> : !data ? <Spinner /> : (
        <div className="table-wrap">
          <table className="table compact">
            <thead><tr><th>When</th><th>User</th><th>Action</th><th>Record</th><th>Details</th></tr></thead>
            <tbody>
              {data.map((a) => (
                <tr key={a.id}>
                  <td className="nowrap muted small">{fmtDateTime(a.created_at)}</td>
                  <td className="nowrap">{a.user_name || '—'}</td>
                  <td><code>{a.action}</code></td>
                  <td className="nowrap">{a.entity}{a.entity_id ? ` #${a.entity_id}` : ''}</td>
                  <td className="wrap-cell muted small">{a.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function AdminSettings() {
  const [tab, setTab] = useState('general');
  return (
    <div className="page">
      <PageHeader title="Settings" subtitle="Organisation-wide rules, leave policy and audit trail." />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'general', label: 'General' }, { value: 'leave', label: 'Leave types' }, { value: 'audit', label: 'Audit log' }]} />
      {tab === 'general' && <GeneralSettings />}
      {tab === 'leave' && <LeaveTypes />}
      {tab === 'audit' && <AuditLog />}
    </div>
  );
}
