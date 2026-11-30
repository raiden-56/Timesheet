// Demo-only stand-in for jsonwebtoken. Tokens are plain encoded JSON: fine for a
// browser-local demo where the "server" runs on the visitor's own device.
const enc = (s) => btoa(unescape(encodeURIComponent(s)));
const dec = (s) => decodeURIComponent(escape(atob(s)));

export function sign(payload) {
  const now = Math.floor(Date.now() / 1000);
  return `demo.${enc(JSON.stringify({ ...payload, iat: now, exp: now + 12 * 3600 }))}`;
}

export function verify(token) {
  if (typeof token !== 'string' || !token.startsWith('demo.')) throw new Error('invalid token');
  const p = JSON.parse(dec(token.slice(5)));
  if (p.exp < Math.floor(Date.now() / 1000)) throw new Error('token expired');
  return p;
}

export default { sign, verify };
