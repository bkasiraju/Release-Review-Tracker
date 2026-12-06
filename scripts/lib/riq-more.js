'use strict';
/* Phase 2/3 agent tools behind scripts/riq.js (read-only; agents propose, people approve):
 *   onboard   readiness checklist for a team (GUS team, members, planned releases, program, ReleaseIQ plan, GUS epics not yet in the plan)
 *   evidence  per epic for one review month: GUS work items and their status changes in that month, the month's health comment if any,
 *             and whether the epic needs a nudge (not Completed, no update and no work evidence). Input for releaseiq-monthly-review drafts.
 *   capacity  per engineer: available days (release window workdays minus leave, holidays, on-call) vs ABL / BTL days; over-capacity
 *             and unestimated work. Days only (no story points).
 *   digest    weekly text built from hygiene results (Slack-ready, written to .local only; nothing is sent)
 *   readout   evidence for the executive readout deck (backend/exec-slides.js source: wins with approved AI summaries, plans in plan order)
 * Every SOQL id is validated; every record carries its GUS link. */
const { link } = require('../../backend/hygiene');
const { parseComments } = require('../../backend/comments');
const ID = /^[a-zA-Z0-9]{15,18}$/, MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/;
const id15 = v => String(v || '').slice(0, 15);
const q = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const inList = ids => ids.map(i => { if (!ID.test(i)) throw Error('bad id ' + i); return `'${i}'`; }).join(',');
async function rows(sf, soql) { let p = await sf.query(soql); const out = [...(p.records || [])]; while (p.done === false && p.nextRecordsUrl && sf.queryMore) { p = await sf.queryMore(p.nextRecordsUrl); out.push(...(p.records || [])); } return out; }
async function chunked(sf, ids, make) { const u = [...new Set(ids.filter(i => ID.test(i)))], out = []; for (let i = 0; i < u.length; i += 100) out.push(...await rows(sf, make(inList(u.slice(i, i + 100))))); return out; }
const monthRange = m => { const [y, mo] = m.split('-').map(Number), n = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`; return { start: `${m}-01T00:00:00Z`, end: `${n}-01T00:00:00Z` }; };
const monthText = (raw, m) => { try { return String(parseComments(String(raw || ''), Number(m.slice(0, 4))).months[m] || '').trim(); } catch (_) { return ''; } };
const DONE = new Set(['Completed']), NOT_STARTED = new Set(['Not Started']);

/** Mon-Fri days between two YYYY-MM-DD dates, both included (same rule as the planner's working days, without public holidays). */
function workdays(a, b) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a || '') || !/^\d{4}-\d{2}-\d{2}$/.test(b || '')) return 0;
  let n = 0; for (let d = new Date(a + 'T00:00:00Z'), e = new Date(b + 'T00:00:00Z'); d <= e; d.setUTCDate(d.getUTCDate() + 1)) { const w = d.getUTCDay(); if (w && w < 6) n++; }
  return n;
}

async function findTeam(sf, s) {
  s = String(s || '').trim(); if (!s) throw Error('Name a team (id or part of its name).');
  if (ID.test(s)) { const r = await rows(sf, `SELECT Id, Name, Active__c FROM ADM_Scrum_Team__c WHERE Id = '${s}' LIMIT 1`); if (r.length) return r[0]; }
  if (!/^[\w .&()/+-]{2,80}$/.test(s)) throw Error('Team names may use letters, digits, spaces and . & ( ) / + -');
  const r = await rows(sf, `SELECT Id, Name, Active__c FROM ADM_Scrum_Team__c WHERE Name LIKE '%${q(s).replace(/[%_]/g, m => '\\' + m)}%' ORDER BY Name LIMIT 20`);
  const exact = r.filter(x => x.Name.toLowerCase() === s.toLowerCase()), act = r.filter(x => x.Active__c !== false);
  if (exact.length === 1) return exact[0];
  if (act.length === 1) return act[0];
  throw Error(r.length ? `"${s}" matches ${r.length} GUS teams: ${r.slice(0, 8).map(x => x.Name).join(', ')}` : `No GUS scrum team matches "${s}"`);
}

/** Readiness checklist. Each step: {step, ok, evidence, next}. Nothing is created: the next steps are for a person in the planner. */
async function onboard({ sf, store, planner }, query, now = Date.now()) {
  const t = await findTeam(sf, query), tid = t.Id, steps = [];
  const add = (step, ok, evidence, next) => steps.push({ step, ok: !!ok, evidence, next: ok ? '' : next });
  add('GUS scrum team is active', t.Active__c !== false, { team: t.Name, link: link('ADM_Scrum_Team__c', tid) }, 'Use an active scrum team.');
  const mem = await rows(sf, `SELECT Member_Name__c, Member_Name__r.Name, Role__c FROM ADM_Scrum_Team_Member__c WHERE Scrum_Team__c = '${tid}' ORDER BY Member_Name__r.Name LIMIT 200`).catch(() => []);
  const members = mem.map(m => ({ id: m.Member_Name__c, name: (m.Member_Name__r || {}).Name || '', role: m.Role__c || '' }));
  add('Team members are in GUS (engineers get capacity in the planner)', members.length > 0, { members: members.length, roles: [...new Set(members.map(m => m.role).filter(Boolean))] }, 'Add the team members to the scrum team in GUS.');
  const today = new Date(now).toISOString().slice(0, 10);
  const rel = await rows(sf, `SELECT Id, Name, End_Date__c FROM ADM_Planned_Release__c WHERE Team__c = '${tid}' ORDER BY End_Date__c DESC NULLS FIRST LIMIT 30`).catch(() => []);
  const upcoming = rel.filter(r => !r.End_Date__c || r.End_Date__c >= today);
  add('An upcoming planned release exists for the team', upcoming.length > 0, { upcoming: upcoming.map(r => ({ name: r.Name, end: r.End_Date__c || '', link: link('ADM_Planned_Release__c', r.Id) })) }, 'Create the team’s planned release in GUS (for example "<team> 268").');
  let program = null; try { program = planner.teamProgram ? await planner.teamProgram(sf, tid) : null; } catch (_) { program = null; }
  add('A release program exists for the team (projects are filed under it)', !!(program && program.id), program && program.id ? { program: program.name, link: link('PPM_Program__c', program.id) } : {}, 'Ask the program owner for the team’s release program; Save to GUS cannot create projects without it.');
  const r = await planner.getPlan(store, tid, null, true).catch(() => null), plan = r && r.plan;
  const own = plan ? (plan.epics || []).filter(e => !e.foreign) : [];
  add('A ReleaseIQ plan exists', !!plan, plan ? { epics: own.length, projects: (plan.projects || []).length, window: plan.window || null } : {}, 'Open ReleaseIQ → Release Planning for this team and import its GUS epics (Pull from GUS) or add epics.');
  if (plan) {
    add('Release window is set (capacity needs it)', !!(plan.window && plan.window.start && plan.window.end), { window: plan.window || null }, 'Set the Release Window dates in the planner header.');
    const unlinked = own.filter(e => !e.gusId), noOwner = own.filter(e => !(e.owners || []).length);
    add('Every epic is linked to GUS', !unlinked.length, { unlinked: unlinked.map(e => e.name || '(unnamed)').slice(0, 20) }, 'Save to GUS creates the ABL epics; BTL epics stay dashboard-only until they are ABL.');
    add('Every epic has an owner (development lead)', !noOwner.length, { noOwner: noOwner.map(e => e.name || '(unnamed)').slice(0, 20) }, 'Pick an owner for each epic in the planner.');
    const ws = own.flatMap(e => (e.workstreams || []).map(w => ({ e, w }))), noDays = ws.filter(x => !(Number(x.w.days) > 0)), noEng = ws.filter(x => !((x.w.engIds || []).length || x.w.engId));
    add('Workstreams have days and engineers', !noDays.length && !noEng.length, { workstreams: ws.length, noDays: noDays.length, noEngineer: noEng.length }, 'Estimate each workstream in days and assign engineers.');
  }
  // GUS epics in an upcoming release of this team that the plan does not hold yet (import candidates).
  let candidates = [];
  if (upcoming.length) {
    const have = new Set(own.map(e => id15(e.gusId)).filter(Boolean));
    const g = await chunked(sf, upcoming.map(x => x.Id), l => `SELECT Id, Name, toLabel(Health__c), Planned_Release__r.Name FROM ADM_Epic__c WHERE Planned_Release__c IN (${l}) ORDER BY Name LIMIT 500`).catch(() => []);
    candidates = g.filter(x => !have.has(id15(x.Id))).map(x => ({ name: x.Name, health: x.Health__c || '', release: (x.Planned_Release__r || {}).Name || '', link: link('ADM_Epic__c', x.Id) }));
    add('Every GUS epic in the upcoming release is in the plan', !candidates.length, { missing: candidates.length }, 'Pull from GUS in the planner brings them in (you review each one first).');
  }
  return { team: t.Name, teamId: tid, link: link('ADM_Scrum_Team__c', tid), ready: steps.every(s => s.ok), steps, members, candidates: candidates.slice(0, 100),
    note: 'Read-only checklist. Nothing was created or changed; each next step is done by a person in ReleaseIQ or GUS.' };
}

/** Monthly evidence for every linked epic of the plan. */
async function evidence({ sf, store, planner }, team, month) {
  if (!MONTH.test(month || '')) throw Error('--month must be YYYY-MM');
  const r = await planner.getPlan(store, team.teamId, null, true), plan = r && r.plan; if (!plan) throw Error('no plan');
  const own = (plan.epics || []).filter(e => !e.foreign && e.gusId && ID.test(e.gusId)), { start, end } = monthRange(month);
  const ge = new Map((await chunked(sf, own.map(e => e.gusId), l => `SELECT Id, Name, toLabel(Health__c), Epic_Health_Comments__c, Path_to_Green__c, Planned_Release__r.Name FROM ADM_Epic__c WHERE Id IN (${l})`)).map(x => [id15(x.Id), x]));
  const work = await chunked(sf, own.map(e => e.gusId), l => `SELECT Id, Name, Subject__c, Status__c, Assignee__r.Name, Epic__c, Closed_On__c, LastModifiedDate FROM ADM_Work__c WHERE Epic__c IN (${l}) ORDER BY Name LIMIT 2000`);
  const hist = await chunked(sf, work.map(w => w.Id), l => `SELECT ParentId, CreatedDate, OldValue, NewValue FROM ADM_Work__History WHERE ParentId IN (${l}) AND Field = 'Status__c' AND CreatedDate >= ${start} AND CreatedDate < ${end} ORDER BY CreatedDate ASC`).catch(() => []);
  const hBy = new Map(); for (const h of hist) { const k = id15(h.ParentId); if (!hBy.has(k)) hBy.set(k, []); hBy.get(k).push({ at: h.CreatedDate, from: h.OldValue || '', to: h.NewValue || '' }); }
  const wBy = new Map(); for (const w of work) { const k = id15(w.Epic__c); if (!wBy.has(k)) wBy.set(k, []); wBy.get(k).push(w); }
  const epics = own.map(e => {
    const g = ge.get(id15(e.gusId)) || null, health = g ? g.Health__c || '' : '', items = (wBy.get(id15(e.gusId)) || []).map(w => ({
      number: w.Name, subject: w.Subject__c || '', status: w.Status__c || '', assignee: (w.Assignee__r || {}).Name || '', closedOn: w.Closed_On__c || '',
      changes: hBy.get(id15(w.Id)) || [], link: link('ADM_Work__c', w.Id) }));
    const moved = items.filter(w => w.changes.length || (w.closedOn && w.closedOn >= start && w.closedOn < end));
    const upd = g ? monthText(g.Epic_Health_Comments__c, month) : '';
    const needsUpdate = !!g && !DONE.has(health) && !NOT_STARTED.has(health) && !upd;   // same rule as hygiene health-stale
    return { epicId: e.id, gusId: e.gusId, name: e.name || '', line: e.line || '', health, link: link('ADM_Epic__c', e.gusId), readable: !!g,
      monthUpdate: upd.slice(0, 2000), pathToGreen: g ? String(g.Path_to_Green__c || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600) : '',
      needsUpdate, canDraft: needsUpdate && moved.length > 0, nudge: needsUpdate && !moved.length,
      workInMonth: moved, otherWork: items.length - moved.length };
  });
  return { team: team.team, teamId: team.teamId, month, epics,
    counts: { epics: epics.length, needsUpdate: epics.filter(x => x.needsUpdate).length, canDraft: epics.filter(x => x.canDraft).length, nudge: epics.filter(x => x.nudge).length, completed: epics.filter(x => DONE.has(x.health)).length },
    rules: 'Completed and Not Started epics need no update. Drafts may use only the work-item facts and comments listed here: Closed is not Released, Ready for Review is not Completed, and a goal is not an outcome. Unknown stays unknown.' };
}

/** Engineer capacity against the plan, in days. Members are the engineers the plan names (workstreams and leave records). */
function capacity(plan, names = new Map()) {
  const wd = workdays(plan.window && plan.window.start, plan.window && plan.window.end), eng = new Map(), people = plan.people || {};
  const row = id => { if (!eng.has(id)) { const p = people[id] || {}, total = p.total != null ? Number(p.total) || 0 : wd; eng.set(id, { id, name: names.get(id) || '', total, leave: p.leave || 0, holiday: p.holiday || 0, oncall: p.oncall || 0, abl: 0, btl: 0, epics: new Set() }); } return eng.get(id); };
  Object.keys(people).forEach(row);
  const unestimated = [], unassigned = [];
  for (const e of (plan.epics || []).filter(x => !x.foreign)) for (const w of e.workstreams || []) {
    const d = Number(w.days) || 0, ids = (w.engIds && w.engIds.length ? w.engIds : [w.engId]).filter(Boolean), k = (e.line === 'BTL' ? 'BTL' : (w.line || e.line)) === 'ABL' ? 'abl' : 'btl';
    if (!(d > 0)) unestimated.push({ epic: e.name || '', workstream: w.name || '', line: k.toUpperCase(), link: link('ADM_Work__c', w.gusId) });
    if (!ids.length) { if (d > 0) unassigned.push({ epic: e.name || '', workstream: w.name || '', days: d, line: k.toUpperCase() }); continue; }
    (w.engNames || []).forEach((n, i) => { if (n && ids[i] && !names.has(ids[i])) names.set(ids[i], n); });
    for (const id of ids) { const x = row(id); x[k] += d / ids.length; x.epics.add(e.name || ''); if (!x.name) x.name = names.get(id) || w.engName || ''; }
  }
  const r2 = v => Math.round(v * 100) / 100;
  const out = [...eng.values()].map(x => { const avail = Math.max(0, x.total - x.leave - x.holiday - x.oncall); return { id: x.id, name: x.name, available: r2(avail), leave: x.leave, holiday: x.holiday, oncall: x.oncall, abl: r2(x.abl), btl: r2(x.btl),
    ablPct: avail ? Math.round(x.abl / avail * 100) : (x.abl ? null : 0), overBy: r2(Math.max(0, x.abl - avail)), headroom: r2(Math.max(0, avail - x.abl - x.btl)), epics: [...x.epics].filter(Boolean).slice(0, 12) }; })
    .sort((a, b) => b.overBy - a.overBy || (b.ablPct || 0) - (a.ablPct || 0) || a.name.localeCompare(b.name));
  const avail = out.reduce((a, x) => a + x.available, 0), abl = out.reduce((a, x) => a + x.abl, 0), btl = out.reduce((a, x) => a + x.btl, 0);
  return { window: plan.window || null, workdays: wd, team: { available: r2(avail), abl: r2(abl), btl: r2(btl), ablPct: avail ? Math.round(abl / avail * 100) : null, unassignedAbl: r2(unassigned.filter(u => u.line === 'ABL').reduce((a, u) => a + u.days, 0)) },
    engineers: out, over: out.filter(x => x.overBy > 0).map(x => ({ name: x.name, overBy: x.overBy, abl: x.abl, available: x.available })), unestimated: unestimated.slice(0, 200), unassigned: unassigned.slice(0, 200),
    unit: 'days (no story points)' };
}

/** Weekly digest text from `riq.js hygiene --all` output: counts per team, the top findings with GUS links. Plain text, Slack mrkdwn-safe. */
function digest(h, { top = 5 } = {}) {
  const lines = [`*ReleaseIQ weekly plan check* (${String(h.generatedAt || '').slice(0, 10)})`, '_Proposals only: nothing was changed. Open each team’s Suggestions in ReleaseIQ to apply or dismiss._', ''];
  const teams = (h.teams || []).slice().sort((a, b) => ((b.counts && b.counts.high) || 0) - ((a.counts && a.counts.high) || 0));
  for (const t of teams) {
    if (t.error) { lines.push(`• *${t.team}*: could not be checked (${t.error})`); continue; }
    const f = t.findings || [], hi = f.filter(x => x.severity === 'high').length;
    if (!f.length) { lines.push(`• *${t.team}*: all checks pass`); continue; }
    const by = {}; for (const x of f) by[x.rule] = (by[x.rule] || 0) + 1;
    lines.push(`• *${t.team}*: ${f.length} finding${f.length === 1 ? '' : 's'}${hi ? ` (${hi} high)` : ''} — ${Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
    for (const x of f.slice(0, top)) lines.push(`    ◦ ${x.what}${x.epic && x.epic.link ? ` <${x.epic.link}|GUS>` : ''}`);
  }
  return lines.join('\n');
}


