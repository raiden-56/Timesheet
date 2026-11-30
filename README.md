# TimeTrack — Timesheet, Leave & Holiday Management

A web application where employees log their working hours on a calendar, submit each week for
approval, apply for leave, and see the company holiday calendar. Managers approve timesheets and
leave for their team; administrators manage employees, projects, leave policy and holidays.

**Live demo:** https://raiden-56.github.io/Timesheet/ — a browser-only build: the API runs inside the page
and data is saved in your browser, so it is for trying the app, not for team use.

**Stack:** React 18 + Vite (frontend) · Node.js + Express 5 (API) · SQLite via Node's built-in `node:sqlite`
(no database server to install) · JWT sign-in · bcrypt password hashing.

---

## Quick start

Requires **Node.js 22.13 or newer** (Node 24 recommended).

```powershell
npm install
npm run dev
```

Open **http://localhost:5173**. On first start the database is created in `data/` and filled with demo data.

| Role | Email | Password |
|---|---|---|
| Employee | employee@company.com | Employee@123 |
| Manager | manager@company.com | Manager@123 |
| Admin | admin@company.com | Admin@123 |

Other demo employees (`arjun@`, `sneha@`, `vikram@company.com`) use `Employee@123`.
The login page lists the demo accounts only while they exist.

To wipe the database and reload demo data: `npm run seed`

---

## Features

### Employees
- **Calendar timesheet** — month view (Mon–Sun) showing hours per day, a progress bar against the
  daily target, holidays, leave (approved and pending), days with nothing logged, and each week's total and status.
- **Log time** for a selected date: project, activity, and either hours (quick 1/2/4/6/8h chips) or a start/end time;
  description; edit and delete entries.
- **Copy a day** to another day, or **copy last week** into the current week (skips weekends, holidays and leave).
- **Submit the week** for approval with an optional note; **withdraw** it while it's pending; fix and **resubmit** if rejected.
- **Leave** — apply (full or half day), live count of working days (weekends and public holidays excluded),
  balance per leave type, request history, cancel pending or future approved leave.
- **Team calendar** — who is away this month, members × days.
- **Holiday calendar** by year.
- **Dashboard** — this week / month vs expected hours, missing days, unsubmitted or rejected weeks,
  last 14 days chart, hours by project, leave balance, upcoming leave and holidays.
- **Reports** — your hours by project, activity or date, with CSV export.
- **Notifications** for approvals, rejections and requests. **Profile** and password change.

### Managers
- **Approvals** inbox for timesheets and leave from direct reports: view the full week day by day,
  approve or reject (a reason is required to reject), **bulk approve**.
- Team overview on the dashboard: pending items, who's out today, last week's hours vs expected per person.
- Reports across the team (by employee / project / activity / date), CSV export.
- View team members' leave balances.

### Administrators
- **Employees** — add (a temporary password is generated), edit role / manager / department, deactivate,
  reset password, set leave allocation per year.
- **Projects** — code, client, billable / non-billable, open or closed for time entry.
- **Holidays** — add, edit, delete public and optional holidays.
- **Settings** — company name, daily target hours, maximum hours per day, lock entries older than N days,
  allow future-dated entries; **leave types** (quota, paid/unpaid, unlimited, colour); **audit log**.
- Admins can approve for anyone; employees without a manager are routed to admins.

### Business rules enforced by the API
- No time on future dates (configurable), no more than the daily maximum, quarter-hour precision.
- Entries older than the lock period can't be changed; submitted or approved weeks are read-only.
- No time on days with approved full-day leave.
- Leave can't overlap existing leave, can't exceed the available balance (except unlimited types),
  can't be only weekends/holidays, can't span two calendar years, and can be back-dated at most 30 days.
- Users only see their own data, their direct reports' (managers) or everyone's (admins).

---

## Production deployment

### Option A — Node directly

```powershell
copy .env.example .env      # then set JWT_SECRET (and optionally ADMIN_EMAIL / ADMIN_PASSWORD)
npm ci
npm run build
$env:NODE_ENV="production"; npm start
```

The app (UI + API) is served on **http://localhost:4000**. In production the first start creates a clean
database with **one administrator** and prints a one-time password in the log (or uses `ADMIN_PASSWORD`).
Demo data is not loaded unless `SEED_DEMO=true`.

