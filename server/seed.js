import fs from 'node:fs';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { openDb, get, run, tx, notify } from './db.js';
import { addDays, today, weekStart, eachDay, isWeekend } from './lib/dates.js';
import { leaveDays } from './services/leave.js';

const HOLIDAYS = [
  ['2026-01-01', 'New Year’s Day', 'optional'],
  ['2026-01-26', 'Republic Day', 'public'],
  ['2026-03-04', 'Holi', 'public'],
  ['2026-04-03', 'Good Friday', 'public'],
  ['2026-05-01', 'Labour Day', 'public'],
  ['2026-08-15', 'Independence Day', 'public'],
  ['2026-09-14', 'Ganesh Chaturthi', 'public'],
  ['2026-10-02', 'Gandhi Jayanti', 'public'],
  ['2026-10-20', 'Dussehra', 'public'],
  ['2026-11-09', 'Diwali (Balipratipada)', 'public'],
  ['2026-11-24', 'Guru Nanak Jayanti', 'optional'],
  ['2026-12-25', 'Christmas Day', 'public'],
  ['2027-01-01', 'New Year’s Day', 'optional'],
  ['2027-01-26', 'Republic Day', 'public'],
  ['2027-03-22', 'Holi', 'public'],
  ['2027-03-26', 'Good Friday', 'public'],
  ['2027-05-01', 'Labour Day', 'public'],
  ['2027-08-16', 'Independence Day (observed)', 'public'],
  ['2027-10-01', 'Gandhi Jayanti (observed)', 'public'],
  ['2027-10-29', 'Diwali', 'public'],
  ['2027-12-24', 'Christmas Eve', 'optional'],
];

const LEAVE_TYPES = [
  ['CL', 'Casual Leave', 12, 1, 0, '#2563eb'],
  ['SL', 'Sick Leave', 10, 1, 0, '#db2777'],
  ['EL', 'Earned Leave', 18, 1, 0, '#059669'],
  ['CO', 'Compensatory Off', 0, 1, 0, '#d97706'],
  ['LOP', 'Loss of Pay', 0, 0, 1, '#64748b'],
];

const PROJECTS = [
  ['INT-ADMIN', 'Internal & Administration', null, 0],
  ['ATLAS', 'Atlas Customer Portal', 'Northwind Traders', 1],
  ['ORION', 'Orion Mobile App', 'Contoso Retail', 1],
  ['HELIX', 'Helix Data Platform Migration', 'Fabrikam Inc.', 1],
  ['SUPPORT', 'Production Support (L2)', 'Multiple', 1],
  ['TRAINING', 'Learning & Certification', null, 0],
];

// email, password, code, name, role, managerIndex, dept, designation
const USERS = [
  ['admin@company.com', 'Admin@123', 'ADM001', 'Anita Desai', 'admin', null, 'Operations', 'HR & Operations Head'],
  ['manager@company.com', 'Manager@123', 'MGR001', 'Rohan Mehta', 'manager', 0, 'Engineering', 'Engineering Manager'],
  ['employee@company.com', 'Employee@123', 'EMP001', 'Priya Sharma', 'employee', 1, 'Engineering', 'Senior Software Engineer'],
  ['arjun@company.com', 'Employee@123', 'EMP002', 'Arjun Nair', 'employee', 1, 'Engineering', 'Software Engineer'],
  ['sneha@company.com', 'Employee@123', 'EMP003', 'Sneha Kulkarni', 'employee', 1, 'Quality', 'QA Engineer'],
  ['vikram@company.com', 'Employee@123', 'EMP004', 'Vikram Singh', 'employee', 1, 'Engineering', 'UI/UX Designer'],
];

