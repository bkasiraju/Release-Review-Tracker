'use strict';
/* Suggestions inbox: the one place where agent work becomes real.
 * Agents propose, people approve. Nothing here changes a plan or a GUS record by itself:
 *   suggest-list     {teamId, month?}   hygiene findings for the team's plan (live GUS reads), plus imported proposals, minus dismissed/resolved ones
 *   suggest-import   {teamId, proposals} a person imports an agent proposals file (releaseiq-monthly-review); validated here
 *   suggest-dismiss  {teamId, key, undo?, reason?}
 *   suggest-resolve  {teamId, key, how}  a person applied the suggestion (kept for the record; hides it until the evidence changes)
 *   suggest-approve-draft {teamId, key, text, replace?}  saves an imported monthly draft as the epic's Release Review draft (not published:
 *                    the usual Review & publish step still sends it to GUS)
 * Each suggestion has a stable key: rule | epic | workstream | evidence hash. A dismissal is tied to the evidence, so if the values change
 * the suggestion comes back. Stored per team in the shared store ('settings', suggest-<teamId>) as a snapshot. */
const crypto = require('crypto');
const { hygiene, linkedIds } = require('./hygiene');
const { hasMonth } = require('./nudge');
const TEAM = /^[a-zA-Z0-9]{15,18}$/, SF_ID = /^[a-zA-Z0-9]{15,18}$/, MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/, KEY = /^[a-z-]{3,30}\|[\w-]{0,60}\|[\w-]{0,60}\|[a-f0-9]{12}$/;
const MAX_IMPORTED = 300, MAX_MARKS = 2000, KEEP_DAYS = 120, DAY = 864e5;
const EPIC_F = 'Id, Name, Project__c, Project__r.Name, Planned_Release__c, Planned_Release__r.Name, Planned_Story_Points__c, Health__c, Development_Lead__c, Development_Lead__r.Name, Epic_Health_Comments__c';
const WORK_F = 'Id, Name, Subject__c, Status__c, Assignee__c, Assignee__r.Name, Epic__c';
const id15 = v => String(v || '').slice(0, 15);
const text = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
const hash = o => crypto.createHash('sha256').update(JSON.stringify(o == null ? null : o)).digest('hex').slice(0, 12);
const keyOf = f => [f.rule, (f.epic && f.epic.id) || '', (f.workstream && f.workstream.id) || '', hash(f.evidence)].join('|');
const draftKey = p => keyOf({ rule: 'monthly-draft', epic: { id: p.epicId }, workstream: null, evidence: { month: p.month, text: p.text, evidence: p.evidence } });
const GUS_LINK = /^https:\/\/gus\.lightning\.force\.com\/lightning\/r\/[A-Za-z_]{3,40}\/[a-zA-Z0-9]{15,18}\/view$/;

function team(t) { const s = String(t || ''); if (!TEAM.test(s)) throw Error('Team required.'); return s; }
const docKey = t => 'suggest-' + t;
async function readDoc(store, t) { const d = await store.get('settings', docKey(t)); return d || { teamId: t, imported: [], marks: {} }; }
/** Old marks (dismissed/resolved) are dropped after KEEP_DAYS; the list is capped so the record stays small. */
function prune(doc, now = Date.now()) {
  const marks = {}; let n = 0;
  for (const [k, m] of Object.entries(doc.marks || {}).sort((a, b) => String(b[1].at).localeCompare(String(a[1].at))))
    if (m && now - Date.parse(m.at) < KEEP_DAYS * DAY && n++ < MAX_MARKS) marks[k] = m;
  const imported = (doc.imported || []).filter(p => p && now - Date.parse(p.importedAt) < KEEP_DAYS * DAY).slice(-MAX_IMPORTED);
  return { teamId: doc.teamId, imported, marks };
}
async function write(store, t, mutate) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const cur = await readDoc(store, t), doc = prune({ ...cur, teamId: t });
    const out = mutate(doc);
    try { await (store.putSnapshot || store.put).call(store, 'settings', docKey(t), { ...doc, snapshot: true }, cur.revision ?? null); return { doc, out }; }
    catch (e) { if (attempt === 1 || !/changed/i.test(e.message)) throw e; }
  }
}

