'use strict';
// Phase 1 agent tool layer: the GUS adapter can only read, and the hygiene rules report evidence and proposals without changing anything.
const test = require('node:test'), assert = require('node:assert/strict');
const { readOnlySf, byIds, pickTeam } = require('../scripts/lib/gus-readonly');
const { hygiene, linkedIds, prevMonth } = require('../scripts/lib/hygiene');
const { hasMonth, view } = require('../scripts/riq');

const SESSION = { accessToken: 'tok', instanceUrl: 'https://gus.my.salesforce.com' };
const fakeFetch = calls => async (url, init) => { calls.push({ url, init }); return { ok: true, headers: { get: () => 'application/json' }, json: async () => ({ done: true, records: [{ Id: 'a' }] }) }; };

test('read-only adapter: queries are GETs to the GUS host only', async () => {
  const calls = [], sf = readOnlySf(SESSION, fakeFetch(calls));
  assert.equal(sf.readOnly, true);
  await sf.query('SELECT Id FROM ADM_Epic__c');
  await sf.request('/services/data/v62.0/sobjects/ADM_Epic__c/describe');
  await sf.request({ method: 'GET', url: '/services/data/v62.0/limits' });
  assert.equal(calls.length, 3);
  for (const c of calls) { assert.equal(c.init.method, 'GET'); assert.ok(c.url.startsWith('https://gus.my.salesforce.com/')); }
});

test('read-only adapter: every write path throws and sends nothing', async () => {
  const calls = [], sf = readOnlySf(SESSION, fakeFetch(calls));
  for (const p of [sf.create('ADM_Epic__c', {}), sf.update('ADM_Epic__c', {}), sf.delete('ADM_Epic__c', 'x'), sf.destroy('ADM_Epic__c', 'x'), sf.upsert('ADM_Epic__c', {}),
    sf.sobject('ADM_Epic__c').create({}), sf.sobject('ADM_Epic__c').update({}), sf.sobject('ADM_Epic__c').destroy('x'), sf.sobject('ADM_Epic__c').upsert({}),
    sf.request({ method: 'PATCH', url: '/services/data/v62.0/sobjects/ADM_Epic__c/x', body: '{}' }), sf.request({ method: 'POST', url: '/x' }), sf.request({ method: 'DELETE', url: '/x' })])
    await assert.rejects(p, /read-only/);
  assert.equal(calls.length, 0);
});

test('read-only adapter: never sends the session to another host', async () => {
  const calls = [], sf = readOnlySf(SESSION, fakeFetch(calls));
  await assert.rejects(sf.queryMore('https://evil.example.net/services/data/v62.0/query/01g'), /refusing/);
  await assert.rejects(sf.request('https://gus.my.salesforce.com.evil.net/x'), /refusing/);
  await assert.rejects(sf.request('//evil.example.net/x'), /refusing/);
  assert.equal(calls.length, 0);
  assert.throws(() => readOnlySf({ accessToken: 't', instanceUrl: 'https://evil.example.net' }, fakeFetch(calls)), /not a Salesforce host/);
});

test('read-only adapter: redirects are refused, not followed', async () => {
  const calls = [], sf = readOnlySf(SESSION, fakeFetch(calls));
  await sf.query('SELECT Id FROM ADM_Epic__c');
  assert.equal(calls[0].init.redirect, 'error');
});

test('byIds refuses ids that are not record ids (no SOQL injection)', async () => {
  const sf = readOnlySf(SESSION, fakeFetch([]));
  await assert.rejects(byIds(sf, 'Id', 'ADM_Epic__c', 'Id', ["a3Q' OR Name != '"]), /bad id/);
  assert.equal((await byIds(sf, 'Id', 'ADM_Epic__c', 'Id', ['a3QEE00000EPX001AA'])).length, 1);
});

