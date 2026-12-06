#!/usr/bin/env node
'use strict';
/* Epic and workstream order baseline (AGENTS.md: order is non-negotiable).
 *   node scripts/order-baseline.js capture    read every team's live plan and save its epic/workstream order as the baseline
 *   node scripts/order-baseline.js compare    show what moved since the last baseline (read-only)
 *   node scripts/order-baseline.js daily      capture, then commit order-snapshots/YYYY-MM-DD.json (ranks + IDs only, NO names) to origin main/master
 *                                             through a separate clone in .local/order-snapshot-git (your working tree is never touched).
 *                                             --catchup: do nothing if today's snapshot is already in Git (launchd RunAtLoad).
 * The repo is PUBLIC: the Git copy carries only ranks and ReleaseIQ/GUS record IDs. Names and the full snapshot stay in .local/order-baseline/.
 * Reads production GUS through your own `sf` CLI session (org GusProduction, or $GUS_ORG) with a READ-ONLY adapter: queries and GETs only;
 * any create, update, delete or non-GET request throws, so the plan loader's background maintenance can never change data.
 * Output goes to .local/order-baseline/ (private: plan content never goes to Git or Pages).
 */
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, '.local', 'order-baseline');
const planner = require('../backend/plan');
const { ContentStore } = require('../backend/store');
const { session, readOnlySf, allRows, planTeams } = require('./lib/gus-readonly');   // read-only: queries and GETs only, any write throws

