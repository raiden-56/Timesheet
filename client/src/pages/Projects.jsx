import { useEffect, useState } from 'react';
import { Plus, Pencil, FolderKanban } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, useFetch, useToast } from '../context.jsx';
import { Button, IconButton, Card, Modal, Field, PageHeader, Spinner, ErrorState, Empty, Badge } from '../components/ui.jsx';
import { hrs } from '../lib/format.js';

function ProjectModal({ open, onClose, project, onDone }) {
  const toast = useToast();
  const { reloadMeta } = useAuth();
  const [f, setF] = useState({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setErr('');
    setF(project ? { ...project, billable: !!project.billable, active: !!project.active } : { code: '', name: '', client: '', billable: true, active: true });
  }, [open, project]);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    const body = { code: f.code, name: f.name, client: f.client || null, billable: f.billable, active: f.active };
    try {
      if (project) await api.put(`/admin/projects/${project.id}`, body);
      else await api.post('/admin/projects', body);
      toast.success(project ? 'Project updated' : 'Project created');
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
    <Modal open={open} onClose={onClose} title={project ? 'Edit project' : 'New project'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="proj-form" loading={busy}>Save</Button></>}>
      <form id="proj-form" className="form-grid" onSubmit={save}>
        <Field label="Code" hint="e.g. ATLAS"><input value={f.code || ''} onChange={set('code')} required maxLength={20} /></Field>
        <Field label="Client"><input value={f.client || ''} onChange={set('client')} /></Field>
        <Field label="Project name" className="span-2"><input value={f.name || ''} onChange={set('name')} required /></Field>
        <label className="check"><input type="checkbox" checked={!!f.billable} onChange={set('billable')} /> Billable</label>
        <label className="check"><input type="checkbox" checked={!!f.active} onChange={set('active')} /> Open for time entry</label>
        {err && <div className="alert alert-error span-2">{err}</div>}
      </form>
    </Modal>
  );
}

export default function Projects() {
  const { data, error, loading, reload } = useFetch('/admin/projects');
  const [edit, setEdit] = useState(null);
  return (
    <div className="page">
      <PageHeader title="Projects" subtitle="Projects employees can log time against."
        actions={<Button variant="primary" icon={Plus} onClick={() => setEdit({})}>New project</Button>} />
      <Card pad={false}>
        {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? <Spinner /> : data.length === 0 ? <Empty icon={FolderKanban} title="No projects yet" /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Code</th><th>Name</th><th>Client</th><th>Type</th><th className="num">Hours logged</th><th>Status</th><th /></tr></thead>
              <tbody>
                {data.map((p) => (
                  <tr key={p.id} className={p.active ? '' : 'row-muted'}>
                    <td><strong>{p.code}</strong></td>
                    <td>{p.name}</td>
                    <td>{p.client || '—'}</td>
                    <td>{p.billable ? <Badge tone="success">Billable</Badge> : <Badge>Non-billable</Badge>}</td>
                    <td className="num">{hrs(p.total_hours)}</td>
                    <td>{p.active ? <Badge tone="brand">Open</Badge> : <Badge>Closed</Badge>}</td>
                    <td className="actions-cell"><IconButton icon={Pencil} label="Edit" onClick={() => setEdit(p)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <ProjectModal open={!!edit} project={edit?.id ? edit : null} onClose={() => setEdit(null)} onDone={reload} />
    </div>
  );
}