test('pickTeam: by id, exact name, unique part; ambiguous or unknown throws', () => {
  const teams = [{ teamId: 'a00EE00000T0001AAA', team: 'MQ Core' }, { teamId: 'a00EE00000T0002AAA', team: 'MQ Edge' }, { teamId: 'a00EE00000T0003AAA', team: 'Cache' }];
  assert.equal(pickTeam(teams, 'a00EE00000T0003').team, 'Cache');
  assert.equal(pickTeam(teams, 'mq core').team, 'MQ Core');
  assert.equal(pickTeam(teams, 'cach').team, 'Cache');
  assert.throws(() => pickTeam(teams, 'MQ'), /matches 2 teams/);
  assert.throws(() => pickTeam(teams, 'nope'), /No ReleaseIQ plan/);
});

const NOW = Date.parse('2026-12-06T12:00:00Z');
const plan = () => ({
  projects: [{ id: 'p1', name: 'M1: Baseline', gusId: 'a3PEE00000PRJ01AA' }],
  gq: { e2: NOW - 30 * 60000, e1: NOW - 60000 },
  epics: [
    { id: 'e1', name: 'Epic One', line: 'ABL', projectId: 'p1', releaseId: 'a2REE0000REL268', releaseName: '268', owners: ['005A'], ownerNames: ['Lead A'], gusId: 'a3QEE00000EPX001AA',
      workstreams: [{ id: 'w1', name: 'WS One', days: 3, engIds: ['005EE00000ENG01'], engNames: ['Eng 1'], gusId: 'a07EE00000WSX001A' }, { id: 'w2', name: 'ws  one', days: 0, gusId: '' }] },
    { id: 'e2', name: 'Epic Two', line: 'BTL', projectId: '', owners: [], workstreams: [{ id: 'w3', name: 'Lonely', days: 2, engIds: [], engNames: [] }] },
    { id: 'e3', name: 'Foreign', line: 'ABL', foreign: true, owners: [], workstreams: [] },
  ],
});
const gusRows = () => ({
  read: true,
  epics: new Map([['a3QEE00000EPX00', { Id: 'a3QEE00000EPX001AA', Name: 'Epic One (renamed in GUS)', Planned_Release__c: 'a2REE0000REL268', Planned_Story_Points__c: 5, Project__c: 'a3PEE00000PRJ01AA', Health__c: 'On Track', Development_Lead__c: '005A', Epic_Health_Comments__c: 'October 2026\nAll good' }]]),
  stories: new Map([['a07EE00000WSX00', { Id: 'a07EE00000WSX001A', Subject__c: 'WS: WS One', Assignee__c: '005EE00000ENG02', Assignee__r: { Name: 'Eng 2' } }]]),
});
const rules = r => r.findings.map(f => f.rule).sort();

test('hygiene: gaps, duplicates and stuck GUS saves, without GUS', () => {
  const r = hygiene(plan(), null, { now: NOW });
  assert.equal(r.month, '2026-11');
  assert.equal(r.epics, 2, 'foreign epics are skipped');
  assert.deepEqual(rules(r), ['epic-no-owner', 'epic-no-project', 'gus-stuck', 'ws-duplicate', 'ws-no-days', 'ws-no-engineer', 'ws-no-engineer'].sort());
  assert.deepEqual(r.skipped, ['drift-epic', 'drift-ws', 'gus-missing', 'health-stale']);
  const stuck = r.findings.find(f => f.rule === 'gus-stuck');
  assert.equal(stuck.epic.id, 'e2'); assert.equal(stuck.evidence.dashboard.waitingSince, new Date(NOW - 30 * 60000).toISOString()); assert.equal(stuck.evidence.dashboard.minutes, undefined, 'no ticking value in the evidence, so a dismissal sticks');
  assert.equal(r.findings[0].severity, 'high', 'sorted most severe first');
});