const inList = ids => ids.map(i => { if (!SF_ID.test(i)) throw Error('bad id'); return `'${i}'`; }).join(',');
async function rows(sf, soql) { let p = await sf.query(soql); const out = [...(p.records || [])]; while (p.done === false && p.nextRecordsUrl && sf.queryMore) { p = await sf.queryMore(p.nextRecordsUrl); out.push(...(p.records || [])); } return out; }
/** The GUS records one plan links to (read-only queries), in the shape backend/hygiene.js expects. Ids that are not record ids are skipped. */
async function gusFor(sf, plan) {
  const ids = linkedIds(plan), epics = new Map(), stories = new Map();
  const by = async (fields, obj, list, into) => { const u = [...new Set(list.filter(i => SF_ID.test(i)))]; for (let i = 0; i < u.length; i += 100) for (const r of await rows(sf, `SELECT ${fields} FROM ${obj} WHERE Id IN (${inList(u.slice(i, i + 100))})`)) into.set(id15(r.Id), r); };
  await by(EPIC_F, 'ADM_Epic__c', ids.epics, epics);
  await by(WORK_F, 'ADM_Work__c', ids.stories, stories);
  return { epics, stories, read: true };
}

/** Validate one imported proposal. Only monthly drafts for epics in this team's plan are accepted; evidence links must be GUS record links. */
function cleanProposal(p, plan, now) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw Error('Each proposal must be an object.');
  if (p.kind !== 'monthly-draft') throw Error('Unsupported proposal kind: ' + text(p.kind, 40));
  const e = (plan.epics || []).find(x => !x.foreign && (x.id === p.epicId || (p.gusId && id15(x.gusId) === id15(p.gusId))));
  if (!e) throw Error('Proposal epic is not in this team plan: ' + text(p.epicId || p.gusId, 60));
  if (!e.gusId) throw Error(`“${text(e.name, 80)}” is not linked to GUS yet.`);
  const month = text(p.month, 7); if (!MONTH.test(month)) throw Error('Proposal month must be YYYY-MM.');
  const body = text(p.text, 4000); if (body.length < 20) throw Error(`The draft for “${text(e.name, 80)}” is too short.`);
  const evidence = (Array.isArray(p.evidence) ? p.evidence : []).slice(0, 30).map(x => ({ label: text(x && x.label, 200), link: GUS_LINK.test(String(x && x.link || '')) ? String(x.link) : '' })).filter(x => x.label);
  if (!evidence.length) throw Error(`The draft for “${text(e.name, 80)}” has no evidence. Every proposal must show its evidence.`);
  return { kind: 'monthly-draft', epicId: e.id, gusId: e.gusId, month, text: body, evidence, source: text(p.source, 60) || 'agent', importedAt: new Date(now).toISOString() };
}
function asFinding(p, plan, by) {
  const e = (plan.epics || []).find(x => x.id === p.epicId), ev = { month: p.month, text: p.text, evidence: p.evidence };
  if (!e) return null;
  const f = { rule: 'monthly-draft', severity: 'medium', about: 'Agent-drafted monthly update for review', what: `Draft ${p.month} update for “${e.name}”`,
    epic: { id: e.id, name: e.name || '', gusId: e.gusId || '', link: 'https://gus.lightning.force.com/lightning/r/ADM_Epic__c/' + e.gusId + '/view' }, workstream: null,
    evidence: ev, proposal: { action: 'Review the draft, edit it if needed, then approve to save it as the Release Review draft for ' + p.month, value: p.text }, source: p.source, importedAt: p.importedAt, importedBy: by || p.importedBy || '' };
  f.key = draftKey(p); return f;
}

