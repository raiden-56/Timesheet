// Solid, distinct colours for projects. Assigned by project order so every project keeps
// the same colour everywhere (calendar, day panel, week bars).
export const PROJECT_PALETTE = ['#2f6fed', '#0f9d8a', '#e8892b', '#d6455d', '#7357e6', '#2f9e44', '#0b84c6', '#b5548c'];

export function projectColorMap(projects = []) {
  const sorted = [...projects].sort((a, b) => a.id - b.id);
  const map = {};
  sorted.forEach((p, i) => {
    map[p.code] = PROJECT_PALETTE[i % PROJECT_PALETTE.length];
  });
  return map;
}

/** Hours per project for a list of entries, largest first. */
export function splitByProject(entries) {
  const m = new Map();
  for (const e of entries) m.set(e.project_code, (m.get(e.project_code) || 0) + e.hours);
  return [...m.entries()].map(([code, hours]) => ({ code, hours })).sort((a, b) => b.hours - a.hours);
}
