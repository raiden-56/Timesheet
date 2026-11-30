// Browser stand-in for the bits of node:crypto the server uses.
export function randomBytes(n) {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return {
    toString: () => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(''),
  };
}
export default { randomBytes };
