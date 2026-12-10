'use strict';
/* Daily backup of every team's ReleaseIQ plan data to Git (user, 10 Dec 2026, after the r115.21 Pull removed 166 MQ rows).
 *
 *   node scripts/plan-backup.js daily [--catchup]   read every team plan (stored copy + journal, read-only), encrypt it and commit
 *                                                   plan-backups/YYYY-MM-DD.enc + plan-backups/INDEX.json to origin main/master
 *                                                   through the separate clone .local/order-snapshot-git (your working tree is never touched)
 *   node scripts/plan-backup.js list                dates in Git with per-team epic/row counts
 *   node scripts/plan-backup.js show <date> [team]  decrypt to .local/plan-backups/<date>.json (private) and print counts
 *   node scripts/plan-backup.js restore <date> <team> [--apply]
 *                                                   rows in the backup that are missing from the team's live plan, put back with their rank
 *                                                   (one plan journal edit; dry run unless --apply; never writes GUS work items)
 *
 * The repo is public, so the plan (names, engineers, leave, days) is encrypted with AES-256-GCM. The key is in .local/plan-backup.key
 * (never in Git) with a copy in the macOS Keychain (service releaseiq-plan-backup). Without the key the backups cannot be read:
 * keep a copy of it somewhere safe. INDEX.json holds team ids, counts and hashes only (no names).
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), LOCAL = path.join(ROOT, '.local'), KEYFILE = path.join(LOCAL, 'plan-backup.key');
const GITDIR = path.join(LOCAL, 'order-snapshot-git'), DIR = 'plan-backups', KC = 'releaseiq-plan-backup';
const FORMAT = 'riq-plan-backup-1';

/* ---------- pure parts (tests/plan-backup.test.js) ---------- */
const rowsOf = p => ((p && p.epics) || []).reduce((a, e) => a + ((e && e.workstreams) || []).length, 0);
function seal(obj, key) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify(obj)))), c.final()]);
  return JSON.stringify({ format: FORMAT, alg: 'aes-256-gcm+gzip', iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: body.toString('base64') }) + '\n';
}
function unseal(text, key) {
  const o = JSON.parse(text); if (o.format !== FORMAT) throw Error('not a ReleaseIQ plan backup');
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(o.iv, 'base64')); d.setAuthTag(Buffer.from(o.tag, 'base64'));
  return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(Buffer.from(o.data, 'base64')), d.final()])).toString('utf8'));
}
// Public index entry: ids, counts and hashes only. `fp` is an HMAC of the content (so unchanged days are skipped) that reveals nothing without the key.
function indexEntry(snap, key, file, sealed) {
  const teams = snap.teams.map(t => t.error ? { teamId: t.teamId, captured: false } : { teamId: t.teamId, captured: true, epics: ((t.plan && t.plan.epics) || []).length, rows: rowsOf(t.plan) });
  return { date: snap.date, capturedAt: snap.capturedAt, file, sha256: crypto.createHash('sha256').update(sealed).digest('hex'), fp: fingerprint(snap, key), teams };
}
const fingerprint = (snap, key) => crypto.createHmac('sha256', key).update(JSON.stringify(snap.teams.map(t => [t.teamId, t.revision || '', t.plan || null]))).digest('hex');
const k15 = id => String(id || '').slice(0, 15);
const storyKey = w => k15(w && (w.storyId || w.gusId));
/** Journal ops that put back the backup's rows missing from `cur` (by row id, skipping a row whose GUS story is already on the epic), then the backup's order. */
function restoreOps(cur, bak) {
  const ops = [], rep = { add: 0, epics: 0, skippedDup: 0, goneEpics: 0, hidden: 0 };
  for (const be of (bak && bak.epics) || []) {
    const ce = ((cur && cur.epics) || []).find(e => e.id === be.id); if (!ce) { if (((be.workstreams) || []).length) rep.goneEpics++; continue; }
    const cw = ce.workstreams || [], hidden = ce.subs || [], have = new Set(cw.map(w => w && w.id)), byStory = new Map(cw.filter(storyKey).map(w => [storyKey(w), w]));
    // rows hidden as GUS child stories (r115.23) are not missing: they stay hidden
    const hid = new Set(hidden.map(w => w && w.id)), hidStory = new Set(hidden.map(storyKey).filter(Boolean));
    const order = []; let touched = false;
    for (const w of be.workstreams || []) {
      if (!w || !w.id) continue;
      if (have.has(w.id)) { order.push(w.id); continue; }
      if (hid.has(w.id) || (storyKey(w) && hidStory.has(storyKey(w)))) { rep.hidden++; continue; }
      const dup = storyKey(w) && byStory.get(storyKey(w)); if (dup) { order.push(dup.id); rep.skippedDup++; continue; }
      ops.push({ o: 'wa', e: ce.id, w: w.id, v: JSON.parse(JSON.stringify(w)) }); order.push(w.id); have.add(w.id); rep.add++; touched = true;
    }
    if (touched) { ops.push({ o: 'wo', e: ce.id, ids: order }); rep.epics++; }
  }
  return { ops, rep };
}

