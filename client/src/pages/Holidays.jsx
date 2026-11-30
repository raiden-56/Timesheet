import { useState } from 'react';
import { format, parseISO, differenceInCalendarDays } from 'date-fns';
import { Plus, Pencil, Trash2, ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react';
import { api, qs } from '../api.js';
import { useAuth, useFetch, useToast } from '../context.jsx';
import { Button, IconButton, Card, Modal, Field, PageHeader, Spinner, ErrorState, Empty, Badge, ConfirmDialog } from '../components/ui.jsx';
import { todayIso, isWeekendIso } from '../lib/format.js';

function HolidayModal({ open, onClose, holiday, onDone, year }) {
  const toast = useToast();
  const [f, setF] = useState({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastOpen, setLastOpen] = useState(false);
  if (open && !lastOpen) {
    setLastOpen(true);
    setErr('');
    setF(holiday ? { ...holiday } : { date: `${year}-01-01`, name: '', type: 'public' });
  }
  if (!open && lastOpen) setLastOpen(false);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const body = { date: f.date, name: f.name, type: f.type };
      if (holiday) await api.put(`/holidays/${holiday.id}`, body);
      else await api.post('/holidays', body);
      toast.success(holiday ? 'Holiday updated' : 'Holiday added');
      onDone();
      onClose();
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title={holiday ? 'Edit holiday' : 'Add holiday'} width={440}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="hol-form" loading={busy}>Save</Button></>}>
      <form id="hol-form" className="form-grid" onSubmit={save}>
        <Field label="Date"><input type="date" value={f.date || ''} onChange={(e) => setF({ ...f, date: e.target.value })} required /></Field>
        <Field label="Type">
          <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
            <option value="public">Public (office closed)</option>
            <option value="optional">Optional / restricted</option>
          </select>
        </Field>
        <Field label="Name" className="span-2"><input value={f.name || ''} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={80} /></Field>
        {err && <div className="alert alert-error span-2">{err}</div>}
      </form>
    </Modal>
  );
}

export default function Holidays() {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user.role === 'admin';
  const [year, setYear] = useState(Number(todayIso().slice(0, 4)));
  const { data, error, loading, reload } = useFetch(`/holidays${qs({ year })}`);
  const [edit, setEdit] = useState(null);
  const [del, setDel] = useState(null);
  const today = todayIso();

  const months = {};
  for (const h of data || []) (months[h.date.slice(0, 7)] ||= []).push(h);
  const next = (data || []).find((h) => h.date >= today);
  const nextIn = next ? differenceInCalendarDays(parseISO(next.date), parseISO(today)) : null;
  const publicCount = (data || []).filter((h) => h.type === 'public').length;
  const weekdayCount = (data || []).filter((h) => h.type === 'public' && !isWeekendIso(h.date)).length;

  return (
    <div className="page">
      <PageHeader
        title="Holiday calendar"
        subtitle={data ? `${publicCount} public holidays in ${year} · ${weekdayCount} fall on working days` : ' '}
        actions={isAdmin && <Button variant="primary" icon={Plus} onClick={() => setEdit({})}>Add holiday</Button>}
      />
      <div className="year-switch">
        <IconButton icon={ChevronLeft} label="Previous year" onClick={() => setYear((y) => y - 1)} />
        <strong>{year}</strong>
        <IconButton icon={ChevronRight} label="Next year" onClick={() => setYear((y) => y + 1)} />
      </div>
      {next && (
        <div className="next-holiday">
          <span className="nh-count">{nextIn === 0 ? 'Today' : nextIn}</span>
          <span className="nh-text">
            <span>{nextIn === 0 ? 'Enjoy the day off' : nextIn === 1 ? 'day until the next holiday' : 'days until the next holiday'}</span>
            <strong>{next.name}</strong>
            <span>{format(parseISO(next.date), 'EEEE, dd MMMM yyyy')}</span>
          </span>
        </div>
      )}
      {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? <Spinner /> : data.length === 0 ? (
        <Card><Empty icon={CalendarDays} title={`No holidays published for ${year}`}>{isAdmin ? 'Add the company holiday list for this year.' : 'Your administrator hasn’t published the list yet.'}</Empty></Card>
      ) : (
        <div className="holiday-grid">
          {Object.entries(months).map(([m, list]) => (
            <Card key={m} title={format(parseISO(`${m}-01`), 'MMMM')}>
              <ul className="holiday-list">
                {list.map((h) => (
                  <li key={h.id} className={h.date < today ? 'past' : h.id === next?.id ? 'next' : ''}>
                    <span className="hd-date"><span>{format(parseISO(h.date), 'EEE')}</span><strong>{format(parseISO(h.date), 'dd')}</strong></span>
                    <span className="hd-name">
                      {h.name}
                      <span className="hd-meta">
                        {h.type === 'optional' ? <Badge tone="info">Optional</Badge> : <Badge tone="brand">Public</Badge>}
                        {isWeekendIso(h.date) && <Badge>Weekend</Badge>}
                      </span>
                    </span>
                    {isAdmin && (
                      <span className="row-actions">
                        <IconButton icon={Pencil} label="Edit" onClick={() => setEdit(h)} />
                        <IconButton icon={Trash2} label="Delete" className="danger" onClick={() => setDel(h)} />
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
      <HolidayModal open={!!edit} holiday={edit?.id ? edit : null} onClose={() => setEdit(null)} onDone={reload} year={year} />
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} title="Delete holiday" danger confirmLabel="Delete"
        message={del && `Delete “${del.name}” on ${format(parseISO(del.date), 'dd MMM yyyy')}? Leave calculations will treat it as a working day.`}
        onConfirm={async () => {
          try { await api.del(`/holidays/${del.id}`); toast.success('Holiday deleted'); reload(); } catch (e) { toast.error(e); throw e; }
        }} />
    </div>
  );
}
