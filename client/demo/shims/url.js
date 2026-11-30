export const pathToFileURL = (p) => ({ href: `file://${p}` });
export const fileURLToPath = (u) => String(u).replace(/^file:\/\//, '');
export default { pathToFileURL, fileURLToPath };
