'use strict';
/* ReleaseIQ plan hygiene: read-only checks over a team plan and the GUS records it links to.
 * Pure functions (no I/O), so they are unit-tested on fixtures (tests/riq.test.js). Used by the suggestions inbox (backend/suggest.js) and scripts/riq.js.
 * Every finding carries its evidence (the dashboard value and the GUS value) and links to the records.
 * A finding may carry a `proposal`: a suggested change for a person to review and apply in ReleaseIQ or GUS.
 * Nothing here applies a proposal. GUS stays the source of truth. */
const GUS = 'https://gus.lightning.force.com/lightning/r/';
const id15 = v => String(v || '').slice(0, 15);
const link = (obj, id) => id ? GUS + obj + '/' + id + '/view' : '';
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const wsLine = (e, w) => (e.line === 'BTL' ? 'BTL' : (w.line || e.line));
const effortOf = e => r2((e.workstreams || []).filter(w => wsLine(e, w) === 'ABL').reduce((a, w) => a + (Number(w.days) || 0), 0));
const norm = s => String(s || '').replace(/^WS:\s*/i, '').replace(/\s+/g, ' ').trim().toLowerCase();
const engIds = w => [...(w.engIds || []), w.engId].filter(Boolean).map(id15);
const prevMonth = now => { const d = new Date(now); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };

const RULES = {
  'epic-no-owner': { severity: 'medium', about: 'Epic has no Dev Lead / owner on the dashboard' },
  'epic-no-project': { severity: 'medium', about: 'Epic is not under a project (outcome)' },
  'epic-no-release': { severity: 'low', about: 'ABL epic has no planned release' },
  'ws-no-days': { severity: 'medium', about: 'Workstream has no estimate (days)' },
  'ws-no-engineer': { severity: 'medium', about: 'Workstream has no engineer' },
  'ws-duplicate': { severity: 'medium', about: 'Same workstream appears twice' },
  'gus-stuck': { severity: 'high', about: 'Edit waiting for GUS for more than 10 minutes' },
  'gus-missing': { severity: 'high', about: 'Linked GUS record is not readable (deleted or no access)' },
  'drift-epic': { severity: 'high', about: 'Dashboard and GUS differ for a linked epic' },
  'drift-ws': { severity: 'medium', about: 'Dashboard and GUS differ for a linked workstream' },
  'btl-in-release': { severity: 'medium', about: 'BTL epic is still tagged to a Planned Release in GUS (Save to GUS and the background GUS sync remove it; until then GUS still counts it in the release)' },
  'health-stale': { severity: 'medium', about: 'Started epic (not Completed or Not Started in GUS) has no health comment for the review month. Stricter than the app Notify list, which also includes Not Started epics' },
};

/**
 * @param plan  cleaned ReleaseIQ plan (backend/plan.js getPlan().plan)
 * @param gus   { epics: Map<id15, ADM_Epic__c row>, stories: Map<id15, ADM_Work__c row>, read: boolean }
 *              read=false means GUS was not queried: the drift / missing / health rules are skipped and say so.
 * @param opts  { now: ms, month: 'YYYY-MM' (health review month, default the previous month), stuckMs, hasMonth(row, month) }
 */
