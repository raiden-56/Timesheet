import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { format, addMonths, parseISO, getISOWeek } from 'date-fns';
import { ChevronLeft, ChevronRight, Plus, Pencil, Trash2, Copy, Send, Undo2, CalendarRange, Play, Flag, Plane } from 'lucide-react';
import { api, qs } from '../api.js';
import { useAuth, useToast, useDataChanged } from '../context.jsx';
import { Button, IconButton, Modal, Field, StatusBadge, Spinner, ErrorState, ConfirmDialog, PageHeader } from '../components/ui.jsx';
import EntryModal from '../components/EntryModal.jsx';
import { useTimer } from '../components/Timer.jsx';
import { todayIso, addDaysIso, weekStartIso, isWeekendIso, fmtDay, fmtRange } from '../lib/format.js';
import { projectColorMap, splitByProject } from '../lib/colors.js';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const h2 = (n) => (Number(n) || 0).toFixed(2);
const STATUS_TEXT = { approved: 'Approved', submitted: 'Pending', rejected: 'Returned', draft: 'Draft' };

function CopyDayModal({ open, onClose, to, onDone }) {
  const toast = useToast();
  const [from, setFrom] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open || !to) return;
    let d = addDaysIso(to, -1);
    while (isWeekendIso(d)) d = addDaysIso(d, -1);
    setFrom(d);
  }, [open, to]);
  const go = async () => {
    setBusy(true);
    try {
      const r = await api.post('/timesheet/entries/copy-day', { from, to });
      toast.success(`Copied ${r.copied} entr${r.copied === 1 ? 'y' : 'ies'}`);
      onDone();
      onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Copy entries from another day" width={420}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={go}>Copy to {to && fmtDay(to)}</Button></>}>
      <Field label="Copy from"><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></Field>
    </Modal>
  );
}

/** Coloured segments, one per project, scaled against `scale` hours. */
function Segments({ parts, scale, colors, className }) {
  return (
    <span className={className}>
      {parts.map((p) => (
        <span key={p.code} title={`${p.code} ${h2(p.hours)} h`} style={{ width: `${(p.hours / scale) * 100}%`, background: colors[p.code] }} />
      ))}
    </span>
  );
}

