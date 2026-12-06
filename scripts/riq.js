#!/usr/bin/env node
'use strict';
/* ReleaseIQ read-only tool layer for people and agents (skills releaseiq-ask and releaseiq-hygiene).
 *   node scripts/riq.js teams                      teams that have a ReleaseIQ plan
 *   node scripts/riq.js plan <team>                one team's plan with GUS links (projects, epics, workstreams)
 *   node scripts/riq.js hygiene <team> [--month YYYY-MM] [--no-gus]
 *   node scripts/riq.js hygiene --all              every team
 *   node scripts/riq.js onboard <team>             readiness checklist for any GUS scrum team (releaseiq-onboard)
 *   node scripts/riq.js evidence <team> --month YYYY-MM   GUS work evidence per epic for monthly drafts (releaseiq-monthly-review)
 *   node scripts/riq.js capacity <team>            engineer capacity vs ABL/BTL days, in days (releaseiq-plan)
 *   node scripts/riq.js digest [--month YYYY-MM]   weekly Slack-ready text from hygiene --all (written to .local only; never sent)
 *   node scripts/riq.js readout <team> --wins 266 --plans 268   executive readout evidence (releaseiq-exec-readout)
 *   add --save to also write the JSON to .local/riq/ (private; never Git or Pages)
 * <team> is a scrum team id or a unique part of its name.
 * Reads production GUS through your own `sf` CLI session with the read-only adapter in scripts/lib/gus-readonly.js:
 * queries and GETs only, any write throws. It never changes a plan or a GUS record; hygiene findings are proposals for a person.
 * Output is JSON on stdout. Every record carries its GUS link so answers can show their evidence. */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const planner = require('../backend/plan');
const { ContentStore } = require('../backend/store');
const { parseComments } = require('../backend/comments');
const gus = require('./lib/gus-readonly');
const { hygiene, effortOf, link } = require('./lib/hygiene');

// Same parse as backend/nudge.js hasMonth, without the app's saved Dec/Jan year mapping (only matters for undated headings around a year boundary).
const hasMonth = (row, month) => { const p = parseComments(row.Epic_Health_Comments__c || '', Number(month.slice(0, 4))); return !!String(p.months[month] || '').trim(); };

function view(plan, team) {
  const proj = new Map((plan.projects || []).map(p => [p.id, p]));
  return {
    team: team.team, teamId: team.teamId, link: link('ADM_Scrum_Team__c', team.teamId),
    projects: (plan.projects || []).map(p => ({ id: p.id, name: p.name || '', gusId: p.gusId || '', link: link('PPM_Project__c', p.gusId) })),
    epics: (plan.epics || []).filter(e => !e.foreign).map((e, i) => ({
      rank: i + 1, id: e.id, name: e.name || '', line: e.line || '', priority: e.priority || '', status: e.status || '',
      project: (proj.get(e.projectId) || {}).name || '', release: e.releaseName || '', owners: e.ownerNames || [],
      effortDaysABL: effortOf(e), gusId: e.gusId || '', link: link('ADM_Epic__c', e.gusId), waitingForGus: !!(plan.gq && plan.gq[e.id]),
      workstreams: (e.workstreams || []).map((w, j) => ({ rank: j + 1, id: w.id, name: w.name || '', line: e.line === 'BTL' ? 'BTL' : (w.line || e.line || ''),
        days: Number(w.days) || 0, engineers: (w.engNames && w.engNames.length ? w.engNames : [w.engName]).filter(Boolean), status: w.status || '', gusId: w.gusId || '', link: link('ADM_Work__c', w.gusId) })),
    })),
  };
}

