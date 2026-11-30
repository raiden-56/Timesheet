import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { format, addMonths, parseISO, getDaysInMonth } from 'date-fns';
import { Plus, Plane, ChevronLeft, ChevronRight, XCircle } from 'lucide-react';
import { api, qs } from '../api.js';
import { useAuth, useFetch, useToast } from '../context.jsx';
import {
  Button, IconButton, Card, Modal, Field, PageHeader, StatusBadge, Spinner, ErrorState, Empty, Tabs, ConfirmDialog, Avatar, Progress,
} from '../components/ui.jsx';
import { todayIso, fmtRange, fmtDateTime, days as daysLabel, isWeekendIso } from '../lib/format.js';

function ApplyModal({ open, onClose, balances, onDone }) {
  const { meta } = useAuth();
  const toast = useToast();
  const t = todayIso();
  const [f, setF] = useState({ leave_type_id: '', start_date: t, end_date: t, half: false, half_day: 'first', reason: '' });
  const [preview, setPreview] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setErr('');
      setF({ leave_type_id: String(meta.leaveTypes[0]?.id || ''), start_date: t, end_date: t, half: false, half_day: 'first', reason: '' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const single = f.start_date === f.end_date;
  useEffect(() => {
    if (!open || !f.start_date || !f.end_date || f.end_date < f.start_date) return setPreview(null);
    const id = setTimeout(() => {
      api.post('/leaves/preview', { start_date: f.start_date, end_date: f.end_date, half_day: single && f.half ? f.half_day : null })
        .then(setPreview).catch(() => setPreview(null));
    }, 200);
    return () => clearTimeout(id);
  }, [open, f.start_date, f.end_date, f.half, f.half_day, single]);

  const bal = balances?.find((b) => String(b.leave_type_id) === f.leave_type_id);
  const set = (k) => (e) => setF((s) => {
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    const next = { ...s, [k]: v };
    if (k === 'start_date' && next.end_date < v) next.end_date = v;
    return next;
  });

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await api.post('/leaves', {
        leave_type_id: Number(f.leave_type_id),
        start_date: f.start_date,
        end_date: f.end_date,
        half_day: single && f.half ? f.half_day : null,
        reason: f.reason,
      });
      toast.success('Leave request submitted for approval');
      onDone();
      onClose();
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };

  const over = bal && !bal.unlimited && preview && preview.days > bal.available;

  return (
    <Modal open={open} onClose={onClose} title="Apply for leave"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="leave-form" loading={busy} disabled={over || preview?.days === 0}>Submit request</Button></>}>
      <form id="leave-form" className="form-grid" onSubmit={submit}>
        <Field label="Leave type" className="span-2">
          <div className="type-picker" role="radiogroup" aria-label="Leave type">
            {meta.leaveTypes.map((lt) => {
              const b = balances?.find((x) => x.leave_type_id === lt.id);
              return (
                <button type="button" key={lt.id} role="radio" aria-checked={f.leave_type_id === String(lt.id)}
                  className={`type-opt ${f.leave_type_id === String(lt.id) ? 'on' : ''}`} style={{ '--c': lt.color }}
                  onClick={() => setF((s) => ({ ...s, leave_type_id: String(lt.id) }))}>
                  <strong><i className="dot" style={{ background: lt.color, marginRight: 6 }} />{lt.name}</strong>
                  <span>{b ? (b.unlimited ? 'Unpaid · no limit' : `${b.available} of ${b.allocated} available`) : lt.code}</span>
                </button>
              );
            })}
          </div>
        </Field>
        <Field label="From"><input type="date" value={f.start_date} onChange={set('start_date')} required /></Field>
        <Field label="To"><input type="date" value={f.end_date} min={f.start_date} onChange={set('end_date')} required /></Field>
        {single && (
          <div className="span-2 half-row">
            <label className="check"><input type="checkbox" checked={f.half} onChange={set('half')} /> Half day</label>
            {f.half && (
              <div className="seg sm">
                <button type="button" className={f.half_day === 'first' ? 'on' : ''} onClick={() => setF((s) => ({ ...s, half_day: 'first' }))}>First half</button>
                <button type="button" className={f.half_day === 'second' ? 'on' : ''} onClick={() => setF((s) => ({ ...s, half_day: 'second' }))}>Second half</button>
              </div>
            )}
          </div>
        )}
        {preview && (
          <div className={`span-2 leave-preview ${over ? 'over' : ''}`} key={`${preview.days}-${over}`}>
            <span className="lp-num">{preview.days}</span>
            <span>
              working day{preview.days === 1 ? '' : 's'} of leave
              {preview.holidays.length > 0 && <span className="muted"> · excludes {preview.holidays.map((h) => h.name).join(', ')}</span>}
              {preview.days === 0 && <span> — these dates are weekends or holidays.</span>}
              {over && <span> — exceeds your available balance.</span>}
            </span>
          </div>
        )}
        <Field label="Reason" className="span-2">
          <textarea rows={3} maxLength={500} value={f.reason} onChange={set('reason')} required placeholder="Brief reason for your manager" />
        </Field>
        {err && <div className="alert alert-error span-2">{err}</div>}
      </form>
    </Modal>
  );
}