/* ---------- key, Git, GUS ---------- */
function loadKey(create) {
  if (fs.existsSync(KEYFILE)) return Buffer.from(fs.readFileSync(KEYFILE, 'utf8').trim(), 'hex');
  try { const hex = execFileSync('security', ['find-generic-password', '-s', KC, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); if (/^[0-9a-f]{64}$/.test(hex)) { fs.mkdirSync(LOCAL, { recursive: true }); fs.writeFileSync(KEYFILE, hex + '\n', { mode: 0o600 }); return Buffer.from(hex, 'hex'); } } catch (_) {}
  if (!create) throw Error('No backup key: ' + path.relative(ROOT, KEYFILE) + ' (or Keychain item ' + KC + ') is missing. Backups already exist in Git, so put the saved key back; a new key cannot read them.');
  const hex = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(LOCAL, { recursive: true }); fs.writeFileSync(KEYFILE, hex + '\n', { mode: 0o600 });
  try { execFileSync('security', ['add-generic-password', '-U', '-s', KC, '-a', process.env.USER || 'releaseiq', '-w', hex], { stdio: 'ignore' }); } catch (_) { console.log('note: could not copy the key to the Keychain'); }
  console.log('Created a new backup key in ' + path.relative(ROOT, KEYFILE) + ' (and the Keychain). Keep a copy somewhere safe: without it the backups cannot be read.');
  return Buffer.from(hex, 'hex');
}
const git = (...a) => execFileSync('git', ['-C', GITDIR, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
function syncClone() {
  if (!fs.existsSync(path.join(GITDIR, '.git'))) {
    const url = execFileSync('git', ['-C', ROOT, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
    execFileSync('git', ['clone', '--quiet', '--depth', '20', '--branch', 'main', url, GITDIR], { stdio: 'inherit' });
  }
  git('fetch', '--quiet', 'origin', 'main'); git('reset', '--quiet', '--hard', 'origin/main');   // this clone is ours alone
}
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const readIndex = () => { const f = path.join(GITDIR, DIR, 'INDEX.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { note: 'Encrypted daily ReleaseIQ plan backups (scripts/plan-backup.js). Ids, counts and hashes only.', backups: [] }; };
function gus() {
  const { session, readOnlySf } = require('./lib/gus-readonly'), { ContentStore } = require('../backend/store');
  const s = session(), sf = readOnlySf(s); return { s, sf, store: new ContentStore(sf, { shared: true }) };
}

async function capture() {
  const planner = require('../backend/plan'), { planTeams } = require('./lib/gus-readonly'), { sf, store } = gus();
  const teams = [];
  for (const t of await planTeams(sf)) {
    try { const r = await planner.getPlan(store, t.teamId, null, true); teams.push({ teamId: t.teamId, team: t.team, revision: (r && r.revision) || '', plan: (r && r.plan) || null }); }
    catch (e) { teams.push({ teamId: t.teamId, team: t.team, error: String(e.message || e).slice(0, 300) }); }
  }
  return { format: FORMAT, date: today(), capturedAt: new Date().toISOString(), source: 'production GUS Apps store (read-only, sf CLI session)', teams };
}
async function daily() {
  syncClone();
  // a new key is made only for the very first backup: with backups already in Git a missing key means it was lost, and a new one would split the history
  const key = loadKey(!readIndex().backups.length), day = today(), rel = `${DIR}/${day}.enc`;
  if (process.argv.includes('--catchup') && fs.existsSync(path.join(GITDIR, rel))) { console.log(new Date().toISOString() + ' ' + rel + ' already in Git; nothing to do'); return; }
  const snap = await capture();
  if (!snap.teams.some(t => !t.error && t.plan)) throw Error('no team plan captured; nothing committed');
  for (const t of snap.teams) console.log(`  ${t.team || t.teamId}: ${t.error ? 'NOT CAPTURED (' + t.error + ')' : ((t.plan && t.plan.epics) || []).length + ' epics, ' + rowsOf(t.plan) + ' rows'}`);
  for (let attempt = 1; ; attempt++) {
    syncClone();
    const idx = readIndex(), last = idx.backups[idx.backups.length - 1];
    if (last && last.fp === fingerprint(snap, key) && last.date !== day) { console.log('plan data unchanged since ' + last.date + '; nothing to commit'); return; }
    const sealed = seal(snap, key);
    fs.mkdirSync(path.join(GITDIR, DIR), { recursive: true }); fs.writeFileSync(path.join(GITDIR, rel), sealed);
    idx.backups = idx.backups.filter(b => b.date !== day).concat(indexEntry(snap, key, rel, sealed));
    fs.writeFileSync(path.join(GITDIR, DIR, 'INDEX.json'), JSON.stringify(idx, null, 1) + '\n');
    git('add', '--', DIR);
    if (!git('status', '--porcelain', '--', DIR)) { console.log(rel + ' unchanged; nothing to commit'); return; }
    git('commit', '--quiet', '--no-verify', '-m', `Plan backup ${day} (${snap.teams.filter(t => !t.error).length} team plans, encrypted) [skip ci]`, '--', DIR);
    try { git('push', '--quiet', 'origin', 'HEAD:main', 'HEAD:master'); console.log(new Date().toISOString() + ' committed and pushed ' + rel + ' (' + git('rev-parse', '--short', 'HEAD') + ')'); return; }
    catch (e) { if (attempt >= 3) throw e; console.log('push rejected (main moved); retrying'); }
  }
}
function open(date) {
  syncClone();
  const idx = readIndex(), b = date === 'latest' ? idx.backups[idx.backups.length - 1] : idx.backups.find(x => x.date === date);
  if (!b) throw Error('No backup for ' + date + '. Run: node scripts/plan-backup.js list');
  const text = fs.readFileSync(path.join(GITDIR, b.file), 'utf8');
  if (crypto.createHash('sha256').update(text).digest('hex') !== b.sha256) throw Error('Backup file hash does not match INDEX.json');
  return unseal(text, loadKey(false));
}
const pickTeam = (snap, q) => { const s = String(q || '').toLowerCase(); const hit = snap.teams.filter(t => t.teamId === q || k15(t.teamId) === k15(q) || (t.team || '').toLowerCase().includes(s)); if (hit.length !== 1) throw Error(hit.length ? 'Team "' + q + '" matches ' + hit.map(t => t.team).join(', ') : 'No team "' + q + '" in this backup'); return hit[0]; };
async function show(date, team) {
  const snap = open(date || 'latest'), out = path.join(LOCAL, DIR); fs.mkdirSync(out, { recursive: true });
  const f = path.join(out, snap.date + '.json'); fs.writeFileSync(f, JSON.stringify(snap, null, 1), { mode: 0o600 });
  for (const t of team ? [pickTeam(snap, team)] : snap.teams) console.log(`  ${t.team || t.teamId}: ${t.error ? 'not captured' : ((t.plan && t.plan.epics) || []).length + ' epics, ' + rowsOf(t.plan) + ' rows'}`);
  console.log('Decrypted (private): ' + path.relative(ROOT, f));
}
async function restore(date, team) {
  if (!date || !team) throw Error('Usage: node scripts/plan-backup.js restore <date> <team> [--apply]');
  const snap = open(date), t = pickTeam(snap, team);
  const journal = require('../backend/plan-journal'), planner = require('../backend/plan'), { applyOps } = require('../backend/plan-ops');
  const { s, sf, store } = gus();
  const live = (await planner.getPlan(store, t.teamId, null, true)).plan;
  const { ops, rep } = restoreOps(live, t.plan);
  console.log(`${t.team}: live ${rowsOf(live)} rows, backup ${snap.date} ${rowsOf(t.plan)} rows -> put back ${rep.add} rows on ${rep.epics} epics (${rep.skippedDup} already there as another row, ${rep.goneEpics} epics no longer in the plan)`);
  if (ops.length) console.log('after restore: ' + rowsOf(applyOps(JSON.parse(JSON.stringify(live)), ops)) + ' rows');
  if (!process.argv.includes('--apply') || !ops.length) { console.log(ops.length ? 'DRY RUN: nothing written. Add --apply to write.' : 'Nothing to restore.'); return; }
  // Writes only ContentVersion rows (and their org share), through the backend's own journal: the same thing a planner save does.
  const origin = new URL(s.instanceUrl).origin, OK = new Set(['ContentVersion', 'ContentDocumentLink']);
  store.sf = { ...sf, create: async (obj, values) => {
    if (!OK.has(obj)) throw Error('restore: create ' + obj + ' refused');
    const res = await fetch(origin + '/services/data/v62.0/sobjects/' + obj, { method: 'POST', redirect: 'error', headers: { Authorization: 'Bearer ' + s.accessToken, 'Content-Type': 'application/json' }, body: JSON.stringify(values) });
    const j = await res.json(); if (!res.ok) throw Error('GUS HTTP ' + res.status + ': ' + JSON.stringify(j).slice(0, 300)); return j;
  } };
  const me = ((await sf.query(`SELECT Id, Name FROM User WHERE Username = '${String(s.username || '').replace(/'/g, '')}' LIMIT 1`)).records || [])[0];
  const res = await journal.append(store, t.teamId, { id: crypto.randomBytes(10).toString('hex'), cid: 'riq-backup-restore', ops }, me ? { id: me.Id, name: me.Name } : null);
  console.log('Restored: journal edit ' + res.id);
}
function list() { syncClone(); for (const b of readIndex().backups) console.log(`${b.date}  ${b.teams.filter(t => t.captured).length} teams  ${b.teams.reduce((a, t) => a + (t.rows || 0), 0)} rows  ${b.file}`); }

module.exports = { seal, unseal, indexEntry, fingerprint, restoreOps, rowsOf, FORMAT };
if (require.main === module) {
  const [mode, a, b] = process.argv.slice(2).filter(x => !x.startsWith('--'));
  ({ daily, list, show: () => show(a, b), restore: () => restore(a, b) }[mode] || (() => { throw Error('Usage: node scripts/plan-backup.js daily|list|show|restore'); }))()
    ?.catch?.(e => { console.error(String(e.message || e)); process.exit(1); });
}