export default function Timesheet() {
  const { meta } = useAuth();
  const toast = useToast();
  const timer = useTimer();
  const [params, setParams] = useSearchParams();
  const today = todayIso();
  const [month, setMonth] = useState(params.get('date')?.slice(0, 7) || params.get('month') || today.slice(0, 7));
  const [selected, setSelected] = useState(params.get('date') || today);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [modal, setModal] = useState(null);
  const [copyOpen, setCopyOpen] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const gridRef = useRef(null);
  const target = meta.settings.daily_target_hours;
  const colors = useMemo(() => projectColorMap(meta.allProjects), [meta.allProjects]);

  const load = () =>
    api
      .get(`/timesheet/calendar${qs({ month })}`)
      .then((d) => { setData(d); setError(null); })
      .catch(setError);
  useDataChanged(load);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);
  useEffect(() => {
    setParams({ month, date: selected }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, month]);

  const index = useMemo(() => {
    if (!data) return null;
    const byDay = {};
    for (const e of data.entries) (byDay[e.date] ||= []).push(e);
    const hol = Object.fromEntries(data.holidays.map((h) => [h.date, h]));
    const leaveOn = (d) => data.leaves.find((l) => l.start_date <= d && l.end_date >= d);
    const week = Object.fromEntries(data.weeks.map((w) => [w.week_start, w]));
    return { byDay, hol, leaveOn, week };
  }, [data]);

  if (error) return <ErrorState error={error} onRetry={load} />;
  if (!data || !index) return <Spinner variant="page" />;

  const rows = [];
  for (let ws = data.from; ws <= data.to; ws = addDaysIso(ws, 7)) {
    rows.push({ ws, days: Array.from({ length: 7 }, (_, i) => addDaysIso(ws, i)) });
  }
  const dayHours = (d) => (index.byDay[d] || []).reduce((s, e) => s + e.hours, 0);
  const isWorkday = (d) => !isWeekendIso(d) && index.hol[d]?.type !== 'public';

  // Month summary
  const monthDates = rows.flatMap((r) => r.days).filter((d) => d.startsWith(month));
  const monthEntries = data.entries.filter((e) => e.date.startsWith(month));
  const monthHours = monthEntries.reduce((s, e) => s + e.hours, 0);
  const monthSplit = splitByProject(monthEntries);
  let expected = 0;
  let missing = 0;
  let leaveDays = 0;
  for (const d of monthDates) {
    if (!isWorkday(d)) continue;
    const lv = index.leaveOn(d);
    if (lv) leaveDays += lv.half_day ? 0.5 : 1;
    if (d > today) continue;
    const off = lv?.status === 'approved' ? (lv.half_day ? 0.5 : 1) : 0;
    expected += (1 - off) * target;
    if (d < today && !lv && dayHours(d) === 0) missing++;
  }

  const selWs = weekStartIso(selected);
  const selWeek = index.week[selWs];
  const weekDays = Array.from({ length: 7 }, (_, i) => addDaysIso(selWs, i));
  const weekTotal = weekDays.reduce((s, d) => s + dayHours(d), 0);
  const locked = selWeek && selWeek.status !== 'rejected';
  const dayEntries = index.byDay[selected] || [];
  const selHol = index.hol[selected];
  const selLeave = index.leaveOn(selected);
  const canEditDay = (d) => {
    const w = index.week[weekStartIso(d)];
    const lv = index.leaveOn(d);
    return !(w && w.status !== 'rejected') && !(d > today && !meta.settings.allow_future_entries) && !(lv?.status === 'approved' && !lv.half_day);
  };
  const isFuture = selected > today && !meta.settings.allow_future_entries;
  const canEdit = canEditDay(selected);
  const selHours = dayHours(selected);
  const selTarget = isWorkday(selected) ? target : 0;

  const changeMonth = (delta) => setMonth(format(addMonths(parseISO(`${month}-01`), delta), 'yyyy-MM'));
  const pick = (d) => {
    setSelected(d);
    if (!d.startsWith(month)) setMonth(d.slice(0, 7));
  };
  const quickAdd = (e, d) => {
    e.stopPropagation();
    pick(d);
    setModal({});
  };

  const onGridKey = (e) => {
    const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (moves[e.key]) {
      e.preventDefault();
      const next = addDaysIso(selected, moves[e.key]);
      pick(next);
      setTimeout(() => gridRef.current?.querySelector(`[data-date="${next}"]`)?.focus(), 30);
    } else if ((e.key === 'Enter' || e.key.toLowerCase() === 'n') && canEdit) {
      e.preventDefault();
      setModal({});
    } else if (e.key.toLowerCase() === 't') {
      pick(today);
    }
  };

  const act = async (fn, ok) => {
    setBusy(true);
    try {
      const r = await fn();
      if (ok) toast.success(typeof ok === 'function' ? ok(r) : ok);
      await load();
      return r;
    } catch (e) {
      toast.error(e);
      throw e;
    } finally {
      setBusy(false);
    }
  };

  const submitWeek = () =>
    setConfirm({
      title: 'Submit week for approval',
      message: `Submit ${h2(weekTotal)} hours for ${fmtRange(selWs, addDaysIso(selWs, 6))}? The week stays read-only unless you withdraw it or it is returned.`,
      confirmLabel: 'Submit week',
      withComment: true,
      commentLabel: 'Note to approver',
      onConfirm: (note) => act(() => api.post('/timesheet/submit', { weekStart: selWs, note: note || undefined }), 'Week submitted for approval'),
    });

  const editing = modal?.entry;
  const modalDayHours = selHours - (editing ? editing.hours : 0);
  const daySplit = splitByProject(dayEntries);

  return (
    <div className="page">
      <PageHeader
        title="Timesheet"
        subtitle="Log hours for each day, then submit the week for approval"
        actions={
          <>
            {!timer.running && <Button icon={Play} onClick={() => timer.start()}>Start timer</Button>}
            <Button icon={Plus} variant="primary" disabled={!canEdit} onClick={() => setModal({})}>Log time</Button>
          </>
        }
      />

      <div className="ts-layout">
        <section className="card cal-card">
          <header className="cal-top">
            <div className="cal-month">
              <h2>{format(parseISO(`${month}-01`), 'MMMM')}</h2>
              <span>{month.slice(0, 4)}</span>
            </div>
            <div className="cal-controls">
              <Button size="sm" onClick={() => pick(today)}>Today</Button>
              <button className="round-btn" onClick={() => changeMonth(-1)} aria-label="Previous month"><ChevronLeft size={18} /></button>
              <button className="round-btn" onClick={() => changeMonth(1)} aria-label="Next month"><ChevronRight size={18} /></button>
            </div>
          </header>

          <div className="cal-stats">
            <div className="cal-stat"><span>Logged</span><strong>{h2(monthHours)}<small>of {h2(expected)} expected</small></strong></div>
            <div className="cal-stat"><span>Days logged</span><strong>{new Set(monthEntries.map((e) => e.date)).size}</strong></div>
            <div className={`cal-stat ${missing ? 'warn' : ''}`}><span>Missing days</span><strong>{missing}</strong></div>
            <div className="cal-stat"><span>Leave</span><strong>{leaveDays}<small>{leaveDays === 1 ? 'day' : 'days'}</small></strong></div>
          </div>

          {monthSplit.length > 0 && (
            <div className="cal-projects">
              <Segments parts={monthSplit} scale={monthHours} colors={colors} className="proj-bar" />
              <div className="proj-legend">
                {monthSplit.map((p) => (
                  <span key={p.code} style={{ '--c': colors[p.code] }}><i />{p.code} <b>{h2(p.hours)}</b></span>
                ))}
              </div>
            </div>
          )}

          <div className="cal-grid" role="grid" aria-label="Timesheet calendar" ref={gridRef} onKeyDown={onGridKey}>
            {WEEKDAYS.map((d, i) => <div key={d} className={`cal-dow ${i > 4 ? 'we' : ''}`} role="columnheader">{d}</div>)}
            <div className="cal-dow cal-week-h" role="columnheader">Week</div>
            {rows.map(({ ws, days }) => {
              const w = index.week[ws];
              const total = days.reduce((s, d) => s + dayHours(d), 0);
              const status = w ? w.status : total > 0 ? 'draft' : null;
              return [
                ...days.map((d) => {
                  const entries = index.byDay[d] || [];
                  const h = dayHours(d);
                  const hol = index.hol[d];
                  const lv = index.leaveOn(d);
                  const weekend = isWeekendIso(d);
                  const future = d > today;
                  const workday = isWorkday(d) && !(lv && !lv.half_day);
                  const short = workday && !future && h > 0 && h < target;
                  const isMissing = workday && !lv && h === 0 && d < today;
                  const cls = [
                    'tile',
                    weekend && 'weekend',
                    !d.startsWith(month) && 'outside',
                    hol && 'holiday',
                    lv && !hol && 'leave',
                    isMissing && 'missing',
                    d === today && 'today',
                    d === selected && 'selected',
                  ].filter(Boolean).join(' ');
                  return (
                    <div key={d} data-date={d} className={cls} role="gridcell" aria-selected={d === selected}
                      tabIndex={d === selected ? 0 : -1} onClick={() => pick(d)} onDoubleClick={() => canEditDay(d) && setModal({})}
                      style={lv ? { '--c': lv.color } : undefined}
                      aria-label={`${fmtDay(d)}: ${h2(h)} hours${hol ? `, ${hol.name}` : ''}${lv ? `, ${lv.name} ${lv.status}` : ''}${isMissing ? ', nothing logged' : ''}`}>
                      <div className="tile-top">
                        <span className="tile-date">{Number(d.slice(8))}</span>
                        {d === today && <span className="tile-today">Today</span>}
                        {short && <span className="tile-short">−{h2(target - h)}</span>}
                      </div>
                      {canEditDay(d) && (
                        <button className="tile-add" tabIndex={-1} aria-label={`Log time on ${fmtDay(d)}`} onClick={(e) => quickAdd(e, d)}>
                          <Plus size={15} />
                        </button>
                      )}
                      {hol && <div className="tile-tag hol"><Flag size={13} /><span>{hol.name}</span></div>}
                      {lv && (
                        <div className="tile-tag lv"><Plane size={13} /><span>{lv.name}{lv.half_day ? ' · half' : ''}{lv.status === 'pending' ? <em> · pending</em> : null}</span></div>
                      )}
                      {isMissing && <div className="tile-missing">Not logged</div>}
                      {h > 0 && (
                        <>
                          <div className="tile-hours">{h2(h)}<small>h</small></div>
                          <Segments parts={splitByProject(entries)} scale={Math.max(h, target)} colors={colors} className="tile-seg" />
                        </>
                      )}
                    </div>
                  );
                }),
                <div key={`${ws}-w`} className={`week-tile ${ws === selWs ? 'sel' : ''}`}
                  onClick={() => pick(ws === weekStartIso(today) ? today : ws)} role="gridcell" aria-label={`Week of ${fmtDay(ws)}: ${h2(total)} hours`}>
                  <span className={`fig ${total ? '' : 'none'}`}>{total ? h2(total) : '—'}</span>
                  {status && <span className={`pill pill-${status}`}>{STATUS_TEXT[status]}</span>}
                </div>,
              ];
            })}
          </div>
          <div className="cal-legend">
            <span><i className="lg lg-today" /> Today</span>
            <span><i className="lg lg-selected" /> Selected</span>
            <span><i className="lg lg-holiday" /> Holiday</span>
            <span><i className="lg lg-leave" /> Leave</span>
            <span><i className="lg lg-missing" /> Not logged</span>
            <span className="kbd-hint"><kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd> move &nbsp;<kbd>N</kbd> new entry</span>
          </div>
        </section>

        <aside className="ts-side">
          <section className="card">
            <header className="card-head">
              <div className="day-head">
                <h2>{format(parseISO(selected), 'EEEE, d MMMM')}</h2>
                <span className="muted small">Week {getISOWeek(parseISO(selected))}</span>
              </div>
              <div className="card-actions">
                <IconButton icon={Copy} label="Copy entries from another day" disabled={!canEdit} onClick={() => setCopyOpen(true)} />
              </div>
            </header>
            <div className="day-meter">
              <div className="day-meter-top">
                <span className="fig">{h2(selHours)}</span>
                <span className="of">/ {h2(selTarget)} h</span>
              </div>
              <Segments parts={daySplit} scale={Math.max(selHours, selTarget, 1)} colors={colors} className="proj-bar" />
            </div>
            <div className="day-notes">
              {selHol && <div className="alert alert-muted">{selHol.name}{selHol.type === 'optional' ? ' · optional holiday' : ' · public holiday'}</div>}
              {selLeave && (
                <div className="alert alert-leave" style={{ '--c': selLeave.color }}>
                  {selLeave.name}{selLeave.half_day ? ` · ${selLeave.half_day} half` : ''} · {selLeave.status}
                </div>
              )}
              {isFuture && <div className="alert alert-muted">Time can be logged once the day arrives</div>}
              {locked && <div className="alert alert-muted">This week is {selWeek.status === 'submitted' ? 'waiting for approval. Withdraw it to make changes' : 'approved and read-only'}</div>}
              {selWeek?.status === 'rejected' && (
                <div className="alert alert-error">Returned by your manager{selWeek.review_comment ? `: ${selWeek.review_comment}` : ''}</div>
              )}
            </div>
            {dayEntries.length === 0 ? (
              <p className="day-empty">No time logged for this day</p>
            ) : (
              <ul className="entry-list">
                {dayEntries.map((e) => (
                  <li key={e.id} className="entry" style={{ '--c': colors[e.project_code] }}>
                    <span className="entry-swatch" />
                    <div className="entry-main">
                      <div className="entry-top">
                        <span className="entry-project">{e.project_code}</span>
                        <span className="entry-act">{e.activity}</span>
                      </div>
                      {e.description && <p className="entry-desc">{e.description}</p>}
                      {e.start_time && <span className="entry-time">{e.start_time}–{e.end_time}</span>}
                    </div>
                    <div className="entry-side">
                      <span className="fig">{h2(e.hours)}</span>
                      {canEdit && (
                        <div className="entry-actions">
                          <IconButton icon={Pencil} label="Edit entry" onClick={() => setModal({ entry: e })} />
                          <IconButton icon={Trash2} label="Delete entry" className="danger"
                            onClick={() => setConfirm({
                              title: 'Delete entry',
                              message: `Delete ${h2(e.hours)} hours on ${e.project_code} (${e.activity})?`,
                              confirmLabel: 'Delete',
                              danger: true,
                              onConfirm: () => act(() => api.del(`/timesheet/entries/${e.id}`), 'Entry deleted'),
                            })} />
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <button className="day-add" disabled={!canEdit} onClick={() => setModal({})}>
              <Plus size={16} /> Add entry <kbd>N</kbd>
            </button>
          </section>

          <section className="card">
            <header className="card-head">
              <div className="day-head">
                <h2>Week of {fmtRange(selWs, addDaysIso(selWs, 6))}</h2>
                <span className="muted small"><span className="fig">{h2(weekTotal)}</span> hours logged</span>
              </div>
              <StatusBadge status={selWeek?.status || 'draft'} />
            </header>
            <div className="card-body">
              <div className="week-bars">
                {weekDays.map((d) => {
                  const h = dayHours(d);
                  const scale = Math.max(target * 1.15, h, 1);
                  return (
                    <button key={d} className={`wb ${d === selected ? 'on' : ''}`} onClick={() => pick(d)} aria-label={`${fmtDay(d)}: ${h2(h)} hours`}>
                      <span className="wb-col">
                        {splitByProject(index.byDay[d] || []).map((p) => (
                          <span key={p.code} style={{ height: `${(p.hours / scale) * 100}%`, background: colors[p.code] }} />
                        ))}
                      </span>
                      <span className="wb-h">{h ? h2(h) : '—'}</span>
                      <span className="wb-d">{format(parseISO(d), 'EEE')}</span>
                    </button>
                  );
                })}
              </div>
              <div className="week-actions">
                {!locked && selWs <= today && (
                  <Button variant="primary" icon={Send} loading={busy} disabled={weekTotal === 0} onClick={submitWeek}>
                    {selWeek?.status === 'rejected' ? 'Resubmit week' : 'Submit week'}
                  </Button>
                )}
                {selWeek?.status === 'submitted' && (
                  <Button icon={Undo2} loading={busy}
                    onClick={() => setConfirm({
                      title: 'Withdraw submission',
                      message: 'Withdraw this week so you can make changes? You will need to submit it again.',
                      confirmLabel: 'Withdraw',
                      onConfirm: () => act(() => api.post('/timesheet/withdraw', { weekStart: selWs }), 'Submission withdrawn'),
                    })}>
                    Withdraw
                  </Button>
                )}
                {!locked && (
                  <Button icon={CalendarRange} loading={busy}
                    onClick={() => act(() => api.post('/timesheet/entries/copy-week', { weekStart: selWs }),
                      (r) => `Copied ${r.copied} entr${r.copied === 1 ? 'y' : 'ies'} from last week${r.skipped.length ? `, skipped ${r.skipped.length} day${r.skipped.length === 1 ? '' : 's'}` : ''}`).catch(() => {})}>
                    Copy last week
                  </Button>
                )}
              </div>
            </div>
          </section>
        </aside>
      </div>

      <EntryModal open={!!modal} onClose={() => setModal(null)} date={selected} entry={editing} dayHours={modalDayHours} onSaved={load} />
      <CopyDayModal open={copyOpen} onClose={() => setCopyOpen(false)} to={selected} onDone={load} />
      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} {...(confirm || {})} />
    </div>
  );
}
