'use strict';
// Suggestions inbox (backend/suggest.js): findings carry stable keys and evidence, dismissals follow the evidence, imports are validated,
// GUS is only read, and an approved monthly draft becomes a Release Review draft (never published here).
const test = require('node:test'), assert = require('node:assert/strict');
const sg = require('../backend/suggest');
const TEAM = 'a00EE00000T0001AAA', NOW = Date.now();

function memStore(plan) {
  const docs = new Map(); let rev = 0;
  return {
    docs,
    async get(t, id) { const d = docs.get(t + ':' + id); return d ? JSON.parse(JSON.stringify(d)) : null; },
    async put(t, id, v, exp) { const cur = docs.get(t + ':' + id); if ((cur ? cur.revision : null) !== (exp ?? null)) throw Error('This record changed. Reload and try again.'); const d = { ...v, revision: 'r' + (++rev) }; docs.set(t + ':' + id, d); return JSON.parse(JSON.stringify(d)); },
    planner: { async getPlan(store, teamId) { return teamId === TEAM ? { plan: JSON.parse(JSON.stringify(plan)), revision: 'p1' } : { plan: null }; } },
  };
}
const plan = () => ({
  projects: [{ id: 'p1', name: 'M1', gusId: 'a3PEE00000PRJ01AA' }],
  epics: [
    { id: 'e1', name: 'Epic One', line: 'ABL', projectId: 'p1', releaseId: 'a2REE0000REL268', owners: [], gusId: 'a3QEE00000EPX001AA', workstreams: [{ id: 'w1', name: 'WS One', days: 0, engIds: ['005EE00000ENG01'], gusId: 'a07EE00000WSX001A' }] },
    { id: 'e2', name: 'Not linked', line: 'BTL', projectId: 'p1', owners: ['005A'], workstreams: [] },
  ],
});
function fakeSf(calls) {
  return {
    async query(q) {
      calls.push(q);
      if (/FROM ADM_Epic__c/.test(q)) return { done: true, records: [{ Id: 'a3QEE00000EPX001AA', Name: 'Epic One', Planned_Release__c: 'a2REE0000REL268', Planned_Story_Points__c: 0, Project__c: 'a3PEE00000PRJ01AA', Health__c: 'On Track', Development_Lead__c: '005EE00000LEAD1', Development_Lead__r: { Name: 'Lead One' }, Epic_Health_Comments__c: '' }] };
      return { done: true, records: [{ Id: 'a07EE00000WSX001A', Subject__c: 'WS: WS One', Assignee__c: '005EE00000ENG01' }] };
    },
    create() { throw Error('write'); }, update() { throw Error('write'); },
  };
}
const draft = over => ({ kind: 'monthly-draft', epicId: 'e1', month: '2026-11', text: 'Finished the rollout to two regions; the third waits on capacity.', evidence: [{ label: 'W-1 closed', link: 'https://gus.lightning.force.com/lightning/r/ADM_Work__c/a07EE00000WSX001A/view' }], source: 'releaseiq-monthly-review', ...over });

test('list: hygiene findings with stable keys, GUS only queried (SELECT), proposal carries the GUS lead id', async () => {
  const store = memStore(plan()), calls = [], sf = fakeSf(calls);
  const r = await sg.list({ sf, store, planner: store.planner }, { teamId: TEAM, month: '2026-11' });
  assert.ok(calls.length >= 2 && calls.every(q => /^SELECT /.test(q)));
  const rules = r.findings.map(f => f.rule);
  assert.ok(rules.includes('epic-no-owner') && rules.includes('ws-no-days') && rules.includes('health-stale'));
  const own = r.findings.find(f => f.rule === 'epic-no-owner');
  assert.equal(own.proposal.ownerId, '005EE00000LEAD1'); assert.equal(own.proposal.value, 'Lead One');
  assert.match(own.key, /^epic-no-owner\|e1\|\|[a-f0-9]{12}$/);
  const again = await sg.list({ sf, store, planner: store.planner }, { teamId: TEAM, month: '2026-11' });
  assert.deepEqual(again.findings.map(f => f.key), r.findings.map(f => f.key), 'keys are stable between runs');
  assert.equal(store.docs.size, 0, 'listing writes nothing');
});

test('list still works when GUS cannot be read: GUS rules are skipped and say why', async () => {
  const store = memStore(plan()), sf = { async query() { throw Error('INVALID_SESSION_ID'); } };
  const r = await sg.list({ sf, store, planner: store.planner }, { teamId: TEAM });
  assert.match(r.gusError, /INVALID_SESSION/); assert.ok(r.skipped.includes('drift-epic'));
  assert.ok(r.findings.some(f => f.rule === 'ws-no-days'));
});

test('dismiss hides a finding until its evidence changes; undo brings it back', async () => {
  const p = plan(), store = memStore(p), sf = fakeSf([]), ctx = { sf, store, planner: store.planner };
  const f = (await sg.list(ctx, { teamId: TEAM })).findings.find(x => x.rule === 'ws-no-days');
  await sg.dismiss(store, { teamId: TEAM, key: f.key, reason: 'spike, no estimate' }, 'Someone');
  let r = await sg.list(ctx, { teamId: TEAM });
  assert.ok(!r.findings.some(x => x.key === f.key)); assert.equal(r.hidden, 1); assert.equal(r.hiddenList[0].mark.kind, 'dismissed');
  await sg.dismiss(store, { teamId: TEAM, key: f.key, undo: true }, 'Someone');
  assert.ok((await sg.list(ctx, { teamId: TEAM })).findings.some(x => x.key === f.key));
  // same rule and row, different evidence -> a different key, so an old dismissal does not hide new information
  const p2 = plan(); p2.epics[0].workstreams[0].days = -1; const s2 = memStore(p2);
  const f2 = (await sg.list({ sf, store: s2, planner: s2.planner }, { teamId: TEAM })).findings.find(x => x.rule === 'ws-no-days');
  assert.notEqual(f2.key, f.key);
});

