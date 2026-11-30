const path = {
  sep: '/',
  dirname: (p) => String(p).replace(/\/[^/]*$/, '') || '/',
  join: (...p) => p.join('/').replace(/\/+/g, '/'),
  resolve: (...p) => p.join('/').replace(/\/+/g, '/'),
};
export const { sep, dirname, join, resolve } = path;
export default path;
