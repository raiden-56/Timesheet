// Used by the normal (server-backed) build, where the in-browser demo backend is not included.
export function ensure() {
  throw new Error('The in-browser demo is not part of this build');
}
export function save() {}
export function resetDemo() {}
