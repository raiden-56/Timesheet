import { useEffect, useMemo, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { api } from '../api.js';
import { useAuth, useToast, emitDataChanged } from '../context.jsx';
import { Button, Modal, Field } from './ui.jsx';
import { fmtDay, hrs } from '../lib/format.js';

const fmtH = (n) => (Number.isFinite(n) ? n.toFixed(2) : '');
const clamp = (n) => Math.min(24, Math.max(0.25, Math.round(n * 4) / 4));

/**
 * Create or edit a time entry.
 * `entry` edits an existing one; `initial` pre-fills a new one (e.g. from the timer).
 * `dayHours` is what is already logged that day (excluding `entry`), used for the running total.
 */
export default function EntryModal({ open, onClose, date, entry, initial, onSaved, dayHours }) {
  const { meta } = useAuth();
  const toast = useToast();
  const target = meta.settings.daily_target_hours;
  const [f, setF] = useState({ project_id: '', activity: '', hours: '', start_time: '', end_time: '', description: '' });
  const [mode, setMode] = useState('hours');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErr('');
    if (entry) {
      setF({
        project_id: String(entry.project_id),
        activity: entry.activity,
        hours: fmtH(entry.hours),
        start_time: entry.start_time || '',
        end_time: entry.end_time || '',
        description: entry.description || '',
      });
      setMode(entry.start_time ? 'time' : 'hours');
    } else {
      const remaining = dayHours !== undefined ? Math.max(0, target - dayHours) : 0;
      setF({
        project_id: String(initial?.project_id || meta.projects[0]?.id || ''),
        activity: initial?.activity || meta.activities[0],
        hours: initial?.hours ? fmtH(initial.hours) : remaining > 0 ? fmtH(remaining) : '',
        start_time: '',
        end_time: '',
        description: initial?.description || '',
      });
      setMode('hours');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entry, initial]);

  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));
  const step = (d) => setF((s) => ({ ...s, hours: fmtH(clamp((Number(s.hours) || 0) + d)) }));

  const timeHours = useMemo(() => {
    if (!f.start_time || !f.end_time) return null;
    const [a, b] = [f.start_time, f.end_time].map((t) => t.split(':').map(Number));
    const m = b[0] * 60 + b[1] - (a[0] * 60 + a[1]);
    return m > 0 ? Math.round((m / 60) * 4) / 4 : null;
  }, [f.start_time, f.end_time]);

  const thisEntry = mode === 'time' ? timeHours || 0 : Number(f.hours) || 0;
  const project = meta.projects.find((p) => String(p.id) === f.project_id);

  const save = async (e) => {
    e.preventDefault();
    setErr('');
    if (mode === 'time' && !timeHours) return setErr('End time must be after start time');
    const body = {
      date,
      project_id: Number(f.project_id),
      activity: f.activity,
      description: f.description.trim() || null,
      ...(mode === 'time'
        ? { start_time: f.start_time, end_time: f.end_time }
        : { hours: Number(f.hours), start_time: null, end_time: null }),
    };
    setBusy(true);
    try {
      if (entry) await api.put(`/timesheet/entries/${entry.id}`, body);
      else await api.post('/timesheet/entries', body);
      toast.success(entry ? 'Entry updated' : `${hrs(thisEntry)} logged on ${project?.code}`);
      onSaved?.();
      emitDataChanged();
      onClose();
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };

  const total = dayHours !== undefined ? dayHours + thisEntry : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={520}
      title={`${entry ? 'Edit entry' : 'Log time'} · ${date ? fmtDay(date) : ''}`}
      footer={
        <>
          {total !== null && (
            <span className="log-summary">
              Day total <span className={`fig ${total > target ? 'over' : ''}`}>{fmtH(total)}</span> of <span className="fig">{fmtH(target)}</span>
            </span>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} type="submit" form="entry-form">{entry ? 'Save' : 'Add entry'}</Button>
        </>
      }
    >
      <form id="entry-form" onSubmit={save} className="log-form">
        <div className="log-row">
          <Field label="Project">
            <select value={f.project_id} onChange={set('project_id')} required>
              {meta.projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
            </select>
            {project && <span className="project-hint">{project.client || 'Internal'} · {project.billable ? 'Billable' : 'Non-billable'}</span>}
          </Field>
          <Field label="Activity">
            <select value={f.activity} onChange={set('activity')} required>
              {meta.activities.map((a) => <option key={a}>{a}</option>)}
            </select>
          </Field>
        </div>

        {mode === 'hours' ? (
          <div className="field">
            <span className="field-label">
              Hours
              <button type="button" className="mode-link" onClick={() => setMode('time')}>Use start and end time</button>
            </span>
            <div className="hours-box">
              <button type="button" onClick={() => step(-0.25)} aria-label="Decrease by 15 minutes"><Minus size={16} /></button>
              <input type="number" min="0.25" max="24" step="0.25" value={f.hours} onChange={set('hours')}
                onBlur={() => f.hours && setF((s) => ({ ...s, hours: fmtH(clamp(Number(s.hours))) }))}
                required aria-label="Hours worked" placeholder="0.00" />
              <button type="button" onClick={() => step(0.25)} aria-label="Increase by 15 minutes"><Plus size={16} /></button>
            </div>
            <div className="hours-presets">
              {[1, 2, 4, 6, 8].map((h) => (
                <button type="button" key={h} className={`chip ${Number(f.hours) === h ? 'on' : ''}`} onClick={() => setF((s) => ({ ...s, hours: fmtH(h) }))}>
                  {h}h
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="field">
            <span className="field-label">
              Start and end time
              <button type="button" className="mode-link" onClick={() => setMode('hours')}>Enter hours instead</button>
            </span>
            <div className="time-pair">
              <input type="time" value={f.start_time} onChange={set('start_time')} required aria-label="Start time" />
              <span className="sep">to</span>
              <input type="time" value={f.end_time} onChange={set('end_time')} required aria-label="End time" />
            </div>
            <span className="time-calc">
              {timeHours ? <>Logs <span className="fig">{fmtH(timeHours)}</span> hours</> : 'Rounded to the nearest 15 minutes'}
            </span>
          </div>
        )}

        <Field label="Description" hint="Optional">
          <textarea rows={3} maxLength={500} value={f.description} onChange={set('description')} placeholder="What you worked on, e.g. Order API pagination fix" />
        </Field>
        {err && <div className="alert alert-error">{err}</div>}
      </form>
    </Modal>
  );
}