test('hygiene: drift against GUS carries both values and links; health checks the review month', () => {
  const r = hygiene(plan(), gusRows(), { now: NOW, hasMonth });
  const de = r.findings.find(f => f.rule === 'drift-epic');
  assert.deepEqual(de.evidence.name, { dashboard: 'Epic One', gus: 'Epic One (renamed in GUS)' });
  assert.equal(de.evidence.plannedEffort.dashboard, 3); assert.equal(de.evidence.plannedEffort.gus, 5); assert.equal(de.evidence.plannedEffort.dashboardWithBtl, 3);
  assert.equal(de.evidence.plannedRelease, undefined); assert.equal(de.evidence.project, undefined);
  assert.equal(de.epic.link, 'https://gus.lightning.force.com/lightning/r/ADM_Epic__c/a3QEE00000EPX001AA/view');
  const dw = r.findings.find(f => f.rule === 'drift-ws');
  assert.equal(dw.evidence.name, undefined, '"WS: " prefix and spacing are ignored');
  assert.deepEqual(dw.evidence.engineer, { dashboard: 'Eng 1', gus: 'Eng 2' });
  assert.ok(dw.workstream.link.endsWith('/ADM_Work__c/a07EE00000WSX001A/view'));
  assert.ok(rules(r).includes('health-stale'), 'October comment does not cover November');
  assert.ok(!rules(hygiene(plan(), gusRows(), { now: NOW, hasMonth, month: '2026-10' })).includes('health-stale'), 'the October comment covers an October review');
  for (const f of r.findings) assert.ok(f.proposal && f.proposal.action, f.rule + ' proposes a fix for a person');
});

test('hygiene: unreadable GUS records and completed epics', () => {
  const g = gusRows(); g.stories.clear();
  let r = hygiene(plan(), g, { now: NOW, hasMonth });
  assert.ok(r.findings.some(f => f.rule === 'gus-missing' && f.workstream && f.workstream.id === 'w1'));
  g.epics.get('a3QEE00000EPX00').Health__c = 'Completed';
  r = hygiene(plan(), g, { now: NOW, hasMonth });
  assert.ok(!rules(r).includes('health-stale'), 'completed epics need no monthly update');
  g.epics.get('a3QEE00000EPX00').Health__c = 'Not Started';
  assert.ok(!rules(hygiene(plan(), g, { now: NOW, hasMonth })).includes('health-stale'), 'epics not started need no monthly update');
  g.epics.clear();
  r = hygiene(plan(), g, { now: NOW, hasMonth });
  assert.ok(r.findings.some(f => f.rule === 'gus-missing' && !f.workstream && f.epic.id === 'e1'));
});

test('hygiene (user, 11 Dec 2026): GUS planned effort counts ABL work only, so GUS points that include a BTL workstream are drift', () => {
  const p = plan(); p.epics[0].workstreams.push({ id: 'w9', name: 'Later', days: 2, line: 'BTL', engIds: ['005EE00000ENG01'] });   // 3 ABL + 2 BTL = GUS 5
  const pe = hygiene(p, gusRows(), { now: NOW, hasMonth }).findings.find(f => f.rule === 'drift-epic').evidence.plannedEffort;
  assert.equal(pe.dashboard, 3); assert.equal(pe.dashboardWithBtl, 5); assert.equal(pe.toGus, 3); assert.equal(pe.gus, 5);
});

test('hygiene: a BTL epic still tagged to a GUS planned release is flagged with both values', () => {
  const p = plan(); p.epics[0].line = 'BTL';
  const f = hygiene(p, gusRows(), { now: NOW, hasMonth }).findings.find(x => x.rule === 'btl-in-release');
  assert.equal(f.epic.id, 'e1'); assert.equal(f.evidence.gus.plannedRelease, 'a2REE0000REL268'); assert.equal(f.evidence.dashboard.line, 'BTL');
  assert.ok(!hygiene(plan(), gusRows(), { now: NOW, hasMonth }).findings.some(x => x.rule === 'btl-in-release'), 'ABL epics in a release are fine');
});

test('hygiene does not change the plan it reads', () => {
  const p = plan(), before = JSON.stringify(p);
  hygiene(p, gusRows(), { now: NOW, hasMonth });
  assert.equal(JSON.stringify(p), before);
});

test('linkedIds, prevMonth and the plan view', () => {
  assert.deepEqual(linkedIds(plan()), { epics: ['a3QEE00000EPX001AA'], stories: ['a07EE00000WSX001A'] });
  assert.equal(prevMonth(Date.parse('2026-01-15T00:00:00Z')), '2025-12');
  const v = view(plan(), { team: 'T', teamId: 'a00EE00000T0001AAA' });
  assert.equal(v.epics.length, 2);
  assert.equal(v.epics[0].effortDaysABL, 3);
  assert.equal(v.epics[0].waitingForGus, true);
  assert.equal(v.epics[1].workstreams[0].line, 'BTL');
});

