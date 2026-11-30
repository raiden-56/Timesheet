// Minimal synchronous stand-in for express.Router, enough for TimeTrack's route modules.
function compile(path) {
  const keys = [];
  const src = path.replace(/[.]/g, '\\.').replace(/:(\w+)/g, (_, k) => {
    keys.push(k);
    return '([^/]+)';
  });
  return { regex: new RegExp(`^${src === '/' ? '/?' : `${src}/?`}$`), keys };
}

/** Runs handlers in order. Returns 'next' if the last one passed control on, 'done' if one responded. */
export function runChain(handlers, req, res) {
  for (const h of handlers) {
    let called = false;
    let error;
    h(req, res, (e) => {
      called = true;
      error = e;
    });
    if (error) throw error;
    if (!called || res.done) return 'done';
  }
  return 'next';
}

export function Router() {
  const stack = [];
  const add = (method) => (path, ...handlers) => {
    stack.push({ method, ...compile(path), handlers });
    return router;
  };
  const router = {
    stack,
    use(fn, ...rest) {
      if (typeof fn !== 'function') throw new Error('Path-scoped use() is not supported in the demo');
      stack.push({ method: null, handlers: [fn, ...rest] });
      return router;
    },
    get: add('GET'),
    post: add('POST'),
    put: add('PUT'),
    delete: add('DELETE'),
  };
  return router;
}

/** Returns true once a handler has responded. */
export function dispatch(router, method, path, req, res) {
  for (const layer of router.stack) {
    if (layer.method === null) {
      if (runChain(layer.handlers, req, res) === 'done') return true;
      continue;
    }
    if (layer.method !== method) continue;
    const m = layer.regex.exec(path);
    if (!m) continue;
    req.params = Object.fromEntries(layer.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    if (runChain(layer.handlers, req, res) === 'done') return true;
  }
  return false;
}

export default { Router };
