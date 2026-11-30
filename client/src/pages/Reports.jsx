import { useState } from 'react';
import { format, startOfMonth, endOfMonth, subMonths, startOfWeek, endOfWeek, subWeeks } from 'date-fns';
import { Download, BarChart3 } from 'lucide-react';
import { api, qs } from '../api.js';
import { useAuth, useFetch, useToast } from '../context.jsx';
import { Button, Card, Field, PageHeader, Spinner, ErrorState, Empty, Stat, Progress, Tabs, StatusBadge } from '../components/ui.jsx';
import { fmtDate, hrs } from '../lib/format.js';

const iso = (d) => format(d, 'yyyy-MM-dd');
const now = new Date();
const PRESETS = [
  { label: 'This week', from: iso(startOfWeek(now, { weekStartsOn: 1 })), to: iso(endOfWeek(now, { weekStartsOn: 1 })) },
  { label: 'Last week', from: iso(startOfWeek(subWeeks(now, 1), { weekStartsOn: 1 })), to: iso(endOfWeek(subWeeks(now, 1), { weekStartsOn: 1 })) },
  { label: 'This month', from: iso(startOfMonth(now)), to: iso(endOfMonth(now)) },
  { label: 'Last month', from: iso(startOfMonth(subMonths(now, 1))), to: iso(endOfMonth(subMonths(now, 1))) },
  { label: 'Last 3 months', from: iso(startOfMonth(subMonths(now, 2))), to: iso(endOfMonth(now)) },
];

export default function Reports() {
  const { user, meta } = useAuth();
  const toast = useToast();
  const [f, setF] = useState({ from: PRESETS[2].from, to: PRESETS[2].to, userId: '', projectId: '', groupBy: user.role === 'employee' ? 'project' : 'user' });
  const [view, setView] = useState('summary');
  const [dl, setDl] = useState(false);
  const query = qs(f);
  const summary = useFetch(view === 'summary' ? `/reports/summary${query}` : null);
  const detail = useFetch(view === 'detail' ? `/reports/detail${query}` : null);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));
  const isReviewer = user.role !== 'employee';

  const exportCsv = async () => {
    setDl(true);
    try {
      await api.download(`/reports/export.csv${query}`, `timesheet_${f.from}_to_${f.to}.csv`);
    } catch (e) {
      toast.error(e);
    } finally {
      setDl(false);
    }
  };

  const s = summary.data;
  const max = s ? Math.max(...s.rows.map((r) => r.hours), 1) : 1;

  return (
    <div className="page">
      <PageHeader title="Reports" subtitle={isReviewer ? 'Hours logged by you and your team.' : 'Hours you have logged.'}
        actions={<Button icon={Download} loading={dl} onClick={exportCsv}>Export CSV</Button>} />

      <Card>
        <div className="filters">
          <Field label="From"><input type="date" value={f.from} onChange={set('from')} /></Field>
          <Field label="To"><input type="date" value={f.to} min={f.from} onChange={set('to')} /></Field>
          {isReviewer && (
            <Field label="Employee">
              <select value={f.userId} onChange={set('userId')}>
                <option value="">Everyone (incl. me)</option>
                <option value={user.id}>Me</option>
                {meta.team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Project">
            <select value={f.projectId} onChange={set('projectId')}>
              <option value="">All projects</option>
              {meta.allProjects.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
            </select>
          </Field>
          <Field label="Group by">
            <select value={f.groupBy} onChange={set('groupBy')}>
              <option value="project">Project</option>
              {isReviewer && <option value="user">Employee</option>}
              <option value="activity">Activity</option>
              <option value="date">Date</option>
            </select>
          </Field>
        </div>
        <div className="presets">
          {PRESETS.map((p) => (
            <button key={p.label} className={`chip ${f.from === p.from && f.to === p.to ? 'on' : ''}`} onClick={() => setF((s2) => ({ ...s2, from: p.from, to: p.to }))}>{p.label}</button>
          ))}
        </div>
      </Card>

      <Tabs value={view} onChange={setView} tabs={[{ value: 'summary', label: 'Summary' }, { value: 'detail', label: 'Detailed entries' }]} />

      {view === 'summary' && (summary.error ? <ErrorState error={summary.error} onRetry={summary.reload} /> : !s ? <Spinner /> : (
        <>
          <div className="stats">
            <Stat label="Total hours" value={hrs(s.total)} icon={BarChart3} />
            <Stat label="Billable" value={hrs(s.billable)} sub={s.total ? `${Math.round((s.billable / s.total) * 100)}% utilisation` : '—'} />
            <Stat label="Non-billable" value={hrs(s.total - s.billable)} />
            <Stat label={`${s.groupBy === 'user' ? 'People' : s.groupBy === 'date' ? 'Days' : s.groupBy === 'activity' ? 'Activities' : 'Projects'}`} value={s.rows.length} />
          </div>
          <Card title={`Hours by ${s.groupBy === 'user' ? 'employee' : s.groupBy}`} pad={false}>
            {s.rows.length === 0 ? <Empty title="No hours in this period" /> : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>{s.groupBy === 'user' ? 'Employee' : s.groupBy[0].toUpperCase() + s.groupBy.slice(1)}</th><th className="bar-col" /><th className="num">Hours</th><th className="num">Billable</th><th className="num">Share</th>{s.groupBy !== 'user' && isReviewer && <th className="num">People</th>}</tr></thead>
                  <tbody>
                    {s.rows.map((r) => (
                      <tr key={r.label}>
                        <td>{s.groupBy === 'date' ? fmtDate(r.label, 'EEE, dd MMM yyyy') : r.label}</td>
                        <td className="bar-col"><Progress value={r.hours} max={max} tone="brand" /></td>
                        <td className="num"><strong>{hrs(r.hours)}</strong></td>
                        <td className="num">{hrs(r.billable)}</td>
                        <td className="num muted">{s.total ? Math.round((r.hours / s.total) * 100) : 0}%</td>
                        {s.groupBy !== 'user' && isReviewer && <td className="num">{r.people}</td>}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td>Total</td><td /><td className="num">{hrs(s.total)}</td><td className="num">{hrs(s.billable)}</td><td className="num">100%</td>{s.groupBy !== 'user' && isReviewer && <td />}</tr></tfoot>
                </table>
              </div>
            )}
          </Card>
        </>
      ))}

      {view === 'detail' && (detail.error ? <ErrorState error={detail.error} onRetry={detail.reload} /> : !detail.data ? <Spinner /> : (
        <Card title={`${detail.data.length} entries${detail.data.length === 2000 ? ' (first 2000 — export CSV for all)' : ''}`} pad={false}>
          {detail.data.length === 0 ? <Empty title="No entries in this period" /> : (
            <div className="table-wrap">
              <table className="table compact">
                <thead><tr><th>Date</th>{isReviewer && <th>Employee</th>}<th>Project</th><th>Activity</th><th>Description</th><th className="num">Hours</th><th>Status</th></tr></thead>
                <tbody>
                  {detail.data.map((r, i) => (
                    <tr key={i}>
                      <td className="nowrap">{fmtDate(r.date, 'dd MMM yyyy')}</td>
                      {isReviewer && <td className="nowrap">{r.employee}</td>}
                      <td className="nowrap"><strong>{r.project_code}</strong></td>
                      <td className="nowrap">{r.activity}</td>
                      <td className="wrap-cell muted">{r.description}</td>
                      <td className="num">{hrs(r.hours)}</td>
                      <td><StatusBadge status={r.status} short /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}