test('bad keys, teams and months are refused', async () => {
  const store = memStore(plan());
  await assert.rejects(sg.dismiss(store, { teamId: TEAM, key: "x' OR 1" }, ''), /Unknown suggestion/);
  await assert.rejects(sg.dismiss(store, { teamId: 'bad', key: 'ws-no-days|e1|w1|0123456789ab' }, ''), /Team required/);
  await assert.rejects(sg.list({ sf: fakeSf([]), store, planner: store.planner }, { teamId: TEAM, month: '2026-13' }), /YYYY-MM/);
});

test('import: only evidenced monthly drafts for epics in this plan are accepted', async () => {
  const store = memStore(plan()), ctx = { store, planner: store.planner };
  await assert.rejects(sg.importProposals(ctx, { teamId: TEAM, proposals: [draft({ kind: 'set-field' })] }, ''), /Unsupported/);
  await assert.rejects(sg.importProposals(ctx, { teamId: TEAM, proposals: [draft({ epicId: 'nope' })] }, ''), /not in this team plan/);
  await assert.rejects(sg.importProposals(ctx, { teamId: TEAM, proposals: [draft({ epicId: 'e2' })] }, ''), /not linked to GUS/);
  await assert.rejects(sg.importProposals(ctx, { teamId: TEAM, proposals: [draft({ evidence: [] })] }, ''), /no evidence/);
  await assert.rejects(sg.importProposals(ctx, { teamId: TEAM, proposals: [draft({ month: '11/2026' })] }, ''), /YYYY-MM/);
  assert.equal(store.docs.size, 0, 'a rejected file saves nothing');
  const bad = draft({ evidence: [{ label: 'x', link: 'https://evil.example.net/' }] });
  assert.equal(sg.cleanProposal(bad, plan(), NOW).evidence[0].link, '', 'non-GUS links are dropped');
  assert.equal((await sg.importProposals(ctx, { teamId: TEAM, proposals: [draft(), draft({ text: 'A newer draft for the same epic and month replaces the older one.' })] }, 'Importer')).imported, 2);
  const r = await sg.list({ sf: fakeSf([]), store, planner: store.planner }, { teamId: TEAM });
  const d = r.findings.filter(f => f.rule === 'monthly-draft');
  assert.equal(d.length, 1); assert.match(d[0].evidence.text, /newer draft/); assert.equal(d[0].importedBy, 'Importer');
});

test('approve draft: saves the Release Review draft, never publishes, asks before replacing an existing draft', async () => {
  const store = memStore(plan()), saves = [], service = { async saveDraft(x) { saves.push(x); } }, ctx = { store, planner: store.planner, service };
  await sg.importProposals(ctx, { teamId: TEAM, proposals: [draft()] }, '');
  const key = (await sg.list({ sf: fakeSf([]), ...ctx }, { teamId: TEAM })).findings.find(f => f.rule === 'monthly-draft').key;
  await assert.rejects(sg.approveDraft(ctx, { teamId: TEAM, key }, ''), /Release Review release first/);
  await store.put('epic', 'a3QEE00000EPX00', { drafts: { '2026-11': { value: 'Already drafted by the lead.', revision: 'd1' } } }, null);
  const c = await sg.approveDraft(ctx, { teamId: TEAM, key }, '');
  assert.equal(c.conflict, true); assert.match(c.existing, /Already drafted/); assert.equal(saves.length, 0);
  const ok = await sg.approveDraft(ctx, { teamId: TEAM, key, replace: true, text: 'Edited by a person before approval, with the rollout status.' }, 'Approver');
  assert.equal(ok.saved, true);
  assert.deepEqual(saves[0], { epicId: 'a3QEE00000EPX00', month: '2026-11', value: 'Edited by a person before approval, with the rollout status.', revision: 'd1' });
  const r = await sg.list({ sf: fakeSf([]), ...ctx }, { teamId: TEAM });
  assert.ok(!r.findings.some(f => f.rule === 'monthly-draft'), 'approved drafts leave the inbox');
});

test('prune drops old marks and imports', () => {
  const old = new Date(NOW - 200 * 864e5).toISOString(), young = new Date(NOW - 864e5).toISOString();
  const p = sg.prune({ teamId: TEAM, marks: { a: { at: old }, b: { at: young } }, imported: [{ importedAt: old }, { importedAt: young }] }, NOW);
  assert.deepEqual(Object.keys(p.marks), ['b']); assert.equal(p.imported.length, 1);
});

test('bulk dismiss marks every selected key in one write; bad keys refuse the whole batch', async () => {
  const p = plan(), store = memStore(p), sf = fakeSf([]), ctx = { sf, store, planner: store.planner };
  const before = (await sg.list(ctx, { teamId: TEAM })).findings, keys = before.slice(0, 2).map(x => x.key);
  assert.equal(keys.length, 2);
  await assert.rejects(sg.dismiss(store, { teamId: TEAM, keys: [keys[0], "x' OR 1"] }, ''), /up to 500 known/);
  const out = await sg.dismiss(store, { teamId: TEAM, keys }, 'Someone');
  assert.deepEqual(out.keys, keys);
  const r = await sg.list(ctx, { teamId: TEAM });
  assert.ok(keys.every(k => !r.findings.some(x => x.key === k))); assert.equal(r.hidden, 2);
});
