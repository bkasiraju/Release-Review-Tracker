#!/usr/bin/env node
'use strict';
/* Epic and workstream order baseline (AGENTS.md: order is non-negotiable).
 *   node scripts/order-baseline.js capture    read every team's live plan and save its epic/workstream order as the baseline
 *   node scripts/order-baseline.js compare    show what moved since the last baseline (read-only)
 * Reads production GUS through your own `sf` CLI session (org GusProduction, or $GUS_ORG) with a READ-ONLY adapter: queries and GETs only;
 * any create, update, delete or non-GET request throws, so the plan loader's background maintenance can never change data.
 * Output goes to .local/order-baseline/ (private: plan content never goes to Git or Pages).
 */
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, '.local', 'order-baseline');
const planner = require('../backend/plan');
const { ContentStore } = require('../backend/store');
const API = '/services/data/v62.0';

function session() {
  const raw = execFileSync('sf', ['org', 'display', '--target-org', process.env.GUS_ORG || 'GusProduction', '--json'], { encoding: 'utf8', env: { ...process.env, SF_DISABLE_LOG_FILE: 'true' } });
  const r = JSON.parse(raw).result || {};
  if (!r.accessToken || !r.instanceUrl) throw Error('No GUS session. Run: sf org login web --instance-url https://gus.my.salesforce.com --alias GusProduction');
  return r;
}
function readOnlySf({ accessToken, instanceUrl }) {
  const get = async url => {
    if (/^https?:/i.test(url) && !url.startsWith(instanceUrl + '/')) throw Error('read-only: refusing to send the session to ' + url.slice(0, 80));
    const res = await fetch(url.startsWith('http') ? url : instanceUrl + url, { headers: { Authorization: 'Bearer ' + accessToken } });
    if (!res.ok) throw Error('GUS HTTP ' + res.status + ': ' + (await res.text()).slice(0, 200));
    const t = res.headers.get('content-type') || '';
    return t.includes('json') ? res.json() : Buffer.from(await res.arrayBuffer());
  };
  const refuse = what => async () => { throw Error('read-only: ' + what + ' refused'); };
  return {
    query: q => get(API + '/query?q=' + encodeURIComponent(q)),
    queryMore: url => get(url),
    request: arg => { if (typeof arg === 'string') return get(arg); if (arg && (!arg.method || arg.method === 'GET') && arg.url) return get(arg.url); return refuse('request ' + (arg && arg.method))(); },
    create: refuse('create'), update: refuse('update'), delete: refuse('delete'), upsert: refuse('upsert'), sobject: () => ({ create: refuse('create'), update: refuse('update'), destroy: refuse('delete') }),
  };
}
async function allRows(sf, q) { let p = await sf.query(q); const rows = [...(p.records || [])]; while (p.done === false && p.nextRecordsUrl) { p = await sf.queryMore(p.nextRecordsUrl); rows.push(...(p.records || [])); } return rows; }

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
  const titles = await allRows(sf, "SELECT Title FROM ContentVersion WHERE Title LIKE 'CFSMonthlyReview_v1_settings_plan-%' AND IsLatest = true");
  const ids = [...new Set(titles.map(r => r.Title.slice('CFSMonthlyReview_v1_settings_plan-'.length)))].filter(id => /^[a-zA-Z0-9]{15,18}$/.test(id));
  const names = new Map();
  if (ids.length) for (const r of await allRows(sf, `SELECT Id, Name FROM ADM_Scrum_Team__c WHERE Id IN (${ids.map(i => `'${i}'`).join(',')})`)) { names.set(r.Id, r.Name); names.set(r.Id.slice(0, 15), r.Name); }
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
const mode = process.argv[2] || 'capture';
(mode === 'compare' ? compare() : capture()).catch(e => { console.error(String(e.message || e)); process.exit(1); });