function hygiene(plan, gus, opts = {}) {
  const now = opts.now || Date.now(), month = opts.month || prevMonth(now), stuckMs = opts.stuckMs || 10 * 60 * 1000;
  const g = gus || { epics: new Map(), stories: new Map(), read: false };
  const projects = new Map((plan.projects || []).map(p => [p.id, p]));
  const out = [], skipped = [];
  const add = (rule, e, w, what, evidence, proposal) => out.push({
    rule, severity: RULES[rule].severity, about: RULES[rule].about, what,
    epic: e ? { id: e.id, name: e.name || '', gusId: e.gusId || '', link: link('ADM_Epic__c', e.gusId) } : null,
    workstream: w ? { id: w.id, name: w.name || '', gusId: w.gusId || '', link: link('ADM_Work__c', w.gusId) } : null,
    evidence: evidence || {}, ...(proposal ? { proposal } : {}),
  });
  const seenStory = new Map();
  for (const e of plan.epics || []) {
    if (e.foreign) continue;   // another team's epic shown read-only
    const ge = e.gusId ? g.epics.get(id15(e.gusId)) : null, abl = e.line === 'ABL';
    if (!(e.owners || []).length) add('epic-no-owner', e, null, `“${e.name}” has no owner`, { dashboard: { owners: [] }, gus: ge ? { developmentLead: (ge.Development_Lead__r && ge.Development_Lead__r.Name) || ge.Development_Lead__c || null } : undefined },
      ge && ge.Development_Lead__c ? { action: 'Set the epic owner on the dashboard to the GUS Development Lead', value: (ge.Development_Lead__r && ge.Development_Lead__r.Name) || ge.Development_Lead__c, ownerId: ge.Development_Lead__c } : { action: 'Pick an owner in the planner' });
    if (!e.projectId || !projects.has(e.projectId)) add('epic-no-project', e, null, `“${e.name}” is not under a project`, { dashboard: { projectId: e.projectId || null } }, { action: 'Move the epic under its outcome project in the planner' });
    if (abl && !e.releaseId) add('epic-no-release', e, null, `“${e.name}” (ABL) has no planned release`, { dashboard: { releaseId: null } }, { action: 'Set the planned release in the planner' });
    const names = new Map();
    for (const w of e.workstreams || []) {
      if (!(Number(w.days) > 0)) add('ws-no-days', e, w, `“${w.name}” in “${e.name}” has no days`, { dashboard: { days: w.days || 0 } }, { action: 'Add the estimate (days) in the planner' });
      if (!engIds(w).length && !(w.engNames || []).length && !w.engName) add('ws-no-engineer', e, w, `“${w.name}” in “${e.name}” has no engineer`, { dashboard: { engineers: [] } }, { action: 'Assign an engineer in the planner' });
      const k = norm(w.name);
      if (k && names.has(k)) add('ws-duplicate', e, w, `“${w.name}” appears twice in “${e.name}”`, { dashboard: { sameAs: names.get(k) } }, { action: 'Review both rows and remove one in the planner (check which one is linked to GUS first)' });
      else if (k) names.set(k, w.id);
      if (w.gusId) {
        const s = id15(w.gusId);
        if (seenStory.has(s)) add('ws-duplicate', e, w, `GUS story ${w.gusId} is linked from two workstreams`, { dashboard: { alsoIn: seenStory.get(s) } }, { action: 'Keep one workstream per GUS story' });
        else seenStory.set(s, { epicId: e.id, workstreamId: w.id });
      }
    }
    const t = plan.gq && plan.gq[e.id];
    if (t && now - Number(t) > stuckMs) add('gus-stuck', e, null, `“${e.name}” has an edit waiting for GUS since ${new Date(Number(t)).toISOString()}`, { dashboard: { waitingSince: new Date(Number(t)).toISOString() } }, { action: 'Open the planner for this team so it resends, or use Save to GUS; check the red marks for a GUS refusal' });
    if (!g.read) continue;
    if (e.gusId && !ge) { add('gus-missing', e, null, `“${e.name}” links to GUS epic ${e.gusId}, which could not be read`, { dashboard: { gusId: e.gusId }, gus: null }, { action: 'Check the epic in GUS; if it was deleted, remove or relink it in the planner' }); continue; }
    if (ge && e.line === 'BTL' && ge.Planned_Release__c) add('btl-in-release', e, null, `“${e.name}” is BTL on the dashboard but still in GUS release ${(ge.Planned_Release__r && ge.Planned_Release__r.Name) || ge.Planned_Release__c}`,
      { dashboard: { line: 'BTL', release: e.releaseName || e.releaseId || null }, gus: { plannedRelease: (ge.Planned_Release__r && ge.Planned_Release__r.Name) || ge.Planned_Release__c } },
      { action: 'Save to GUS in the planner removes a BTL epic from its GUS Planned Release; if it belongs in the release, set it back to ABL on the dashboard (Pull from GUS offers both)' });
    if (ge && abl) {
      const diffs = {}, pj = projects.get(e.projectId);
      if (String(ge.Name || '').trim() !== String(e.name || '').trim()) diffs.name = { dashboard: e.name, gus: ge.Name };
      if (e.releaseId && ge.Planned_Release__c && id15(ge.Planned_Release__c) !== id15(e.releaseId)) diffs.plannedRelease = { dashboard: e.releaseName || e.releaseId, gus: (ge.Planned_Release__r && ge.Planned_Release__r.Name) || ge.Planned_Release__c };
      const eff = effortOf(e), pts = ge.Planned_Story_Points__c == null ? null : r2(ge.Planned_Story_Points__c);
      const all = r2((e.workstreams || []).reduce((a, w) => a + (Number(w.days) || 0), 0));   // shown on the card only (dashboardWithBtl); since 11 Dec 2026 a GUS value equal to it is drift
      // what Save to GUS sends (user, 11 Dec 2026): ABL workstreams plus ABL hidden child items, never BTL rows. A GUS value that includes BTL days is drift.
      const sent = r2([...(e.workstreams || []), ...(e.subs || [])].filter(w => wsLine(e, w) === 'ABL').reduce((a, w) => a + (Number(w.days) || 0), 0));
      if (pts !== null && sent !== pts) diffs.plannedEffort = { dashboard: eff, gus: pts, dashboardWithBtl: all, toGus: sent, unit: 'days (ABL workstreams) vs GUS planned story points' };
      if (pj && pj.gusId && ge.Project__c && id15(pj.gusId) !== id15(ge.Project__c)) diffs.project = { dashboard: pj.name, gus: (ge.Project__r && ge.Project__r.Name) || ge.Project__c };
      if (Object.keys(diffs).length) add('drift-epic', e, null, `“${e.name}” differs from GUS: ${Object.keys(diffs).join(', ')}`, diffs, { action: 'Open Pull from GUS / Save to GUS in the planner and choose, per field, which side is right' });
    }
    if (ge && opts.hasMonth && !/^(completed|not started)$/i.test(String(ge.Health__c || '').trim()) && !opts.hasMonth(ge, month))
      add('health-stale', e, null, `“${e.name}” has no ${month} health comment`, { gus: { health: ge.Health__c || null, month } }, { action: `Ask the Dev Lead for the ${month} update (Release Review → Notify)` });
    for (const w of e.workstreams || []) {
      if (!w.gusId) continue;
      const gs = g.stories.get(id15(w.gusId));
      if (!gs) { add('gus-missing', e, w, `“${w.name}” links to GUS story ${w.gusId}, which could not be read`, { dashboard: { gusId: w.gusId }, gus: null }, { action: 'Check the story in GUS; relink or remove the workstream' }); continue; }
      const diffs = {};
      if (norm(gs.Subject__c) !== norm(w.name)) diffs.name = { dashboard: w.name, gus: String(gs.Subject__c || '').replace(/^WS:\s*/i, '') };
      const mine = engIds(w);
      if (gs.Assignee__c && mine.length && !mine.includes(id15(gs.Assignee__c))) diffs.engineer = { dashboard: (w.engNames || [w.engName]).filter(Boolean).join(', '), gus: (gs.Assignee__r && gs.Assignee__r.Name) || gs.Assignee__c };
      if (Object.keys(diffs).length) add('drift-ws', e, w, `“${w.name}” differs from GUS: ${Object.keys(diffs).join(', ')}`, diffs, { action: 'Use Pull from GUS in the planner and pick Dashboard or GUS for each row' });
    }
  }
  if (!g.read) skipped.push('drift-epic', 'drift-ws', 'gus-missing', 'health-stale');
  const order = { high: 0, medium: 1, low: 2 };
  out.sort((a, b) => order[a.severity] - order[b.severity]);
  const counts = {}; for (const f of out) counts[f.rule] = (counts[f.rule] || 0) + 1;
  return { month, findings: out, counts, skipped, epics: (plan.epics || []).filter(e => !e.foreign).length };
}

/** Everything GUS needs to answer for one plan: the linked epic and story ids. */
function linkedIds(plan) {
  const epics = [], stories = [];
  for (const e of plan.epics || []) { if (e.foreign) continue; if (e.gusId) epics.push(e.gusId); for (const w of e.workstreams || []) if (w.gusId) stories.push(w.gusId); }
  return { epics, stories };
}

module.exports = { hygiene, linkedIds, RULES, effortOf, prevMonth, link };
