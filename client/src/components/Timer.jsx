import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Play, Square, Trash2, Timer as TimerIcon } from 'lucide-react';
import { useAuth, useToast } from '../context.jsx';
import { Button, IconButton } from './ui.jsx';
import EntryModal from './EntryModal.jsx';
import { iso } from '../lib/format.js';

/*
 * A live work timer. It survives page reloads (kept in this browser's storage, per user),
 * and when stopped it opens the time-entry dialog pre-filled with the elapsed time.
 */

const TimerCtx = createContext(null);
const keyFor = (uid) => `tt_timer_${uid}`;

function load(uid) {
  try {
    const raw = localStorage.getItem(keyFor(uid));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function save(uid, v) {
  try {
    if (v) localStorage.setItem(keyFor(uid), JSON.stringify(v));
    else localStorage.removeItem(keyFor(uid));
  } catch {
    /* storage unavailable: the timer still works until reload */
  }
}

export function TimerProvider({ children }) {
  const { user, meta } = useAuth();
  const toast = useToast();
  const [running, setRunning] = useState(null);
  const [pending, setPending] = useState(null); // { date, initial }

  useEffect(() => {
    setRunning(user ? load(user.id) : null);
  }, [user]);

  const persist = useCallback((v) => {
    setRunning(v);
    if (user) save(user.id, v);
  }, [user]);

  const start = useCallback((opts = {}) => {
    if (running) return;
    persist({
      startedAt: Date.now(),
      project_id: opts.project_id || meta?.projects[0]?.id,
      activity: opts.activity || meta?.activities[0],
      description: opts.description || '',
    });
    toast.info('Timer started — stop it when you finish to log the time.');
  }, [running, persist, meta, toast]);

  const update = useCallback((fields) => running && persist({ ...running, ...fields }), [running, persist]);

  const stop = useCallback(() => {
    if (!running) return;
    const hours = Math.max(0.25, Math.round(((Date.now() - running.startedAt) / 3600000) * 4) / 4);
    setPending({
      date: iso(new Date(running.startedAt)),
      initial: { project_id: running.project_id, activity: running.activity, description: running.description, hours },
    });
  }, [running]);

  const discard = useCallback(() => {
    persist(null);
    toast.info('Timer discarded');
  }, [persist, toast]);

  return (
    <TimerCtx.Provider value={{ running, start, stop, update, discard }}>
      {children}
      {pending && (
        <EntryModal
          open
          date={pending.date}
          initial={pending.initial}
          onClose={() => setPending(null)}
          onSaved={() => persist(null)}
        />
      )}
    </TimerCtx.Provider>
  );
}

export const useTimer = () => useContext(TimerCtx);

export function useElapsed(running) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  return running ? Math.max(0, Math.floor((now - running.startedAt) / 1000)) : 0;
}

const pad = (n) => String(n).padStart(2, '0');
export const clock = (s) => `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;

/** Compact timer shown in the top bar while running. */
export function TimerPill() {
  const { running, stop } = useTimer();
  const secs = useElapsed(running);
  if (!running) return null;
  return (
    <button className="timer-pill" onClick={stop} title="Stop timer and log time">
      <span className="live-dot" />
      {clock(secs)}
      <Square size={13} fill="currentColor" />
    </button>
  );
}

/** Timer panel shown beside today's hours on the dashboard. */
export function TimerCard() {
  const { meta } = useAuth();
  const { running, start, stop, update, discard } = useTimer();
  const secs = useElapsed(running);
  const [draft, setDraft] = useState({ project_id: '', activity: '' });
  useEffect(() => {
    if (meta && !draft.project_id) setDraft({ project_id: String(meta.projects[0]?.id || ''), activity: meta.activities[0] });
  }, [meta, draft.project_id]);

  const cur = running || draft;
  const setField = (k) => (e) => {
    const v = k === 'project_id' ? Number(e.target.value) : e.target.value;
    if (running) update({ [k]: v });
    else setDraft((d) => ({ ...d, [k]: String(e.target.value) }));
  };
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;

  return (
    <div className="timer-card">
      <div className="timer-head">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {running ? <span className="live-dot" /> : <TimerIcon size={15} />} {running ? 'Tracking time' : 'Work timer'}
        </span>
        {running && <IconButton icon={Trash2} label="Discard timer" onClick={discard} />}
      </div>
      <div className="timer-digits" aria-live="off">
        {pad(h)}:{pad(m)}<small>:{pad(s)}</small>
      </div>
      <select className="plain-select" value={String(cur.project_id || '')} onChange={setField('project_id')} aria-label="Project">
        {meta?.projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
      </select>
      <select className="plain-select" value={cur.activity || ''} onChange={setField('activity')} aria-label="Activity">
        {meta?.activities.map((a) => <option key={a}>{a}</option>)}
      </select>
      {running ? (
        <Button variant="dark" icon={Square} onClick={stop}>Stop and log time</Button>
      ) : (
        <Button variant="default" icon={Play} onClick={() => start({ project_id: Number(draft.project_id), activity: draft.activity })}>Start timer</Button>
      )}
    </div>
  );
}