function orderOf(plan) {
  const proj = new Map((plan.projects || []).map(p => [p.id, p]));
  return {
    projects: (plan.projects || []).map((p, i) => ({ rank: i + 1, id: p.id, gusId: p.gusId || '', name: p.name || '' })),
    epics: (plan.epics || []).map((e, i) => ({ rank: i + 1, id: e.id, gusId: e.gusId || '', name: e.name || '', project: (proj.get(e.projectId) || {}).name || '',
      workstreams: (e.workstreams || []).map((w, j) => ({ rank: j + 1, id: w.id, gusId: w.gusId || '', name: w.name || '' })) })),
  };
}
async function capture() {
  const sf = readOnlySf(session()), store = new ContentStore(sf, { shared: true });
  const planTeamList = await planTeams(sf), ids = planTeamList.map(t => t.teamId), names = new Map(planTeamList.map(t => [t.teamId, t.team]));
  const teams = [];
  for (const id of ids) {
    try {
      const r = await planner.getPlan(store, id, null, true), plan = r && r.plan;
      if (!plan || !(plan.epics || []).length) continue;
      teams.push({ teamId: id, team: names.get(id) || names.get(id.slice(0, 15)) || '', revision: r.revision || '', ...orderOf(plan) });
    } catch (e) { teams.push({ teamId: id, team: names.get(id) || '', error: String(e.message || e).slice(0, 300) }); }
  }
  const snap = { capturedAt: new Date().toISOString(), source: 'production GUS (read-only, sf CLI session)', teams };
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, 'baseline-' + snap.capturedAt.replace(/[:.]/g, '-') + '.json');
  fs.writeFileSync(file, JSON.stringify(snap, null, 2)); fs.writeFileSync(path.join(OUT, 'baseline-latest.json'), JSON.stringify(snap, null, 2));
  for (const t of teams) console.log(t.error ? `  ${t.team || t.teamId}: NOT CAPTURED (${t.error})` : `  ${t.team || t.teamId}: ${t.epics.length} epics, ${t.epics.reduce((a, e) => a + e.workstreams.length, 0)} workstreams, revision ${t.revision}`);
  console.log(`Baseline saved: ${path.relative(ROOT, file)} (${teams.filter(t => !t.error).length} team plan(s))`);
  return snap;
}
async function compare() {
  const bf = path.join(OUT, 'baseline-latest.json');
  if (!fs.existsSync(bf)) throw Error('No baseline yet. Run: node scripts/order-baseline.js capture');
  const base = JSON.parse(fs.readFileSync(bf, 'utf8'));
  const sf = readOnlySf(session()), store = new ContentStore(sf, { shared: true });
  for (const b of base.teams.filter(t => !t.error)) {
    let now; try { const r = await planner.getPlan(store, b.teamId, null, true); if (!r || !r.plan) throw Error('no plan'); now = orderOf(r.plan); } catch (e) { console.log(`  ${b.team || b.teamId}: NOT READ (${String(e.message || e).slice(0, 200)})`); continue; }
    const moved = [];
    const be = b.epics.filter(e => now.epics.some(x => x.id === e.id)).map(e => e.id), ne = now.epics.filter(e => b.epics.some(x => x.id === e.id)).map(e => e.id);
    if (be.join() !== ne.join()) moved.push('epic order changed');
    for (const e of now.epics) { const o = b.epics.find(x => x.id === e.id); if (!o) continue; const ow = o.workstreams.map(w => w.id).filter(id => e.workstreams.some(w => w.id === id)), nw = e.workstreams.map(w => w.id).filter(id => o.workstreams.some(w => w.id === id)); if (ow.join() !== nw.join()) moved.push(`workstreams reordered in "${e.name}"`); }
    const added = now.epics.length - now.epics.filter(e => b.epics.some(x => x.id === e.id)).length, gone = b.epics.filter(e => !now.epics.some(x => x.id === e.id)).length;
    console.log(`  ${b.team || b.teamId}: ${moved.length ? moved.join('; ') : 'same order as baseline'}${added ? `; ${added} epic(s) added` : ''}${gone ? `; ${gone} epic(s) removed` : ''}`);
  }
}
// Public Git copy: ranks and record IDs only (no team, project, epic or workstream names, no error text).
function publicView(snap) {
  return { capturedAt: snap.capturedAt, note: 'Epic/workstream order per team plan: ranks and IDs only. Names stay private. Written by scripts/order-baseline.js daily.',
    teams: snap.teams.map(t => t.error ? { teamId: t.teamId, captured: false } : { teamId: t.teamId, captured: true, revision: t.revision,
      projects: t.projects.map(p => ({ rank: p.rank, id: p.id, gusId: p.gusId })),
      epics: t.epics.map(e => ({ rank: e.rank, id: e.id, gusId: e.gusId, workstreams: e.workstreams.map(w => ({ rank: w.rank, id: w.id, gusId: w.gusId })) })) }) };
}
const GITDIR = path.join(ROOT, '.local', 'order-snapshot-git');
const git = (...a) => execFileSync('git', ['-C', GITDIR, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function syncClone() {
  if (!fs.existsSync(path.join(GITDIR, '.git'))) {
    const url = execFileSync('git', ['-C', ROOT, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
    execFileSync('git', ['clone', '--quiet', '--depth', '20', '--branch', 'main', url, GITDIR], { stdio: 'inherit' });
  }
  git('fetch', '--quiet', 'origin', 'main'); git('reset', '--quiet', '--hard', 'origin/main');   // this clone is ours alone
}
async function daily() {
  const day = today(), rel = 'order-snapshots/' + day + '.json';
  if (process.argv.includes('--catchup')) { syncClone(); if (fs.existsSync(path.join(GITDIR, rel))) { console.log(new Date().toISOString() + ' ' + rel + ' already in Git; nothing to do'); return; } }
  const snap = await capture(), body = JSON.stringify(publicView(snap), null, 1) + '\n';
  if (!snap.teams.some(t => !t.error)) throw Error('no team plan captured; nothing committed');
  for (let attempt = 1; ; attempt++) {
    syncClone();
    fs.mkdirSync(path.join(GITDIR, 'order-snapshots'), { recursive: true }); fs.writeFileSync(path.join(GITDIR, rel), body);
    git('add', '--', rel);
    if (!git('status', '--porcelain', '--', rel)) { console.log(rel + ' unchanged; nothing to commit'); return; }
    git('commit', '--quiet', '--no-verify', '-m', `Order snapshot ${day} (${snap.teams.filter(t => !t.error).length} team plans, ranks + IDs only) [skip ci]`, '--', rel);
    try { git('push', '--quiet', 'origin', 'HEAD:main', 'HEAD:master'); console.log(new Date().toISOString() + ' committed and pushed ' + rel + ' (' + git('rev-parse', '--short', 'HEAD') + ')'); return; }
    catch (e) { if (attempt >= 3) throw e; console.log('push rejected (main moved); retrying'); }
  }
}
const mode = process.argv[2] || 'capture';
(mode === 'compare' ? compare() : mode === 'daily' ? daily() : capture()).catch(e => { console.error(String(e.message || e)); process.exit(1); });
