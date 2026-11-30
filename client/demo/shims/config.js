// Replaces server/config.js in the browser demo build.
export const ROOT = '/';
export const config = {
  isProd: false,
  port: 0,
  dbFile: ':memory:',
  jwtSecret: 'browser-demo',
  jwtExpiresIn: '12h',
  clientDist: '',
};
