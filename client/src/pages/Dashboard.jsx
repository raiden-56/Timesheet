import { Link, useNavigate } from 'react-router-dom';
import { format, parseISO, differenceInCalendarDays } from 'date-fns';
import { Clock, Plane, AlertTriangle, ArrowRight, Users } from 'lucide-react';
import { useAuth, useFetch, useDataChanged } from '../context.jsx';
import { Card, Spinner, ErrorState, Stat, StatusBadge, Progress, Button, Empty, Badge, Avatar, PageHeader } from '../components/ui.jsx';
import { RankList, BarChart, Heatmap } from '../components/Charts.jsx';
import { TimerCard } from '../components/Timer.jsx';
import { fmtDate, fmtRange, days as daysLabel } from '../lib/format.js';

const h2 = (n) => (Number(n) || 0).toFixed(2);

function todayMessage(d, target) {
  const weekend = [0, 6].includes(parseISO(d.today).getDay());
  if (weekend) return 'Weekend. Hours logged today count as extra time';
  if (d.todayHours === 0) return `Nothing logged yet. Today's target is ${h2(target)} hours`;
  const left = target - d.todayHours;
  if (left > 0) return `${h2(left)} hours left to reach today's target`;
  return 'Today\'s target is met';
}

export default function Dashboard() {
  const { user } = useAuth();
  const nav = useNavigate();
  const { data, error, loading, reload } = useFetch('/dashboard');
  useDataChanged(reload);
  if (loading && !data) return <Spinner variant="page" />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const d = data;
  const target = d.settings.daily_target_hours;
  const paidAvail = d.balances.filter((b) => !b.unlimited && b.paid).reduce((s, b) => s + b.available, 0);
  const pendingLeave = d.balances.reduce((s, b) => s + b.pending, 0);
  const toDate = (date) => nav(`/timesheet?date=${date}`);
  const weekDiff = d.week.hours - d.week.expected;
  const monthDiff = d.month.hours - d.month.expected;
  const diffText = (n) => (Math.abs(n) < 0.01 ? 'on track' : `${n > 0 ? '+' : '−'}${h2(Math.abs(n))} vs expected`);

  return (
    <div className="page">
      <PageHeader
        title={format(parseISO(d.today), 'EEEE, d MMMM')}
        subtitle={`${user.name} · ${user.designation || user.role}`}
        actions={
          <>
            <Button icon={Plane} onClick={() => nav('/leave?apply=1')}>Apply leave</Button>
            <Button icon={Clock} variant="primary" onClick={() => toDate(d.today)}>Log time</Button>
          </>
        }
      />

      <section className="card today-card">
        <div className="today-main">
          <span className="today-label">Today</span>
          <div className="today-figure">
            <strong>{h2(d.todayHours)}</strong>
            <span>/ {h2(target)} h</span>
          </div>
          <div className="today-track"><span style={{ width: `${Math.min(100, (d.todayHours / target) * 100)}%` }} /></div>
          <p className="today-msg">{todayMessage(d, target)}</p>
        </div>
        <TimerCard />
      </section>

      {(d.missingDays.length > 0 || d.unsubmitted.length > 0 || d.pendingWeeks.some((w) => w.status === 'rejected')) && (
        <div className="alerts-stack">
          {d.pendingWeeks.filter((w) => w.status === 'rejected').map((w) => (
            <Link key={w.week_start} to={`/timesheet?date=${w.week_start}`} className="alert alert-error alert-link">
              <AlertTriangle size={16} />
              <span>Week of {fmtDate(w.week_start, 'd MMM')} was returned{w.review_comment ? `: ${w.review_comment}` : ''}</span>
              <ArrowRight size={16} />
            </Link>
          ))}
          {d.missingDays.length > 0 && (
            <Link to={`/timesheet?date=${d.missingDays[0]}`} className="alert alert-warn alert-link">
              <AlertTriangle size={16} />
              <span>
                Nothing logged on {daysLabel(d.missingDays.length)} this month:{' '}
                {d.missingDays.slice(0, 4).map((x) => fmtDate(x, 'd MMM')).join(', ')}{d.missingDays.length > 4 ? '…' : ''}
              </span>
              <ArrowRight size={16} />
            </Link>
          )}
          {d.unsubmitted.map((w) => (
            <Link key={w.week_start} to={`/timesheet?date=${w.week_start}`} className="alert alert-warn alert-link">
              <AlertTriangle size={16} />
              <span>Week of {fmtDate(w.week_start, 'd MMM')} ({h2(w.hours)} h) is not submitted</span>
              <ArrowRight size={16} />
            </Link>
          ))}
        </div>
      )}

      <div className="stats">
        <Stat label="This week" value={<>{h2(d.week.hours)}<span className="unit">h</span></>}
          sub={`${diffText(weekDiff)} · ${h2(d.week.expectedFull)} for the week`} />
        <Stat label="This month" value={<>{h2(d.month.hours)}<span className="unit">h</span></>}
          sub={`${diffText(monthDiff)} · ${h2(d.month.expected)} expected to date`} />
        <Stat label="Week status" value={<StatusBadge status={d.weekStatus?.status || 'draft'} />}
          sub={`Week of ${fmtRange(d.week.start, d.week.end)}`} />
        <Stat label="Paid leave left" value={<>{paidAvail}<span className="unit">days</span></>}
          sub={pendingLeave ? `${pendingLeave} day(s) waiting for approval` : 'No requests pending'} />
      </div>

      {d.team && (
        <div className="grid-2">
          <Card title="Team" actions={<Link to="/approvals" className="link">Approvals <ArrowRight size={14} /></Link>}>
            <div className="mini-stats">
              <div><span className="mini-num">{d.team.size}</span><span className="muted">People</span></div>
              <div><span className={`mini-num ${d.team.pendingTimesheets ? 'warn' : ''}`}>{d.team.pendingTimesheets}</span><span className="muted">Timesheets to review</span></div>
              <div><span className={`mini-num ${d.team.pendingLeaves ? 'warn' : ''}`}>{d.team.pendingLeaves}</span><span className="muted">Leave requests</span></div>
              <div><span className="mini-num">{d.team.outToday.length}</span><span className="muted">Out today</span></div>
            </div>
            {d.team.outToday.length > 0 && (
              <ul className="simple-list">
                {d.team.outToday.map((o) => (
                  <li key={o.name}><Avatar name={o.name} size={26} /> <span>{o.name}</span> <span className="muted">{o.type_name}{o.half_day ? ' (half day)' : ''} · back after {fmtDate(o.end_date, 'd MMM')}</span></li>
                ))}
              </ul>
            )}
          </Card>
          <Card title={`Last week · ${fmtDate(d.team.lastWeek.start, 'd MMM')}`} pad={false}>
            {d.team.lastWeek.members.length === 0 ? (
              <Empty icon={Users} title="No team members yet" />
            ) : (
              <table className="table compact">
                <thead><tr><th>Employee</th><th className="num">Hours</th><th style={{ width: '22%' }} /><th>Status</th></tr></thead>
                <tbody>
                  {d.team.lastWeek.members.map((m) => (
                    <tr key={m.id}>
                      <td><div className="person"><Avatar name={m.name} size={26} /> {m.name}</div></td>
                      <td className="num"><span className={m.hours < m.expected ? 'text-warn' : ''}>{h2(m.hours)}</span><span className="muted"> / {h2(m.expected)}</span></td>
                      <td><Progress value={m.hours} max={m.expected || 1} tone={m.hours >= m.expected ? 'ok' : 'neutral'} /></td>
                      <td>{m.status ? <StatusBadge status={m.status} short /> : <Badge tone="danger">Not submitted</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      )}

      <div className="grid-3">
        <Card title="Hours per day" className="span-2" actions={<span className="muted small">Last 14 days · click a bar to open the day</span>}>
          <BarChart days={d.recentDays} target={target} onPick={toDate} />
        </Card>
        <Card title={`By project · ${format(parseISO(d.today), 'MMMM')}`}>
          {d.byProject.length === 0 ? <Empty title="No hours this month" /> : (
            <RankList rows={d.byProject.map((p) => ({ key: p.code, label: p.name, value: p.hours }))} />
          )}
        </Card>
      </div>

      <div className="grid-3">
        <Card title="Activity" className="span-2" actions={<span className="muted small">Last 6 months</span>}>
          <Heatmap days={d.heatmap} target={target} onPick={toDate} />
        </Card>
        <Card title="Leave balance" actions={<Link to="/leave" className="link">Leave <ArrowRight size={14} /></Link>}>
          <ul className="rank-list">
            {d.balances.filter((b) => !b.unlimited).map((b) => (
              <li key={b.code} className="rank-row">
                <div className="rank-top">
                  <span className="rank-name"><span className="type-pill" style={{ '--c': b.color, marginRight: 8 }}>{b.code}</span>{b.name}</span>
                  <span className="nowrap"><span className="fig">{b.available}</span><span className="rank-pct">of {b.allocated}</span></span>
                </div>
                <Progress value={b.used + b.pending} max={b.allocated || 1} tone="neutral" />
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid-2">
        <Card title="Upcoming leave" actions={<Link to="/leave" className="link">All requests <ArrowRight size={14} /></Link>}>
          {d.upcomingLeave.length === 0 ? <Empty icon={Plane} title="No upcoming leave" /> : (
            <ul className="simple-list">
              {d.upcomingLeave.map((l) => (
                <li key={l.id}>
                  <span className="type-pill" style={{ '--c': l.color }}>{l.type_name}</span>
                  <span>{fmtRange(l.start_date, l.end_date)}</span>
                  <span className="muted">{daysLabel(l.days)}</span>
                  <StatusBadge status={l.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Upcoming holidays" actions={<Link to="/holidays" className="link">Calendar <ArrowRight size={14} /></Link>}>
          {d.upcomingHolidays.length === 0 ? <Empty title="No upcoming holidays" /> : (
            <ul className="holiday-mini">
              {d.upcomingHolidays.map((h) => {
                const n = differenceInCalendarDays(parseISO(h.date), parseISO(d.today));
                return (
                  <li key={h.id}>
                    <span className="hd-date"><span>{format(parseISO(h.date), 'MMM')}</span><strong>{format(parseISO(h.date), 'dd')}</strong></span>
                    <span><span>{h.name}</span><br /><span className="muted small">{format(parseISO(h.date), 'EEEE')}{h.type === 'optional' ? ' · optional' : ''}</span></span>
                    <span className="hd-countdown">{n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