async function list({ sf, store, planner }, b) {
  const t = team(b.teamId), month = b.month == null || b.month === '' ? undefined : text(b.month, 7);
  if (month && !MONTH.test(month)) throw Error('Month must be YYYY-MM.');
  const r = await planner.getPlan(store, t, null, true); const plan = r && r.plan;
  if (!plan) return { findings: [], counts: {}, hidden: 0, skipped: [], month: month || null, generatedAt: new Date().toISOString() };
  let g = null, gusError = '';
  try { g = await gusFor(sf, plan); } catch (e) { gusError = text(e.message, 200); }
  const h = hygiene(plan, g, { month, hasMonth: (row, m) => hasMonth(row, m) }), doc = prune(await readDoc(store, t));
  const all = [...h.findings.map(f => ({ ...f, key: keyOf(f) })), ...doc.imported.map(p => asFinding(p, plan, p.importedBy)).filter(Boolean)];
  const seen = new Set(), findings = [], hiddenList = [];
  for (const f of all) { if (seen.has(f.key)) continue; seen.add(f.key); const m = doc.marks[f.key]; if (m) hiddenList.push({ key: f.key, what: f.what, rule: f.rule, mark: m }); else findings.push(f); }
  const counts = {}; for (const f of findings) counts[f.rule] = (counts[f.rule] || 0) + 1;
  return { month: h.month, findings, counts, hidden: hiddenList.length, hiddenList: hiddenList.slice(0, 200), skipped: h.skipped, gusError, epics: h.epics, generatedAt: new Date().toISOString() };
}
async function importProposals({ store, planner }, b, by) {
  const t = team(b.teamId), raw = Array.isArray(b.proposals) ? b.proposals : null;
  if (!raw || !raw.length) throw Error('The file has no proposals.');
  if (raw.length > 100) throw Error('Import at most 100 proposals at a time.');
  const r = await planner.getPlan(store, t, null, true), plan = r && r.plan; if (!plan) throw Error('This team has no plan yet.');
  const now = Date.now(), clean = raw.map(p => ({ ...cleanProposal(p, plan, now), importedBy: text(by, 80) }));
  const { out } = await write(store, t, doc => {
    let added = 0; const k = p => p.epicId + '|' + p.month;
    for (const p of clean) { const i = doc.imported.findIndex(x => k(x) === k(p)); if (i >= 0) doc.imported.splice(i, 1); doc.imported.push(p); added++; }
    doc.imported = doc.imported.slice(-MAX_IMPORTED); return { added };
  });
  return { imported: out.added };
}
async function mark(store, b, by, kind) {
  const t = team(b.teamId), key = String(b.key || '');
  if (Array.isArray(b.keys)) {   // bulk: every key marked in one record write (one request for a whole selection)
    const keys = [...new Set(b.keys.map(String))];
    if (!keys.length || keys.length > 500 || keys.some(k => !KEY.test(k))) throw Error('Pick up to 500 known suggestions.');
    if (b.undo === true) throw Error('Restore suggestions one at a time.');
    return write(store, t, doc => {
      const at = new Date().toISOString();
      for (const k of keys) {
        doc.marks[k] = { kind, by: text(by, 80), at, note: text(b.reason || b.how, 300) };
        if (kind === 'resolved' && k.startsWith('monthly-draft|')) doc.imported = doc.imported.filter(p => draftKey(p) !== k);
      }
      return { keys, [kind]: true };
    }).then(r => r.out);
  }
  if (!KEY.test(key)) throw Error('Unknown suggestion.');
  return write(store, t, doc => {
    if (b.undo === true) { delete doc.marks[key]; return { key, undone: true }; }
    doc.marks[key] = { kind, by: text(by, 80), at: new Date().toISOString(), note: text(b.reason || b.how, 300) };
    if (kind === 'resolved' && key.startsWith('monthly-draft|')) doc.imported = doc.imported.filter(p => draftKey(p) !== key);   // an approved draft leaves the inbox
    return { key, [kind]: true };
  }).then(r => r.out);
}
/** Approve an imported monthly draft: it becomes the epic's saved Release Review draft for that month (nothing is published to GUS here). */
async function approveDraft({ store, planner, service }, b, by) {
  const t = team(b.teamId), key = String(b.key || '');
  if (!KEY.test(key) || !key.startsWith('monthly-draft|')) throw Error('Unknown suggestion.');
  const r = await planner.getPlan(store, t, null, true), plan = r && r.plan; if (!plan) throw Error('This team has no plan yet.');
  const doc = prune(await readDoc(store, t)), f = doc.imported.map(p => asFinding(p, plan)).find(x => x && x.key === key);
  if (!f) throw Error('This suggestion is no longer in the inbox. Reload it.');
  const body = text(b.text == null ? f.evidence.text : b.text, 4000); if (body.length < 20) throw Error('The update is too short.');
  const gid = id15(f.epic.gusId), month = f.evidence.month, saved = await store.get('epic', gid);
  if (!saved) throw Error('Add this epic to a Release Review release first (Release Review → fetch the release), then approve the draft.');
  const prior = saved.drafts && saved.drafts[month];
  if (prior && String(prior.value || '').trim() && b.replace !== true) return { conflict: true, existing: text(prior.value, 4000), month };
  await service.saveDraft({ epicId: gid, month, value: body, revision: prior ? (prior.revision ?? null) : null });
  await mark(store, { teamId: t, key, how: b.text != null && b.text !== f.evidence.text ? 'approved with edits' : 'approved' }, by, 'resolved');
  return { saved: true, epicId: gid, month };
}
module.exports = { list, importProposals, dismiss: (store, b, by) => mark(store, b, by, 'dismissed'), resolve: (store, b, by) => mark(store, b, by, 'resolved'), approveDraft, gusFor, keyOf, cleanProposal, prune };
