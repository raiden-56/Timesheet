// No rate limiting in the browser demo.
export default function rateLimit() {
  return (_req, _res, next) => next();
}