function TeamCalendar() {
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const { data, error, loading, reload } = useFetch(`/leaves/team${qs({ month })}`);
  const dim = getDaysInMonth(parseISO(`${month}-01`));
  const dates = Array.from({ length: dim }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const today = todayIso();

  const cellFor = useMemo(() => {
    if (!data) return () => null;
    return (uid, d) => data.leaves.find((l) => l.user_id === uid && l.start_date <= d && l.end_date >= d);
  }, [data]);

  return (
    <Card
      title="Team availability"
      actions={
        <div className="cal-nav">
          <IconButton icon={ChevronLeft} label="Previous month" onClick={() => setMonth(format(addMonths(parseISO(`${month}-01`), -1), 'yyyy-MM'))} />
          <strong className="cal-nav-label">{format(parseISO(`${month}-01`), 'MMMM yyyy')}</strong>
          <IconButton icon={ChevronRight} label="Next month" onClick={() => setMonth(format(addMonths(parseISO(`${month}-01`), 1), 'yyyy-MM'))} />
        </div>
      }
      pad={false}
    >
      {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? <Spinner /> : (
        <div className="timeline-wrap">
          <table className="timeline">
            <thead>
              <tr>
                <th className="tl-name">Member</th>
                {dates.map((d) => {
                  const hol = data.holidays.find((h) => h.date === d);
                  return (
                    <th key={d} className={`${isWeekendIso(d) ? 'we' : ''} ${hol ? 'hol' : ''} ${d === today ? 'td' : ''}`} title={hol?.name}>
                      <span>{format(parseISO(d), 'EEEEE')}</span>{Number(d.slice(8))}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {data.members.map((m) => (
                <tr key={m.id}>
                  <td className="tl-name"><div className="person"><Avatar name={m.name} size={24} /> <span>{m.name}</span></div></td>
                  {dates.map((d) => {
                    const l = cellFor(m.id, d);
                    const hol = data.holidays.find((h) => h.date === d);
                    const off = isWeekendIso(d) || hol;
                    return (
                      <td key={d} className={`${isWeekendIso(d) ? 'we' : ''} ${hol ? 'hol' : ''}`}>
                        {l && !off && (
                          <span className={`tl-chip ${l.status === 'pending' ? 'pending' : ''}`} style={{ '--c': l.color }}
                            title={`${m.name}: ${l.type_name}${l.half_day ? ' (half day)' : ''} · ${l.status}`}>
                            {l.code}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small tl-note">Striped chips are pending approval. Shaded columns are weekends and holidays.</p>
        </div>
      )}
    </Card>
  );
}

export default function Leave() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') === 'team' ? 'team' : 'mine');
  const [year, setYear] = useState(Number(todayIso().slice(0, 4)));
  const [apply, setApply] = useState(params.get('apply') === '1');
  const [cancel, setCancel] = useState(null);
  const bal = useFetch(`/leaves/balance${qs({ year })}`);
  const list = useFetch(`/leaves/mine${qs({ year })}`);

  useEffect(() => {
    if (params.get('apply') || params.get('tab')) setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reload = () => { bal.reload(); list.reload(); };
  const today = todayIso();

  return (
    <div className="page">
      <PageHeader title="Leave" subtitle="Apply for leave, track approvals and see who’s away."
        actions={<Button variant="primary" icon={Plus} onClick={() => setApply(true)}>Apply leave</Button>} />

      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'mine', label: 'My leave' }, { value: 'team', label: 'Team calendar' }]} />

      {tab === 'team' ? <TeamCalendar /> : (
        <>
          <div className="year-switch">
            <IconButton icon={ChevronLeft} label="Previous year" onClick={() => setYear((y) => y - 1)} />
            <strong>{year}</strong>
            <IconButton icon={ChevronRight} label="Next year" onClick={() => setYear((y) => y + 1)} />
          </div>
          {bal.error ? <ErrorState error={bal.error} onRetry={bal.reload} /> : !bal.data ? <Spinner /> : (
            <div className="balance-cards">
              {bal.data.map((b) => (
                <div key={b.code} className="bal-card" style={{ '--c': b.color }}>
                  <div className="bal-info">
                    <span className="bal-code">{b.code} · {b.paid ? 'Paid' : 'Unpaid'}</span>
                    <span className="bal-name">{b.name}</span>
                  </div>
                  <div className="bal-num">
                    {b.unlimited ? b.used : b.available}
                    <span>{b.unlimited ? 'days taken' : `of ${b.allocated} days left`}</span>
                  </div>
                  {!b.unlimited && <Progress value={b.used + b.pending} max={b.allocated || 1} tone="neutral" />}
                  <span className="muted small">{b.unlimited ? 'No balance limit' : `${b.used} used · ${b.pending} pending`}</span>
                </div>
              ))}
            </div>
          )}

          <Card title="My requests" pad={false}>
            {list.error ? <ErrorState error={list.error} onRetry={list.reload} /> : !list.data ? <Spinner /> : list.data.length === 0 ? (
              <Empty icon={Plane} title={`No leave requests in ${year}`}>Use “Apply leave” to request time off.</Empty>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Type</th><th>Dates</th><th className="num">Days</th><th>Reason</th><th>Status</th><th>Applied</th><th /></tr></thead>
                  <tbody>
                    {list.data.map((l) => (
                      <tr key={l.id}>
                        <td><span className="type-pill" style={{ '--c': l.color }}>{l.code}</span> {l.type_name}</td>
                        <td>{fmtRange(l.start_date, l.end_date)}{l.half_day ? <span className="muted"> · {l.half_day} half</span> : ''}</td>
                        <td className="num">{l.days}</td>
                        <td className="wrap-cell">{l.reason}{l.review_comment && <div className="muted small">“{l.review_comment}” — {l.reviewer_name}</div>}</td>
                        <td><StatusBadge status={l.status} /></td>
                        <td className="muted small nowrap">{fmtDateTime(l.applied_at)}</td>
                        <td className="actions-cell">
                          {(l.status === 'pending' || (l.status === 'approved' && l.start_date > today)) && (
                            <Button size="sm" variant="ghost" icon={XCircle} onClick={() => setCancel(l)}>Cancel</Button>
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

      <ApplyModal open={apply} onClose={() => setApply(false)} balances={bal.data} onDone={reload} />
      <ConfirmDialog
        open={!!cancel}
        onClose={() => setCancel(null)}
        title="Cancel leave request"
        message={cancel && `Cancel ${cancel.type_name} for ${fmtRange(cancel.start_date, cancel.end_date)}?${cancel.status === 'approved' ? ' Your manager will be notified.' : ''}`}
        confirmLabel="Cancel leave"
        danger
        onConfirm={async () => {
          try {
            await api.post(`/leaves/${cancel.id}/cancel`);
            toast.success('Leave cancelled');
            reload();
          } catch (e) {
            toast.error(e);
            throw e;
          }
        }}
      />
    </div>
  );
}