Run it under a process manager (PM2, NSSM as a Windows service, or systemd) and put it behind your
reverse proxy (IIS, nginx) with HTTPS.

### Option B — Docker

```powershell
docker build -t timetrack .
docker run -d -p 4000:4000 -e JWT_SECRET=change-me -v timetrack-data:/app/data --name timetrack timetrack
docker logs timetrack       # shows the first administrator's one-time password
```

### Option C — GitHub Pages demo (no server)

```powershell
npm run deploy:pages
```

Builds `vite.demo.config.js` into `dist-demo/` and force-pushes it to the `gh-pages` branch. In this build the real
route modules from `server/` run in the browser: `client/demo/` swaps Node-only pieces for browser stand-ins (SQLite
via sql.js/WebAssembly, a small Express-style router, plain demo tokens) and stores the database in `localStorage`.
Each visitor gets their own sample data; **Reset demo data** on the login page or in the user menu starts over.
Do not use this build for real data.

### Backups
All data lives in one SQLite file (`data/timetrack.db`, plus `-wal`/`-shm` while running). Back up the `data/`
folder, or run `sqlite3 data/timetrack.db ".backup backup.db"` for a consistent copy while the app is running.

### Security notes
- `JWT_SECRET` is required when `NODE_ENV=production`.
- Passwords are hashed with bcrypt; new and reset accounts must change their temporary password.
- Sign-in is rate-limited (20 attempts / 15 min per IP). Security headers via Helmet.
- All input is validated server-side (zod); CSV export is protected against spreadsheet formula injection.
- Every approval, rejection, submission, leave action and admin change is written to the audit log.

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | API on :4000 (auto-restarts) + React dev server on :5173 |
| `npm run build` | Builds the frontend into `dist/` |
| `npm start` | Serves the API and the built frontend on :4000 |
| `npm test` | Runs the API test suite (in-memory database) |
| `npm run seed` | Deletes the database and recreates it with demo data (`-- --no-demo` for a clean one) |

## Project structure

```
server/
  index.js            start-up, first-run seeding
  app.js              Express app, security middleware, error handling, serves dist/
  db.js               schema, query helpers, settings, audit + notifications
  seed.js             demo data and production bootstrap
  middleware/auth.js  JWT auth, roles, team visibility
  services/leave.js   working-day and balance calculations
  routes/             auth, timesheet, leaves, approvals, holidays, dashboard, reports, admin, misc
  test/api.test.js    end-to-end API tests
client/
  src/pages/          Dashboard, Timesheet, Leave, Holidays, Approvals, Reports, Team, Projects, AdminSettings, Profile, Login
  src/components/     Layout (sidebar, notifications, user menu) and UI primitives
  src/api.js          fetch wrapper with token handling
  src/styles.css      design tokens and all styles (responsive down to phone width)
```

## API overview

All endpoints are under `/api` and need `Authorization: Bearer <token>` except login, config and health.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/login`, `GET /auth/me`, `POST /auth/change-password` |
| Timesheet | `GET /timesheet/calendar?month=YYYY-MM`, `GET /timesheet/week?start=`, `POST/PUT/DELETE /timesheet/entries`, `POST /timesheet/entries/copy-day`, `POST /timesheet/entries/copy-week`, `POST /timesheet/submit`, `POST /timesheet/withdraw` |
| Leave | `GET /leaves/mine`, `GET /leaves/balance`, `POST /leaves/preview`, `POST /leaves`, `POST /leaves/:id/cancel`, `GET /leaves/team?month=` |
| Approvals | `GET /approvals?status=`, `GET /approvals/counts`, `GET /approvals/timesheets/:id`, `POST /approvals/timesheets/:id`, `POST /approvals/leaves/:id`, `POST /approvals/bulk-approve` |
| Holidays | `GET /holidays?year=`, `POST/PUT/DELETE /holidays` (admin) |
| Reports | `GET /reports/summary`, `GET /reports/detail`, `GET /reports/export.csv` |
| Admin | `/admin/users`, `/admin/projects`, `/admin/leave-types`, `/admin/settings`, `/admin/audit` |
| Other | `GET /dashboard`, `GET /meta`, `GET /notifications` |

The seeded holiday list is a sample Indian calendar for 2026–2027; replace it with your company's list under **Holidays**.