async function load(sf, store, team) {
  const r = await planner.getPlan(store, team.teamId, null, true);
  if (!r || !r.plan) throw Error('no plan');
  return { plan: r.plan, revision: r.revision || '' };
}
const { gusFor } = require('../backend/suggest');   // the same read-only queries the suggestions inbox runs
const more = require('./lib/riq-more');
const CMDS = ['teams', 'plan', 'hygiene', 'onboard', 'evidence', 'capacity', 'digest', 'readout'];
async function hygieneAll(sf, store, list, { month, noGus }) {
  const res = [];
  for (const t of list) {
    try {
      const { plan, revision } = await load(sf, store, t);
      const g = noGus ? null : await gusFor(sf, plan);
      res.push({ team: t.team, teamId: t.teamId, revision, ...hygiene(plan, g, { month, hasMonth }) });
    } catch (e) { res.push({ team: t.team, teamId: t.teamId, error: String(e.message || e).slice(0, 300) }); }
  }
  return { generatedAt: new Date().toISOString(), source: 'production GUS (read-only, sf CLI session)', note: 'Proposals only. Nothing was changed. Review each finding and apply it in ReleaseIQ or GUS yourself.', teams: res };
}

async function main(argv) {
  const flag = f => argv.includes(f), opt = f => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined; };
  const valued = new Set(['--month', '--wins', '--plans'].map(opt).filter(Boolean));
  const args = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && ['--month', '--wins', '--plans'].includes(argv[i - 1]) && valued.has(a)));
  const [cmd, ...rest] = args, q = rest.join(' ');
  if (!cmd || !CMDS.includes(cmd)) { console.error('usage: node scripts/riq.js teams | plan <team> | hygiene <team>|--all [--month YYYY-MM] [--no-gus] | onboard <team> | evidence <team> --month YYYY-MM | capacity <team> | digest [--month YYYY-MM] | readout <team> --wins NNN --plans NNN   [--save]'); process.exit(2); }
  const month = opt('--month');
  if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw Error('--month must be YYYY-MM');
  const sf = gus.readOnlySf(gus.session()), store = new ContentStore(sf, { shared: true }), ctx = { sf, store, planner };
  let out, text = null;
  if (cmd === 'onboard') out = await more.onboard(ctx, q);   // any GUS team, with or without a plan
  else {
    const teams = await gus.planTeams(sf);
    if (cmd === 'teams') out = { teams: teams.map(t => ({ ...t, link: link('ADM_Scrum_Team__c', t.teamId) })) };
    else if (cmd === 'plan') { const t = gus.pickTeam(teams, q), { plan, revision } = await load(sf, store, t); out = { revision, ...view(plan, t) }; }
    else if (cmd === 'hygiene') out = await hygieneAll(sf, store, flag('--all') ? teams : [gus.pickTeam(teams, q)], { month, noGus: flag('--no-gus') });
    else if (cmd === 'digest') { out = await hygieneAll(sf, store, teams, { month }); text = more.digest(out); out = { ...out, digest: text }; }
    else if (cmd === 'evidence') { if (!month) throw Error('evidence needs --month YYYY-MM'); out = await more.evidence(ctx, gus.pickTeam(teams, q), month); }
    else if (cmd === 'capacity') { const t = gus.pickTeam(teams, q), { plan, revision } = await load(sf, store, t); out = { team: t.team, teamId: t.teamId, revision, ...more.capacity(plan) }; }
    else { const w = opt('--wins'), p = opt('--plans'); if (!/^\d{3}$/.test(w || '') || !/^\d{3}$/.test(p || '')) throw Error('readout needs --wins NNN --plans NNN'); out = await more.readout(ctx, gus.pickTeam(teams, q), w, p); }
  }
  const json = JSON.stringify(out, null, 2);
  if (flag('--save')) {
    const dir = path.join(ROOT, '.local', 'riq'); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, `${cmd}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`); fs.writeFileSync(f, json);
    console.error('Saved ' + path.relative(ROOT, f));
    if (text != null) { const tf = f.replace(/\.json$/, '.txt'); fs.writeFileSync(tf, text); console.error('Saved ' + path.relative(ROOT, tf) + ' (not sent: Slack posting stays off until a channel is confirmed)'); }
  }
  console.log(json);
}

if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(String(e.message || e)); process.exit(1); });
module.exports = { view, hasMonth, main, CMDS };
