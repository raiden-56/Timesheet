import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { useMounted } from '../lib/motion.js';
import { hrs, todayIso } from '../lib/format.js';
import { Progress } from './ui.jsx';

const h2 = (n) => (Number(n) || 0).toFixed(2);

/** Thin circular progress, one solid colour. */
export function ProgressRing({ value, max, size = 56, stroke = 5, color = 'var(--accent)', children }) {
  const mounted = useMounted();
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--raised-2)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={mounted ? c * (1 - pct) : c} />
      </svg>
      <div className="ring-center">{children}</div>
    </div>
  );
}

/** Share of hours as a ranked list with thin bars; the largest row carries the accent. */
export function RankList({ rows }) {
  const total = rows.reduce((s, r) => s + r.value, 0);
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="rank-list">
      {rows.map((r) => (
        <li key={r.key} className="rank-row">
          <div className="rank-top">
            <span className="rank-name"><strong>{r.key}</strong>{r.label}</span>
            <span className="nowrap"><span className="fig">{h2(r.value)}</span><span className="rank-pct">{total ? Math.round((r.value / total) * 100) : 0}%</span></span>
          </div>
          <Progress value={r.value} max={max} tone="neutral" />
        </li>
      ))}
    </ul>
  );
}

/** Daily hours. Neutral bars, today in the accent, dashed target line. */
export function BarChart({ days, target, onPick }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(target * 1.2, ...days.map((d) => d.hours), 1);
  const t = todayIso();
  return (
    <div className="bars" role="img" aria-label="Hours logged per day">
      <div className="bars-target" style={{ bottom: `calc(36px + (100% - 52px) * ${target / max})` }}><span>{h2(target)} target</span></div>
      {days.map((d, i) => (
        <button key={d.date} className={`bar ${d.weekend ? 'we' : ''} ${d.date === t ? 'today' : ''}`}
          onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
          onClick={() => onPick?.(d.date)} aria-label={`${format(parseISO(d.date), 'EEE d MMM')}: ${hrs(d.hours)}`}>
          {hover === i && (
            <span className="tooltip">
              <strong>{h2(d.hours)} h</strong>
              {format(parseISO(d.date), 'EEE, d MMM')}
            </span>
          )}
          <span className="bar-fill-wrap">
            <span className={`bar-fill ${!d.weekend && d.hours > 0 && d.hours < target ? 'short' : ''}`} style={{ height: `${(d.hours / max) * 100}%` }} />
          </span>
          <span className="bar-label">{format(parseISO(d.date), 'EEEEE')}<br />{format(parseISO(d.date), 'd')}</span>
        </button>
      ))}
    </div>
  );
}

/** Activity grid: weeks as columns, Monday to Sunday as rows, accent intensity by hours. */
export function Heatmap({ days, target, onPick }) {
  const [tip, setTip] = useState(null);
  const t = todayIso();
  const level = (d) => {
    if (d.future) return 'future';
    if (d.leave && !d.hours) return 'leave';
    if (!d.hours) return d.off ? 'off' : '';
    const r = d.hours / target;
    return r >= 1 ? 'l4' : r >= 0.75 ? 'l3' : r >= 0.4 ? 'l2' : 'l1';
  };
  const weeks = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  const logged = days.filter((d) => d.hours > 0);
  let streak = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    const d = days[i];
    if (d.future || (d.date === t && !d.hours) || d.off || d.leave) continue;
    if (d.hours > 0) streak++;
    else break;
  }

  return (
    <div>
      <div className="heatmap">
        <div className="heat-days"><span /><span>Mon</span><span /><span>Wed</span><span /><span>Fri</span><span /><span /></div>
        <div className="heat-grid">
          {weeks.map((w, wi) => {
            const showMonth = wi === 0 || w[0].date.slice(5, 7) !== weeks[wi - 1][0].date.slice(5, 7);
            return [
              <span key={`m${wi}`} className="heat-month" style={{ gridColumn: wi + 1, gridRow: 1 }}>{showMonth ? format(parseISO(w[0].date), 'MMM') : ''}</span>,
              ...w.map((d, di) => (
                <button
                  key={d.date}
                  className={`heat-cell ${level(d)} ${d.date === t ? 'today' : ''}`}
                  style={{ gridColumn: wi + 1, gridRow: di + 2 }}
                  onMouseEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); setTip({ d, x: r.left + r.width / 2, y: r.top }); }}
                  onMouseLeave={() => setTip(null)}
                  onClick={() => onPick?.(d.date)}
                  aria-label={`${d.date}: ${hrs(d.hours)}`}
                />
              )),
            ];
          })}
        </div>
      </div>
      {tip && (
        <span className="tooltip heat-tip" style={{ left: tip.x, top: tip.y, bottom: 'auto' }}>
          <strong>{tip.d.hours ? `${h2(tip.d.hours)} h` : tip.d.leave ? 'On leave' : tip.d.off ? 'Day off' : tip.d.future ? 'Upcoming' : 'Nothing logged'}</strong>
          {format(parseISO(tip.d.date), 'EEE, d MMM yyyy')}
        </span>
      )}
      <div className="heat-foot">
        <span>{logged.length} days logged · <span className="fig">{h2(logged.reduce((s, d) => s + d.hours, 0))}</span> hours · {streak} working days in a row</span>
        <span className="heat-legend">Less <i className="heat-cell" /> <i className="heat-cell l1" /> <i className="heat-cell l2" /> <i className="heat-cell l3" /> <i className="heat-cell l4" /> More</span>
      </div>
    </div>
  );
}