/** Executive readout evidence (V1 readout / V2 executive review). Wins come from GUS and the saved AI summaries; plans keep plan order.
 * Suggested issues-slide items: wins epics whose GUS health is not green or done, with their Path to Green as the evidence. A person picks. */
const AT_RISK = /risk|off track|blocked|red|yellow|watch|delayed|behind/i;
async function readout(ctx, team, wins, plans, xs = require('../../backend/exec-slides')) {
  const s = await xs.source(ctx, { teamId: team.teamId, wins, plans });
  const issues = (s.winsEpics || []).filter(e => AT_RISK.test(e.health || '')).map(e => ({ epic: e.name, health: e.health, why: e.pathToGreen || e.update || '(no Path to Green or update in GUS)', link: link('ADM_Epic__c', e.id) }));
  const noSummary = (s.winsEpics || []).filter(e => !e.ai).map(e => ({ epic: e.name, link: link('ADM_Epic__c', e.id) }));
  return { team: team.team, teamId: team.teamId, wins, plans, formats: { v1: `r${wins}-${plans}`, v2: `v2-r${wins}-${plans}` }, ...s,
    winsEpics: (s.winsEpics || []).map(e => ({ ...e, link: link('ADM_Epic__c', e.id) })), planEpics: (s.planEpics || []).map(e => ({ ...e, link: link('ADM_Epic__c', e.gusId) })),
    suggestedIssues: issues, noApprovedSummary: noSummary,
    note: 'Evidence only. Build the deck in ReleaseIQ → Executive Slides (V1 or V2); the suggested issues are for a person to accept or drop.' };
}

module.exports = { readout, onboard, evidence, capacity, digest, workdays, findTeam, monthRange };
