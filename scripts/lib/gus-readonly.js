'use strict';
/* Read-only production GUS access for local tools and agents (scripts/riq.js, scripts/order-baseline.js).
 * Uses your own `sf` CLI session (org GusProduction, or $GUS_ORG). The adapter allows queries and GETs only:
 * any create, update, delete, upsert or non-GET request throws, and the session is never sent to another host.
 * Nothing here writes files; callers keep private output in .local/ (never Git or Pages). */
const { execFileSync } = require('child_process');
const API = '/services/data/v62.0';
const ORG = process.env.GUS_ORG || 'GusProduction', SFENV = { ...process.env, SF_DISABLE_LOG_FILE: 'true' };
const PLAN_TITLE = 'CFSMonthlyReview_v1_settings_plan-';
const ID = /^[a-zA-Z0-9]{15,18}$/;

function session() {
  // A cheap query first makes sf refresh an expired access token (org display alone can return a stale one).
  try { execFileSync('sf', ['data', 'query', '-q', 'SELECT Id FROM Organization LIMIT 1', '--target-org', ORG, '--json'], { encoding: 'utf8', env: SFENV, stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) {}
  let raw;
  try { raw = execFileSync('sf', ['org', 'display', '--target-org', ORG, '--json'], { encoding: 'utf8', env: SFENV, stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch (_) { raw = '{}'; }
  const r = JSON.parse(raw || '{}').result || {};
  if (!r.accessToken || !r.instanceUrl) throw Error('No GUS session. Run: sf org login web --instance-url https://gus.my.salesforce.com --alias ' + ORG);
  return r;
}

/** A jsforce-like connection that can only read. `fetchImpl` is for tests. */
function readOnlySf({ accessToken, instanceUrl }, fetchImpl) {
  const f = fetchImpl || fetch;
  const origin = new URL(instanceUrl).origin;
  if (!/^https:\/\/[a-z0-9.-]+\.(salesforce|force)\.com$/i.test(origin)) throw Error('read-only: ' + origin + ' is not a Salesforce host');
  const get = async url => {
    let u; try { u = new URL(url, origin + '/'); } catch (_) { throw Error('read-only: bad URL'); }
    if (u.origin !== origin) throw Error('read-only: refusing to send the session to ' + String(url).slice(0, 80));
    // redirect: 'error' so a redirect can never carry the session anywhere else.
    const res = await f(u.href, { method: 'GET', redirect: 'error', headers: { Authorization: 'Bearer ' + accessToken } });
    if (!res.ok) throw Error('GUS HTTP ' + res.status + ': ' + (await res.text()).slice(0, 200));
    const t = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
    return t.includes('json') ? res.json() : Buffer.from(await res.arrayBuffer());
  };
  const refuse = what => async () => { throw Error('read-only: ' + what + ' refused'); };
  return {
    readOnly: true,
    query: q => get(API + '/query?q=' + encodeURIComponent(q)),
    queryMore: url => get(url),
    request: arg => { if (typeof arg === 'string') return get(arg); if (arg && (!arg.method || String(arg.method).toUpperCase() === 'GET') && arg.url) return get(arg.url); return refuse('request ' + (arg && arg.method))(); },
    create: refuse('create'), update: refuse('update'), delete: refuse('delete'), destroy: refuse('delete'), upsert: refuse('upsert'),
    sobject: () => ({ create: refuse('create'), update: refuse('update'), destroy: refuse('delete'), upsert: refuse('upsert') }),
  };
}

async function allRows(sf, q) {
  let p = await sf.query(q); const rows = [...(p.records || [])];
  while (p.done === false && p.nextRecordsUrl) { p = await sf.queryMore(p.nextRecordsUrl); rows.push(...(p.records || [])); }
  return rows;
}
const inList = ids => ids.map(i => { if (!ID.test(i)) throw Error('bad id ' + i); return `'${i}'`; }).join(',');
/** Query `SELECT <fields> FROM <obj> WHERE <field> IN (ids)` in chunks of 100. */
async function byIds(sf, fields, obj, field, ids) {
  const out = [], list = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < list.length; i += 100) out.push(...await allRows(sf, `SELECT ${fields} FROM ${obj} WHERE ${field} IN (${inList(list.slice(i, i + 100))})`));
  return out;
}

/** Teams that have a ReleaseIQ plan: [{teamId, team}]. */
async function planTeams(sf) {
  const like = PLAN_TITLE.replace(/_/g, '\\_');
  let titles;   // one row per team (GROUP BY), like backend/store.js list; plain query if the aggregate is refused
  try { titles = (await sf.query(`SELECT Title FROM ContentVersion WHERE Title LIKE '${like}%' GROUP BY Title LIMIT 2000`)).records || []; }
  catch (_) { titles = await allRows(sf, `SELECT Title FROM ContentVersion WHERE Title LIKE '${like}%' AND IsLatest = true`); }
  const ids = [...new Set(titles.map(r => r.Title.slice(PLAN_TITLE.length)))].filter(id => ID.test(id));
  const names = new Map();
  for (const r of await byIds(sf, 'Id, Name', 'ADM_Scrum_Team__c', 'Id', ids)) { names.set(r.Id, r.Name); names.set(r.Id.slice(0, 15), r.Name); }
  return ids.map(id => ({ teamId: id, team: names.get(id) || names.get(id.slice(0, 15)) || '' })).sort((a, b) => a.team.localeCompare(b.team));
}
/** Pick one team by id or by (unique) case-insensitive name match. */
function pickTeam(teams, q) {
  const s = String(q || '').trim(); if (!s) throw Error('Name a team (id or part of its name).');
  const id = teams.find(t => t.teamId === s || t.teamId.slice(0, 15) === s.slice(0, 15) && ID.test(s)); if (id) return id;
  const exact = teams.filter(t => t.team.toLowerCase() === s.toLowerCase()); if (exact.length === 1) return exact[0];
  const hit = teams.filter(t => t.team.toLowerCase().includes(s.toLowerCase()));
  if (hit.length === 1) return hit[0];
  throw Error(hit.length ? `"${s}" matches ${hit.length} teams: ${hit.map(t => t.team).join(', ')}` : `No ReleaseIQ plan for a team matching "${s}"`);
}

module.exports = { API, ORG, PLAN_TITLE, session, readOnlySf, allRows, byIds, planTeams, pickTeam };
