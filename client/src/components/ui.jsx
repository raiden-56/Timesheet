import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X, Loader2, AlertCircle, Inbox } from 'lucide-react';
import { useCountUp } from '../lib/motion.js';

export function Button({ variant = 'secondary', size, loading, icon: Icon, children, className = '', ...rest }) {
  return (
    <button
      className={`btn btn-${variant} ${size ? `btn-${size}` : ''} ${className}`}
      disabled={loading || rest.disabled}
      {...rest}
    >
      {loading ? <Loader2 size={16} className="spin" /> : Icon ? <Icon size={16} /> : null}
      {children && <span>{children}</span>}
    </button>
  );
}

export function IconButton({ icon: Icon, label, className = '', ...rest }) {
  return (
    <button className={`icon-btn ${className}`} aria-label={label} title={label} {...rest}>
      <Icon size={18} />
    </button>
  );
}

export function Card({ title, actions, children, className = '', pad = true }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="card-head">
          {title && <h2>{title}</h2>}
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      <div className={pad ? 'card-body' : ''}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

const STATUS_LABEL = {
  draft: 'Draft',
  submitted: 'Pending approval',
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

export function StatusBadge({ status, short }) {
  const s = status || 'draft';
  const label = short && s === 'submitted' ? 'Submitted' : STATUS_LABEL[s] || s;
  return <span className={`badge badge-${s}`}>{label}</span>;
}

export function Badge({ children, color, tone = 'neutral' }) {
  if (color) {
    return (
      <span className="badge" style={{ background: `${color}1a`, color, borderColor: `${color}40` }}>
        {children}
      </span>
    );
  }
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function Modal({ open, title, onClose, children, footer, width = 520 }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    const prev = document.activeElement;
    setTimeout(() => ref.current?.querySelector('input, select, textarea, button:not(.modal-x)')?.focus(), 30);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} style={{ maxWidth: width }} ref={ref}>
        <header className="modal-head">
          <h3>{title}</h3>
          <IconButton icon={X} label="Close" className="modal-x" onClick={onClose} />
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, title, message, confirmLabel = 'Confirm', danger, onConfirm, onClose, withComment, commentLabel, commentRequired }) {
  const [busy, setBusy] = useState(false);
  const [comment, setComment] = useState('');
  useEffect(() => {
    if (open) setComment('');
  }, [open]);
  const go = async () => {
    setBusy(true);
    try {
      await onConfirm(comment);
      onClose();
    } catch {
      /* caller shows the error */
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      width={460}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            loading={busy}
            disabled={withComment && commentRequired && comment.trim().length < 3}
            onClick={go}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {message && <p className="confirm-msg">{message}</p>}
      {withComment && (
        <Field label={commentLabel || 'Comment'} hint={commentRequired ? 'Required' : 'Optional'}>
          <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} />
        </Field>
      )}
    </Modal>
  );
}

export function Field({ label, hint, error, children, className = '' }) {
  return (
    <label className={`field ${error ? 'has-error' : ''} ${className}`}>
      {label && (
        <span className="field-label">
          {label}
          {hint && <span className="field-hint">{hint}</span>}
        </span>
      )}
      {children}
      {error && <span className="field-error">{error}</span>}
    </label>
  );
}

/** Shimmering skeleton placeholder. `variant="page"` mimics a full page, otherwise a few lines. */
export function Spinner({ label = 'Loading…', variant }) {
  if (variant === 'inline') {
    return (
      <div className="spinner-wrap" role="status">
        <Loader2 className="spin" size={22} />
        <span>{label}</span>
      </div>
    );
  }
  if (variant === 'page') {
    return (
      <div className="skeleton" role="status" aria-label={label}>
        <div className="sk sk-title" />
        <div className="skeleton-row">{[0, 1, 2, 3].map((i) => <div key={i} className="sk sk-card" />)}</div>
        <div className="sk sk-block" />
      </div>
    );
  }
  return (
    <div className="skeleton" role="status" aria-label={label} style={{ padding: 18 }}>
      <div className="sk" style={{ width: '45%' }} />
      <div className="sk" />
      <div className="sk" style={{ width: '80%' }} />
      <div className="sk" style={{ width: '60%' }} />
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <div className="empty error-state">
      <AlertCircle size={22} />
      <p>{error?.message || 'Something went wrong'}</p>
      {onRetry && <Button onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function Empty({ icon: Icon = Inbox, title, children }) {
  return (
    <div className="empty">
      <span className="empty-icon"><Icon size={24} /></span>
      {title && <p className="empty-title">{title}</p>}
      {children && <p className="muted">{children}</p>}
    </div>
  );
}

export function Avatar({ name, size = 32 }) {
  const ini = (name || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
  let h = 0;
  for (const c of name || '') h = (h * 31 + c.charCodeAt(0)) % 360;
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38, background: `hsl(${h} 45% 92%)`, color: `hsl(${h} 50% 32%)` }}>
      {ini}
    </span>
  );
}

/** Tabs with a sliding underline. */
export function Tabs({ tabs, value, onChange }) {
  const ref = useRef(null);
  const [ink, setInk] = useState({ x: 0, w: 0 });
  useLayoutEffect(() => {
    const el = ref.current?.querySelector('button.active');
    if (el) setInk({ x: el.offsetLeft, w: el.offsetWidth });
  }, [value, tabs.length, tabs.map((t) => t.count).join()]);
  return (
    <div className="tabs" role="tablist" ref={ref}>
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} className={value === t.value ? 'active' : ''} onClick={() => onChange(t.value)}>
          {t.label}
          {t.count ? <span className="tab-count">{t.count}</span> : null}
        </button>
      ))}
      <span className="tab-ink" style={{ width: ink.w, transform: `translateX(${ink.x}px)` }} />
    </div>
  );
}

export function Progress({ value, max, tone, color }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const t = color ? 'color' : tone || (pct >= 100 ? 'ok' : pct >= 60 ? 'mid' : 'low');
  return (
    <div className="progress" aria-valuenow={value} aria-valuemax={max} role="progressbar">
      <span className={`progress-bar progress-${t}`} style={{ width: `${pct}%`, '--c': color }} />
    </div>
  );
}

/** Number that counts up when it appears or changes. */
export function CountUp({ value, format = (n) => Math.round(n), duration }) {
  const v = useCountUp(Number(value) || 0, duration);
  return <span className="tabular">{format(v)}</span>;
}

export function Stat({ label, value, sub, icon: Icon, color }) {
  return (
    <div className="stat" style={{ '--c': color }}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {Icon && <span className="stat-icon"><Icon size={19} /></span>}
      </div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}
