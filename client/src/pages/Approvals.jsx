import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, XCircle, Eye, CheckSquare, Inbox } from 'lucide-react';
import { api, qs } from '../api.js';
import { useFetch, useToast } from '../context.jsx';
import { Button, Card, Modal, PageHeader, StatusBadge, Spinner, ErrorState, Empty, Tabs, ConfirmDialog, Avatar, Badge } from '../components/ui.jsx';
import { addDaysIso, fmtDay, fmtRange, fmtDateTime, hrs, days as daysLabel } from '../lib/format.js';

function WeekDetail({ id, onClose, onDecide }) {
  const { data, error, loading } = useFetch(id ? `/approvals/timesheets/${id}` : null);
  const byDay = {};
  for (const e of data?.entries || []) (byDay[e.date] ||= []).push(e);
  const byProject = {};
  for (const e of data?.entries || []) byProject[e.project_code] = (byProject[e.project_code] || 0) + e.hours;
  const w = data?.week;
  return (
    <Modal open={!!id} onClose={onClose} width={760}
      title={w ? `${w.user_name} · ${fmtRange(w.week_start, addDaysIso(w.week_start, 6))}` : 'Timesheet'}
      footer={w?.status === 'submitted' && (
        <>
          <Button icon={XCircle} variant="danger-ghost" onClick={() => onDecide('reject', w)}>Reject</Button>
          <Button icon={CheckCircle2} variant="primary" onClick={() => onDecide('approve', w)}>Approve {hrs(w.total_hours)}</Button>
        </>
      )}>
      {error ? <ErrorState error={error} /> : loading || !data ? <Spinner /> : (
        <div className="week-detail">
          <div className="wd-summary">
            <div><span className="muted small">Total</span><strong>{hrs(w.total_hours)}</strong></div>
            {Object.entries(byProject).map(([p, h]) => <div key={p}><span className="muted small">{p}</span><strong>{hrs(h)}</strong></div>)}
          </div>
          {w.note && <div className="alert alert-info">Note from employee: “{w.note}”</div>}
          {data.leaves.map((l, i) => <div key={i} className="alert alert-muted">On {l.name}: {fmtRange(l.start_date, l.end_date)}{l.half_day ? ' (half day)' : ''}</div>)}
          {Array.from({ length: 7 }, (_, i) => addDaysIso(w.week_start, i)).map((d) => {
            const list = byDay[d] || [];
            const hol = data.holidays.find((h) => h.date === d);
            const total = list.reduce((s, e) => s + e.hours, 0);
            return (
              <div key={d} className="wd-day">
                <div className="wd-day-head">
                  <strong>{fmtDay(d)}</strong>
                  {hol && <Badge tone="info">{hol.name}</Badge>}
                  <span className="wd-day-total">{hrs(total)}</span>
                </div>
                {list.length === 0 ? <div className="muted small wd-none">No entries</div> : (
                  <table className="table compact">
                    <tbody>
                      {list.map((e) => (
                        <tr key={e.id}>
                          <td className="nowrap"><strong>{e.project_code}</strong></td>
                          <td className="nowrap">{e.activity}</td>
                          <td className="wrap-cell muted">{e.description}</td>
                          <td className="num nowrap">{e.start_time ? <span className="muted small">{e.start_time}–{e.end_time} </span> : null}{hrs(e.hours)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}

export default function Approvals() {
  const toast = useToast();
  const [status, setStatus] = useState('submitted');
  const { data, error, loading, reload } = useFetch(`/approvals${qs({ status })}`);
  const counts = useFetch('/approvals/counts', [data]);
  const [view, setView] = useState(null);
  const [decide, setDecide] = useState(null);
  const [selT, setSelT] = useState(new Set());
  const [selL, setSelL] = useState(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const pending = status === 'submitted';

  const toggle = (set, setter, id) => {
    const n = new Set(set);
    n.has(id) ? n.delete(id) : n.add(id);
    setter(n);
  };

  const doDecide = async (comment) => {
    const { kind, action, item } = decide;
    try {
      await api.post(`/approvals/${kind}/${item.id}`, { action, comment: comment || undefined });
      toast.success(`${kind === 'timesheets' ? 'Timesheet' : 'Leave'} ${action === 'approve' ? 'approved' : 'rejected'}`);
      setView(null);
      setSelT(new Set());
      setSelL(new Set());
      reload();
    } catch (e) {
      toast.error(e);
      throw e;
    }
  };

  const bulk = async () => {
    setBulkBusy(true);
    try {
      const r = await api.post('/approvals/bulk-approve', { timesheets: [...selT], leaves: [...selL] });
      toast.success(`Approved ${r.approved} item(s)`);
      if (r.failed.length) toast.error(`${r.failed.length} couldn’t be approved: ${r.failed[0].error}`);
      setSelT(new Set());
      setSelL(new Set());
      reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBulkBusy(false);
    }
  };

  const nSel = selT.size + selL.size;
  const pendingCount = pending && data ? data.timesheets.length + data.leaves.length : null;
  const prevCount = useRef(null);
  useEffect(() => {
    prevCount.current = pendingCount;
  }, [pendingCount]);
  useEffect(() => { prevCount.current = null; }, [status]);

  return (
    <div className="page">
      <PageHeader title="Approvals" subtitle="Review timesheets and leave requests from your team."
        actions={pending && nSel > 0 && <Button variant="primary" icon={CheckSquare} loading={bulkBusy} onClick={bulk}>Approve selected ({nSel})</Button>} />
      <Tabs value={status} onChange={(s) => { setStatus(s); setSelT(new Set()); setSelL(new Set()); }}
        tabs={[
          { value: 'submitted', label: 'Pending', count: counts.data?.total },
          { value: 'approved', label: 'Approved' },
          { value: 'rejected', label: 'Rejected' },
        ]} />

      {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? <Spinner /> : pendingCount === 0 ? (
        <Card>
          <div className="inbox-zero">
            <span className="iz-icon"><CheckCircle2 size={24} /></span>
            <strong>Nothing to review</strong>
            <p className="muted">Every timesheet and leave request from your team has been reviewed.</p>
          </div>
        </Card>
      ) : (
        <>
          <Card title={`Timesheets (${data.timesheets.length})`} pad={false}>
            {data.timesheets.length === 0 ? <Empty icon={Inbox} title={pending ? 'No timesheets waiting for you' : 'Nothing here yet'} /> : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      {pending && <th className="check-col"><input type="checkbox" aria-label="Select all timesheets"
                        checked={selT.size === data.timesheets.length}
                        onChange={(e) => setSelT(e.target.checked ? new Set(data.timesheets.map((t) => t.id)) : new Set())} /></th>}
                      <th>Employee</th><th>Week</th><th className="num">Hours</th><th>{pending ? 'Submitted' : 'Reviewed'}</th><th>Status</th><th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.timesheets.map((t) => (
                      <tr key={t.id}>
                        {pending && <td className="check-col"><input type="checkbox" aria-label={`Select ${t.user_name}`} checked={selT.has(t.id)} onChange={() => toggle(selT, setSelT, t.id)} /></td>}
                        <td><div className="person"><Avatar name={t.user_name} size={28} /><div><div>{t.user_name}</div><div className="muted small">{t.emp_code} · {t.designation}</div></div></div></td>
                        <td className="nowrap">{fmtRange(t.week_start, addDaysIso(t.week_start, 6))}</td>
                        <td className="num"><strong>{hrs(t.total_hours)}</strong></td>
                        <td className="muted small nowrap">{fmtDateTime(pending ? t.submitted_at : t.reviewed_at)}{!pending && t.reviewer_name ? ` · ${t.reviewer_name}` : ''}</td>
                        <td><StatusBadge status={t.status} short />{t.review_comment && <div className="muted small">“{t.review_comment}”</div>}</td>
                        <td className="actions-cell">
                          <Button size="sm" variant="ghost" icon={Eye} onClick={() => setView(t.id)}>View</Button>
                          {pending && (
                            <>
                              <Button size="sm" variant="ghost-success" icon={CheckCircle2} onClick={() => setDecide({ kind: 'timesheets', action: 'approve', item: t })}>Approve</Button>
                              <Button size="sm" variant="danger-ghost" icon={XCircle} onClick={() => setDecide({ kind: 'timesheets', action: 'reject', item: t })}>Reject</Button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title={`Leave requests (${data.leaves.length})`} pad={false}>
            {data.leaves.length === 0 ? <Empty icon={Inbox} title={pending ? 'No leave requests waiting for you' : 'Nothing here yet'} /> : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      {pending && <th className="check-col"><input type="checkbox" aria-label="Select all leave requests"
                        checked={selL.size === data.leaves.length}
                        onChange={(e) => setSelL(e.target.checked ? new Set(data.leaves.map((t) => t.id)) : new Set())} /></th>}
                      <th>Employee</th><th>Type</th><th>Dates</th><th className="num">Days</th><th>Reason</th><th>Status</th><th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.leaves.map((l) => (
                      <tr key={l.id}>
                        {pending && <td className="check-col"><input type="checkbox" aria-label={`Select ${l.user_name}`} checked={selL.has(l.id)} onChange={() => toggle(selL, setSelL, l.id)} /></td>}
                        <td><div className="person"><Avatar name={l.user_name} size={28} /><div><div>{l.user_name}</div><div className="muted small">{l.emp_code}</div></div></div></td>
                        <td><span className="type-pill" style={{ '--c': l.color }}>{l.code}</span> {l.type_name}</td>
                        <td className="nowrap">{fmtRange(l.start_date, l.end_date)}{l.half_day ? <span className="muted"> · {l.half_day} half</span> : ''}</td>
                        <td className="num">{l.days}</td>
                        <td className="wrap-cell">{l.reason}</td>
                        <td><StatusBadge status={l.status} />{l.review_comment && <div className="muted small">“{l.review_comment}”</div>}</td>
                        <td className="actions-cell">
                          {pending && (
                            <>
                              <Button size="sm" variant="ghost-success" icon={CheckCircle2} onClick={() => setDecide({ kind: 'leaves', action: 'approve', item: l })}>Approve</Button>
                              <Button size="sm" variant="danger-ghost" icon={XCircle} onClick={() => setDecide({ kind: 'leaves', action: 'reject', item: l })}>Reject</Button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      <WeekDetail id={view} onClose={() => setView(null)} onDecide={(action, w) => setDecide({ kind: 'timesheets', action, item: w })} />
      <ConfirmDialog
        open={!!decide}
        onClose={() => setDecide(null)}
        title={decide ? `${decide.action === 'approve' ? 'Approve' : 'Reject'} ${decide.kind === 'timesheets' ? 'timesheet' : 'leave request'}` : ''}
        message={decide && (decide.kind === 'timesheets'
          ? `${decide.item.user_name} · ${hrs(decide.item.total_hours)} for ${fmtRange(decide.item.week_start, addDaysIso(decide.item.week_start, 6))}`
          : `${decide.item.user_name} · ${daysLabel(decide.item.days)} of ${decide.item.type_name} (${fmtRange(decide.item.start_date, decide.item.end_date)})`)}
        confirmLabel={decide?.action === 'approve' ? 'Approve' : 'Reject'}
        danger={decide?.action === 'reject'}
        withComment
        commentLabel={decide?.action === 'reject' ? 'Reason for rejection' : 'Comment'}
        commentRequired={decide?.action === 'reject'}
        onConfirm={doDecide}
      />
    </div>
  );
}