test('hygiene (r115.29, 11 Dec 2026): GUS points that match what Save to GUS sends (ABL workstreams and ABL hidden child items) are not drift; otherwise the card says what would be sent', () => {
  const p = plan(); p.epics[0].subs = [{ id: 'k1', name: 'Child', days: 2, line: 'ABL', storyId: 'a07EE00000KID01AAA' }, { id: 'k2', name: 'BTL child', days: 4, line: 'BTL', storyId: 'a07EE00000KID02AAA' }];   // 3 ABL + 2 ABL child = GUS 5; the BTL child is not counted
  assert.equal(hygiene(p, gusRows(), { now: NOW, hasMonth }).findings.find(f => f.rule === 'drift-epic').evidence.plannedEffort, undefined);
  p.epics[0].subs[0].days = 1;
  const pe = hygiene(p, gusRows(), { now: NOW, hasMonth }).findings.find(f => f.rule === 'drift-epic').evidence.plannedEffort;
  assert.equal(pe.dashboard, 3); assert.equal(pe.gus, 5); assert.equal(pe.toGus, 4);
});

test('planned effort (user, 11 Dec 2026): the planner sync (gusEff), the Save to GUS review (effortOf) and hygiene count the same days', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../public/plan.js'), 'utf8');
  const line = src.split('\n').find(l => l.startsWith('const gusEff='));
  assert.ok(line, 'gusEff is defined on one line in public/plan.js');
  const gusEff = new Function(line.replace(/^const gusEff=/, 'return ').replace(/;\s*$/, ''))();
  const planner = require('../backend/plan');
  const e = { line: 'ABL', workstreams: [{ id: 'a', days: 2, line: 'ABL' }, { id: 'b', days: 3.25, line: 'ABL' }, { id: 'c', days: 4, line: 'BTL' }],
    subs: [{ id: 'k', days: 1.5, line: 'ABL' }, { id: 'kb', days: 7, line: 'BTL' }] };
  assert.equal(gusEff(e), 6.75); assert.equal(planner.effortOf(e, false), 6.75);
  const p = plan(); Object.assign(p.epics[0], { workstreams: e.workstreams.map(w => ({ ...w, name: w.id, engIds: ['005EE00000ENG01'] })), subs: e.subs });
  const g = gusRows(); g.epics.get('a3QEE00000EPX00').Planned_Story_Points__c = 6.75;
  const de = hygiene(p, g, { now: NOW, hasMonth }).findings.find(f => f.rule === 'drift-epic');
  assert.equal(de && de.evidence.plannedEffort, undefined, 'GUS equal to what the sync sends is not drift');
  assert.equal(gusEff({ line: 'BTL', workstreams: e.workstreams, subs: e.subs }), 17.75, 'a BTL epic keeps all its days');
});

test('planned effort (review r115.30): a BTL epic never gets an effort card (drift-epic is ABL-only), and Save to GUS with BTL included sends all its days, like gusEff', () => {
  const planner = require('../backend/plan');
  const setBtl = pts => { const p = plan(); Object.assign(p.epics[0], { line: 'BTL', workstreams: [{ id: 'a', name: 'a', days: 2, line: 'BTL', engIds: ['005EE00000ENG01'] }, { id: 'b', name: 'b', days: 3, line: 'BTL', engIds: ['005EE00000ENG01'] }], subs: [{ id: 'k', days: 1, line: 'BTL' }] });
    const g = gusRows(); g.epics.get('a3QEE00000EPX00').Planned_Story_Points__c = pts; return hygiene(p, g, { now: NOW, hasMonth }).findings.filter(f => f.rule === 'drift-epic'); };
  for (const pts of [6, 0]) assert.deepEqual(setBtl(pts), [], 'no planned-effort card for a BTL epic (GUS ' + pts + ')');
  assert.equal(planner.effortOf({ line: 'BTL', workstreams: [{ days: 2 }, { days: 3 }], subs: [{ days: 1 }] }, true), 6);
});
