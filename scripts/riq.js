#!/usr/bin/env node
'use strict';
/* ReleaseIQ read-only tool layer for people and agents (skills releaseiq-ask and releaseiq-hygiene).
 *   node scripts/riq.js teams                      teams that have a ReleaseIQ plan
 *   node scripts/riq.js plan <team>                one team's plan with GUS links (projects, epics, workstreams)
 *   node scripts/riq.js hygiene <team> [--month YYYY-MM] [--no-gus]
 *   node scripts/riq.js hygiene --all              every team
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
const { hygiene, linkedIds, effortOf, link } = require('./lib/hygiene');

const EPIC_F = 'Id, Name, Project__c, Project__r.Name, Planned_Release__c, Planned_Release__r.Name, Planned_Story_Points__c, Health__c, Development_Lead__c, Development_Lead__r.Name, Epic_Health_Comments__c';
const WORK_F = 'Id, Name, Subject__c, Status__c, Assignee__c, Assignee__r.Name, Epic__c';
const id15 = v => String(v || '').slice(0, 15);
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
async function gusFor(sf, plan) {
  const ids = linkedIds(plan), epics = new Map(), stories = new Map();
  for (const r of await gus.byIds(sf, EPIC_F, 'ADM_Epic__c', 'Id', ids.epics)) epics.set(id15(r.Id), r);
  for (const r of await gus.byIds(sf, WORK_F, 'ADM_Work__c', 'Id', ids.stories)) stories.set(id15(r.Id), r);
  return { epics, stories, read: true };
}

async function main(argv) {
  const args = argv.filter(a => !a.startsWith('--')), flag = f => argv.includes(f), opt = f => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined; };
  const [cmd, ...rest] = args, q = rest.filter(a => a !== opt('--month')).join(' ');
  if (!cmd || !['teams', 'plan', 'hygiene'].includes(cmd)) { console.error('usage: node scripts/riq.js teams | plan <team> | hygiene <team>|--all [--month YYYY-MM] [--no-gus] [--save]'); process.exit(2); }
  const month = opt('--month');
  if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw Error('--month must be YYYY-MM');
  const sf = gus.readOnlySf(gus.session()), store = new ContentStore(sf, { shared: true });
  const teams = await gus.planTeams(sf);
  let out;
  if (cmd === 'teams') out = { teams: teams.map(t => ({ ...t, link: link('ADM_Scrum_Team__c', t.teamId) })) };
  else if (cmd === 'plan') { const t = gus.pickTeam(teams, q), { plan, revision } = await load(sf, store, t); out = { revision, ...view(plan, t) }; }
  else {
    const list = flag('--all') ? teams : [gus.pickTeam(teams, q)], res = [];
    for (const t of list) {
      try {
        const { plan, revision } = await load(sf, store, t);
        const g = flag('--no-gus') ? null : await gusFor(sf, plan);
        res.push({ team: t.team, teamId: t.teamId, revision, ...hygiene(plan, g, { month, hasMonth }) });
      } catch (e) { res.push({ team: t.team, teamId: t.teamId, error: String(e.message || e).slice(0, 300) }); }
    }
    out = { generatedAt: new Date().toISOString(), source: 'production GUS (read-only, sf CLI session)', note: 'Proposals only. Nothing was changed. Review each finding and apply it in ReleaseIQ or GUS yourself.', teams: res };
  }
  const json = JSON.stringify(out, null, 2);
  if (flag('--save')) {
    const dir = path.join(ROOT, '.local', 'riq'); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, `${cmd}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`); fs.writeFileSync(f, json);
    console.error('Saved ' + path.relative(ROOT, f));
  }
  console.log(json);
}

if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(String(e.message || e)); process.exit(1); });
module.exports = { view, hasMonth, main };
