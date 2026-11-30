import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import { config } from './config.js';
import { HttpError } from './lib/http.js';
import { requireAuth } from './middleware/auth.js';
import authRoutes from './routes/auth.js';
import timesheetRoutes from './routes/timesheet.js';
import leaveRoutes from './routes/leaves.js';
import approvalRoutes from './routes/approvals.js';
import holidayRoutes from './routes/holidays.js';
import dashboardRoutes from './routes/dashboard.js';
import reportRoutes from './routes/reports.js';
import adminRoutes from './routes/admin.js';
import miscRoutes from './routes/misc.js';

export function createApp({ logging = true } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(
    helmet({
      // Allow hosting on plain-HTTP intranet addresses; put HTTPS in front via your reverse proxy.
      contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
    }),
  );
  app.use(compression());
  if (logging) app.use(morgan(config.isProd ? 'combined' : 'dev'));
  app.use(express.json({ limit: '200kb' }));

  app.get('/api/health', (_req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));
  app.use('/api/auth', authRoutes);

  const api = express.Router();
  api.use(requireAuth);
  api.use('/timesheet', timesheetRoutes);
  api.use('/leaves', leaveRoutes);
  api.use('/approvals', approvalRoutes);
  api.use('/holidays', holidayRoutes);
  api.use('/dashboard', dashboardRoutes);
  api.use('/reports', reportRoutes);
  api.use('/admin', adminRoutes);
  api.use('/', miscRoutes);
  app.use('/api', api);

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'API endpoint not found')));

  // Serve the built React app in production (npm run build -> dist/).
  if (fs.existsSync(path.join(config.clientDist, 'index.html'))) {
    app.use(express.static(config.clientDist, { maxAge: '1h', index: false }));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(config.clientDist, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message, details: err.details });
    }
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
    if (String(err?.message).includes('UNIQUE constraint failed')) {
      return res.status(409).json({ error: 'A record with these details already exists' });
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
  });

  return app;
}
