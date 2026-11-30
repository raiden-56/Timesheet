import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Check, AlertTriangle, Info } from 'lucide-react';
import { api, tokenStore, setUnauthorizedHandler } from './api.js';

// ---------- Auth ----------

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(!!tokenStore.get());

  const logout = useCallback(() => {
    tokenStore.set(null);
    setUser(null);
    setMeta(null);
  }, []);

  const loadMeta = useCallback(async () => {
    const m = await api.get('/meta');
    setMeta(m);
    return m;
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!tokenStore.get()) return;
    Promise.all([api.get('/auth/me'), loadMeta()])
      .then(([me]) => setUser(me.user))
      .catch(() => logout())
      .finally(() => setLoading(false));
  }, [logout, loadMeta]);

  const login = async (email, password) => {
    const res = await api.post('/auth/login', { email, password });
    tokenStore.set(res.token);
    const [me] = await Promise.all([api.get('/auth/me'), loadMeta()]);
    setUser(me.user);
    return me.user;
  };

  const refreshUser = async () => {
    const me = await api.get('/auth/me');
    setUser(me.user);
  };

  return (
    <AuthCtx.Provider value={{ user, meta, loading, login, logout, refreshUser, reloadMeta: loadMeta }}>
      {children}
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);

// ---------- Toasts ----------

const ToastCtx = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const idRef = useRef(0);
  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (message, type = 'success') => {
      const id = ++idRef.current;
      setToasts((t) => [...t.slice(-3), { id, message, type }]);
      setTimeout(() => dismiss(id), type === 'error' ? 6000 : 3500);
    },
    [dismiss],
  );
  const toast = {
    success: (m) => push(m, 'success'),
    error: (m) => push(m?.message || m, 'error'),
    info: (m) => push(m, 'info'),
  };
  const ICON = { success: Check, error: AlertTriangle, info: Info };
  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => {
          const Icon = ICON[t.type];
          return (
            <div key={t.id} className={`toast toast-${t.type}`} onClick={() => dismiss(t.id)}>
              <span className="toast-icon"><Icon size={15} strokeWidth={2.6} /></span>
              <span>{t.message}</span>
              <span className="toast-timer" style={{ animationDuration: t.type === 'error' ? '6s' : '3.5s' }} />
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------- Cross-page refresh signal ----------

export const emitDataChanged = () => window.dispatchEvent(new Event('tt:data-changed'));

export function useDataChanged(fn) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const h = () => ref.current();
    window.addEventListener('tt:data-changed', h);
    return () => window.removeEventListener('tt:data-changed', h);
  }, []);
}

export const useToast = () => useContext(ToastCtx);

// ---------- Data fetching hook ----------

export function useFetch(url, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    api
      .get(url)
      .then((data) => alive && setState({ data, error: null, loading: false }))
      .catch((error) => alive && setState({ data: null, error, loading: false }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, tick, ...deps]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}