// Deterministic pseudo-random numbers so demo data is stable.
function rng(seedNum) {
  let s = seedNum;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export function seed({ demo = true } = {}) {
  tx(() => {
    for (const [code, name, quota, paid, unlimited, color] of LEAVE_TYPES) {
      run('INSERT OR IGNORE INTO leave_types (code, name, annual_quota, paid, unlimited, color) VALUES (?,?,?,?,?,?)',
        code, name, quota, paid, unlimited, color);
    }
    for (const [date, name, type] of HOLIDAYS) {
      run('INSERT OR IGNORE INTO holidays (date, name, type) VALUES (?,?,?)', date, name, type);
    }
    for (const [code, name, client, billable] of demo ? PROJECTS : PROJECTS.slice(0, 1)) {
      run('INSERT OR IGNORE INTO projects (code, name, client, billable) VALUES (?,?,?,?)', code, name, client, billable);
    }

    if (!demo) {
      // Production bootstrap: one administrator, credentials from env or a generated one-time password.
      const email = (process.env.ADMIN_EMAIL || 'admin@company.com').toLowerCase();
      const password = process.env.ADMIN_PASSWORD || `Tt-${crypto.randomBytes(6).toString('hex')}1`;
      run(
        `INSERT OR IGNORE INTO users (emp_code, name, email, password_hash, role, department, designation, must_change_password)
         VALUES ('ADM001', 'Administrator', ?, ?, 'admin', 'Operations', 'Administrator', 1)`,
        email, bcrypt.hashSync(password, 10),
      );
      console.log(`\n  Administrator account: ${email}`);
      if (!process.env.ADMIN_PASSWORD) console.log(`  One-time password:     ${password}   (you'll be asked to change it)\n`);
      return;
    }

    const ids = [];
    for (const [email, pw, code, name, role, mgrIdx, dept, desig] of USERS) {
      run(
        `INSERT OR IGNORE INTO users (emp_code, name, email, password_hash, role, manager_id, department, designation, join_date)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        code, name, email, bcrypt.hashSync(pw, 10), role, mgrIdx === null ? null : ids[mgrIdx], dept, desig, '2023-04-03',
      );
      ids.push(get('SELECT id FROM users WHERE email = ?', email).id);
    }
    const t = today();
    const year = Number(t.slice(0, 4));
    const type = (code) => get('SELECT id FROM leave_types WHERE code = ?', code).id;
    const proj = (code) => get('SELECT id FROM projects WHERE code = ?', code).id;
    const [adminId, mgrId, priya, arjun, sneha, vikram] = ids;

    // Earned-leave top-up example
    run('INSERT OR IGNORE INTO leave_allocations (user_id, leave_type_id, year, allocated) VALUES (?,?,?,?)', priya, type('CO'), year, 2);

    const nextWorkday = (d) => {
      let x = d;
      while (isWeekend(x) || get("SELECT 1 AS y FROM holidays WHERE date = ? AND type='public'", x)) x = addDays(x, 1);
      return x;
    };
    const ws = weekStart(t);
    const leaves = [
      // user, type, start, end, half, status, reason, comment
      [priya, 'CL', nextWorkday(addDays(ws, -18)), nextWorkday(addDays(ws, -18)), null, 'approved', 'Family function', 'Enjoy!'],
      [priya, 'EL', addDays(ws, 14), addDays(ws, 16), null, 'pending', 'Short vacation with family', null],
      [arjun, 'SL', addDays(ws, -3), addDays(ws, -3), null, 'pending', 'Fever, visited doctor', null],
      [sneha, 'EL', addDays(ws, 7), addDays(ws, 9), null, 'approved', 'Travelling home for a wedding', 'Approved — please hand over test cycles.'],
      [vikram, 'CL', addDays(ws, -12), addDays(ws, -12), 'second', 'approved', 'Bank work', null],
      [vikram, 'CL', addDays(ws, 2), addDays(ws, 2), null, 'rejected', 'Personal errand', 'Design review with client that day — please pick another date.'],
      [mgrId, 'EL', addDays(ws, 21), addDays(ws, 25), null, 'approved', 'Year-end break', null],
    ];
    const leaveDaysByUser = new Map();
    for (const [uid, code, s, e, half, status, reason, comment] of leaves) {
      const days = leaveDays(s, e, half);
      if (!days) continue;
      const reviewer = uid === mgrId ? adminId : mgrId;
      run(
        `INSERT INTO leave_requests (user_id, leave_type_id, start_date, end_date, half_day, days, reason, status, reviewed_by, reviewed_at, review_comment)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        uid, type(code), s, e, half, days, reason, status,
        status === 'pending' ? null : reviewer, status === 'pending' ? null : `${addDays(s, -3)} 04:30:00`, comment,
      );
      if (status !== 'rejected' && !half) {
        const set = leaveDaysByUser.get(uid) || new Set();
        eachDay(s, e).forEach((d) => set.add(d));
        leaveDaysByUser.set(uid, set);
      }
      if (status === 'pending') notify(reviewer, 'Leave request awaiting approval', `${USERS[ids.indexOf(uid)][3]} requested ${days} day(s) of leave`, '/approvals');
    }

    // Each person's main projects and typical activities.
    const plans = {
      [mgrId]: [['ATLAS', 'Meetings'], ['ORION', 'Planning'], ['INT-ADMIN', 'Administration']],
      [priya]: [['ATLAS', 'Development'], ['ATLAS', 'Code Review'], ['INT-ADMIN', 'Meetings']],
      [arjun]: [['ORION', 'Development'], ['SUPPORT', 'Support'], ['INT-ADMIN', 'Meetings']],
      [sneha]: [['ATLAS', 'Testing / QA'], ['ORION', 'Testing / QA'], ['INT-ADMIN', 'Meetings']],
      [vikram]: [['ORION', 'Design'], ['HELIX', 'Design'], ['TRAINING', 'Training']],
    };
    const notes = {
      Development: ['Implemented API endpoints for orders', 'Fixed pagination bug', 'Refactored auth module', 'Built dashboard widgets'],
      'Code Review': ['Reviewed PRs for sprint stories', 'Pair review with team'],
      Meetings: ['Daily stand-up and sprint sync', 'Sprint planning', 'Client status call'],
      Support: ['Investigated production incident', 'Resolved L2 tickets'],
      'Testing / QA': ['Regression testing', 'Wrote test cases for checkout', 'Automation suite maintenance'],
      Design: ['Wireframes for onboarding flow', 'Design system updates', 'Usability review'],
      Training: ['Cloud certification course'],
      Planning: ['Roadmap and capacity planning', 'Backlog grooming'],
      Administration: ['Team 1:1s and approvals', 'Hiring interviews'],
    };

    const rand = rng(42);
    const start = addDays(ws, -42);
    const hols = new Set(HOLIDAYS.filter((h) => h[2] === 'public').map((h) => h[0]));
    for (const uid of [mgrId, priya, arjun, sneha, vikram]) {
      const off = leaveDaysByUser.get(uid) || new Set();
      for (const d of eachDay(start, addDays(t, -1))) {
        if (isWeekend(d) || hols.has(d) || off.has(d)) continue;
        // Leave a couple of gaps so "missing days" shows something.
        if (uid === arjun && d >= addDays(ws, -5) && d <= addDays(ws, -4)) continue;
        const plan = plans[uid];
        const halfDay = uid === vikram && d === addDays(ws, -12);
        const total = halfDay ? 4 : [8, 8, 8, 8.5, 7.5, 9][Math.floor(rand() * 6)];
        const main = Math.max(1, Math.round((total * (0.55 + rand() * 0.2)) * 2) / 2);
        const second = Math.round(((total - main) * 0.6) * 2) / 2;
        const third = total - main - second;
        const parts = [[plan[0], main], [plan[1], second], [plan[2], third]].filter(([, h]) => h > 0);
        for (const [[pcode, act], h] of parts) {
          const opts = notes[act] || ['Work'];
          run(
            'INSERT INTO time_entries (user_id, date, project_id, activity, hours, description) VALUES (?,?,?,?,?,?)',
            uid, d, proj(pcode), act, h, opts[Math.floor(rand() * opts.length)],
          );
        }
      }

      // Weekly submissions
      for (let i = 6; i >= 1; i--) {
        const w = addDays(ws, -7 * i);
        const total = get('SELECT COALESCE(SUM(hours),0) AS h FROM time_entries WHERE user_id = ? AND date BETWEEN ? AND ?', uid, w, addDays(w, 6)).h;
        if (!total) continue;
        const reviewer = uid === mgrId ? adminId : mgrId;
        let status = 'approved';
        let comment = null;
        if (i === 1) {
          if (uid === priya || uid === sneha || uid === mgrId) status = 'submitted';
          else if (uid === vikram) {
            status = 'rejected';
            comment = 'Please split the HELIX hours by task and add descriptions.';
          } else continue; // Arjun hasn't submitted last week yet
        }
        run(
          `INSERT INTO timesheet_weeks (user_id, week_start, status, total_hours, submitted_at, reviewed_by, reviewed_at, review_comment)
           VALUES (?,?,?,?,?,?,?,?)`,
          uid, w, status, total, `${addDays(w, 5)} 12:30:00`,
          status === 'submitted' ? null : reviewer, status === 'submitted' ? null : `${addDays(w, 7)} 05:30:00`, comment,
        );
        if (status === 'submitted') notify(reviewer, 'Timesheet awaiting approval', `${USERS[ids.indexOf(uid)][3]} submitted ${total}h for the week of ${w}`, '/approvals');
        if (status === 'rejected') notify(uid, 'Timesheet rejected', `Your timesheet for the week of ${w} was rejected: “${comment}”`, '/timesheet');
      }
    }
    notify(priya, 'Welcome to TimeTrack', 'Log your hours from the Timesheet page and submit each week for approval.', '/timesheet');
  });
}

// Run directly: `npm run seed` (wipes and recreates the database)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--reset')) {
    for (const suffix of ['', '-wal', '-shm']) {
      const f = config.dbFile + suffix;
      if (fs.existsSync(f)) fs.rmSync(f);
    }
  }
  openDb();
  seed({ demo: !process.argv.includes('--no-demo') && process.env.SEED_DEMO !== 'false' });
  console.log(`Database ready at ${config.dbFile}`);
}
