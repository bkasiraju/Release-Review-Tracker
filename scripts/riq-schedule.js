#!/usr/bin/env node
'use strict';
/* Scheduled ReleaseIQ agents (launchd: a LaunchAgent named *.riq-agents-daily on the maintainer's Mac, 07:30 daily, catches up at login).
 *   every day     hygiene --all              -> .local/riq/hygiene-*.json
 *   Mondays       digest (weekly Slack text) -> .local/riq/digest-*.json + .txt   (NOT sent: Slack stays off until a channel is confirmed)
 *   1st-5th       evidence --month <previous month> for every plan team -> .local/riq/evidence-*.json (input for releaseiq-monthly-review)
 * Read-only (scripts/riq.js uses the read-only GUS adapter); writes only under .local/ (git-ignored). Each job runs once per period:
 * .local/riq/schedule-state.json remembers what ran, so a catch-up at login does not repeat it. Old outputs are pruned after 60 days.
 *   node scripts/riq-schedule.js [--dry-run] [--now 2026-12-07]  */
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), DIR = path.join(ROOT, '.local', 'riq'), STATE = path.join(DIR, 'schedule-state.json'), KEEP_DAYS = 60;

/** The jobs due at `now` that have not run for their period yet. Pure: tested in tests/riq-more.test.js. */
function due(now, state = {}) {
  const d = new Date(now), day = d.toISOString().slice(0, 10), mon = d.getUTCDay() === 1;
  const prev = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
  const week = (() => { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7))); return t.toISOString().slice(0, 10); })();
  const jobs = [];
  if (state.hygiene !== day) jobs.push({ job: 'hygiene', period: day, args: ['hygiene', '--all', '--save'] });
  if (mon && state.digest !== week) jobs.push({ job: 'digest', period: week, args: ['digest', '--save'] });
  if (d.getUTCDate() <= 5 && state.evidence !== prev) jobs.push({ job: 'evidence', period: prev, month: prev });
  return jobs;
}

function riq(args) {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'riq.js'), ...args], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60000 });
  return { ok: r.status === 0, out: r.stdout || '', err: (r.stderr || '').trim().slice(-600) };
}
function prune(now) {
  if (!fs.existsSync(DIR)) return 0; let n = 0;
  for (const f of fs.readdirSync(DIR)) { if (!/^(hygiene|digest|evidence)-.*\.(json|txt)$/.test(f)) continue; const p = path.join(DIR, f); if (now - fs.statSync(p).mtimeMs > KEEP_DAYS * 864e5) { fs.unlinkSync(p); n++; } }
  return n;
}

function main(argv) {
  const opt = f => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined; }, dry = argv.includes('--dry-run');
  const now = opt('--now') ? Date.parse(opt('--now') + 'T12:00:00Z') : Date.now();
  fs.mkdirSync(DIR, { recursive: true });
  const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {}, jobs = due(now, state);
  const log = m => console.log(`${new Date().toISOString()} ${m}`);
  if (!jobs.length) { log('nothing due'); return 0; }
  let failed = 0;
  for (const j of jobs) {
    if (dry) { log(`would run ${j.job} (${j.period})`); continue; }
    if (j.job === 'evidence') {
      const t = riq(['teams']); if (!t.ok) { log('evidence: teams failed: ' + t.err); failed++; continue; }
      let bad = 0; const teams = JSON.parse(t.out).teams || [];
      for (const x of teams) { const r = riq(['evidence', x.teamId, '--month', j.month, '--save']); if (!r.ok) { bad++; log(`evidence ${x.teamId}: ${r.err}`); } }
      log(`evidence ${j.month}: ${teams.length - bad}/${teams.length} teams`);
      if (bad === teams.length && teams.length) { failed++; continue; }
    } else {
      const r = riq(j.args); log(`${j.job} ${j.period}: ${r.ok ? 'ok' : 'FAILED ' + r.err}`); if (!r.ok) { failed++; continue; }
    }
    state[j.job] = j.period; fs.writeFileSync(STATE, JSON.stringify(state, null, 2));
  }
  if (!dry) log(`pruned ${prune(Date.now())} old file(s)`);
  return failed ? 1 : 0;   // a failed job (e.g. expired sf session) is retried on the next run
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { due };
