'use strict';
// Phase 2/3 agent tools (scripts/lib/riq-more.js): onboarding checklist, monthly evidence, capacity in days, weekly digest, readout evidence.
// All read-only: the fake GUS throws on any write, and every query must be a SELECT.
const test = require('node:test'), assert = require('node:assert/strict');
const more = require('../scripts/lib/riq-more');
const TEAM = 'a00EE00000T0001AAA', REL = 'a2REE00000REL268AA';

function fakeSf(calls, data = {}) {
  const pick = q => {
    if (/FROM ADM_Scrum_Team__c WHERE Id/.test(q)) return data.teamById || [];
    if (/FROM ADM_Scrum_Team__c WHERE Name LIKE/.test(q)) return data.teams || [{ Id: TEAM, Name: 'Team One', Active__c: true }];
    if (/FROM ADM_Scrum_Team_Member__c/.test(q)) return data.members || [{ Member_Name__c: '005EE00000ENG01', Member_Name__r: { Name: 'Eng 1' }, Role__c: 'Developer' }];
    if (/FROM ADM_Planned_Release__c/.test(q)) return data.releases || [{ Id: REL, Name: 'Team One 268', End_Date__c: '2027-01-30' }];
    if (/FROM ADM_Epic__c WHERE Planned_Release__c IN/.test(q)) return data.relEpics || [{ Id: 'a3QEE0000000001XAA', Name: 'Epic One', Health__c: 'On Track' }, { Id: 'a3QEE0000000009XAA', Name: 'Not in plan', Health__c: 'Not Started', Planned_Release__r: { Name: 'Team One 268' } }];
    if (/FROM ADM_Epic__c WHERE Id IN/.test(q)) return data.epics || [];
    if (/FROM ADM_Work__c WHERE Epic__c IN/.test(q)) return data.work || [];
    if (/FROM ADM_Work__History/.test(q)) return data.hist || [];
    return [];
  };
  return { async query(q) { calls.push(q); return { done: true, records: pick(q) }; }, create() { throw Error('write'); }, update() { throw Error('write'); } };
}
const plan = () => ({
  window: { start: '2026-12-07', end: '2026-12-18' },   // 10 working days
  people: { '005EE00000ENG01': { leave: 2 } },
  projects: [{ id: 'p1', name: 'M1' }],
  epics: [
    { id: 'e1', name: 'Epic One', line: 'ABL', owners: ['005A'], gusId: 'a3QEE0000000001XAA', workstreams: [{ id: 'w1', name: 'A', days: 6, engIds: ['005EE00000ENG01'], engNames: ['Eng 1'] }, { id: 'w2', name: 'B', days: 4, engIds: ['005EE00000ENG01', '005EE00000ENG02'], engNames: ['Eng 1', 'Eng 2'] }] },
    { id: 'e2', name: 'Epic Two', line: 'BTL', owners: [], gusId: 'a3QEE0000000002XAA', workstreams: [{ id: 'w3', name: 'C', days: 3, engIds: ['005EE00000ENG02'] }, { id: 'w4', name: 'D', days: 0, engIds: [] }] },
    { id: 'e3', name: 'Epic Three', line: 'ABL', owners: ['005B'], gusId: 'a3QEE0000000003XAA', workstreams: [{ id: 'w5', name: 'E', days: 5, engIds: [] }] },
    { id: 'e4', name: 'Foreign', line: 'ABL', foreign: true, gusId: 'a3QEE0000000004XAA', workstreams: [{ id: 'w6', days: 50, engIds: ['005EE00000ENG01'] }] },
  ],
});
const planner = p => ({ async getPlan(store, t) { return t === TEAM && p ? { plan: JSON.parse(JSON.stringify(p)) } : { plan: null }; }, async teamProgram() { return { id: 'a1fEE00000PRG01AA', name: 'Team One - 268' }; } });

test('workdays and month range', () => {
  assert.equal(more.workdays('2026-12-07', '2026-12-18'), 10);
  assert.equal(more.workdays('2026-12-05', '2026-12-06'), 0, 'weekend');
  assert.equal(more.workdays('bad', '2026-12-06'), 0);
  assert.deepEqual(more.monthRange('2026-12'), { start: '2026-12-01T00:00:00Z', end: '2027-01-01T00:00:00Z' });
});

test('capacity: days per engineer, leave counted, BTL kept apart, foreign epics skipped, unestimated and unassigned listed', () => {
  const c = more.capacity(plan());
  assert.equal(c.workdays, 10); assert.match(c.unit, /no story points/);
  const e1 = c.engineers.find(x => x.id === '005EE00000ENG01'), e2 = c.engineers.find(x => x.id === '005EE00000ENG02');
  assert.equal(e1.available, 8); assert.equal(e1.abl, 8); assert.equal(e1.overBy, 0); assert.equal(e1.ablPct, 100);
  assert.equal(e2.available, 10); assert.equal(e2.abl, 2); assert.equal(e2.btl, 3); assert.equal(e2.headroom, 5); assert.equal(e2.name, 'Eng 2');
  assert.deepEqual(c.unestimated.map(u => u.workstream), ['D']);
  assert.deepEqual(c.unassigned.map(u => u.workstream), ['E']); assert.equal(c.team.unassignedAbl, 5);
  const p = plan(); p.epics[0].workstreams[0].days = 9;
  const o = more.capacity(p); assert.equal(o.over.length, 1); assert.equal(o.over[0].overBy, 3); assert.equal(o.engineers[0].id, '005EE00000ENG01', 'most over first');
  const before = JSON.stringify(p); more.capacity(p); assert.equal(JSON.stringify(p), before, 'the plan is not changed');
});

test('onboard: checklist with evidence and next steps; GUS epics not in the plan are import candidates; only SELECTs', async () => {
  const calls = [], sf = fakeSf(calls);
  const r = await more.onboard({ sf, store: {}, planner: planner(plan()) }, 'Team One', Date.parse('2026-12-06T00:00:00Z'));
  assert.ok(calls.length >= 4 && calls.every(q => /^SELECT /.test(q)));
  assert.equal(r.team, 'Team One'); assert.equal(r.members.length, 1); assert.match(r.note, /Nothing was created/);
  const step = n => r.steps.find(s => s.step.startsWith(n));
  assert.ok(step('An upcoming planned release').ok); assert.ok(step('A release program').ok); assert.ok(step('A ReleaseIQ plan exists').ok);
  assert.ok(!step('Every epic has an owner').ok); assert.match(step('Every epic has an owner').next, /owner/);
  assert.deepEqual(r.candidates.map(c => c.name), ['Not in plan']); assert.ok(r.candidates[0].link.endsWith('/ADM_Epic__c/a3QEE0000000009XAA/view'));
  assert.equal(r.ready, false);
  const none = await more.onboard({ sf: fakeSf([]), store: {}, planner: planner(null) }, 'Team One', Date.parse('2026-12-06T00:00:00Z'));
  assert.ok(!none.steps.find(s => s.step === 'A ReleaseIQ plan exists').ok);
});

test('onboard: team lookup refuses injection and ambiguous names', async () => {
  await assert.rejects(more.findTeam(fakeSf([]), "x' OR Name != '"), /Team names may use/);
  await assert.rejects(more.findTeam(fakeSf([], { teams: [{ Id: 'a', Name: 'MQ Core', Active__c: true }, { Id: 'b', Name: 'MQ Edge', Active__c: true }] }), 'MQ'), /matches 2 GUS teams/);
  await assert.rejects(more.findTeam(fakeSf([], { teams: [] }), 'Nope'), /No GUS scrum team/);
  assert.equal((await more.findTeam(fakeSf([], { teamById: [{ Id: TEAM, Name: 'Team One' }] }), TEAM)).Name, 'Team One');
});

test('evidence: work moved in the month, month updates, Completed needs nothing, nudge only without evidence', async () => {
  const calls = [], sf = fakeSf(calls, {
    epics: [
      { Id: 'a3QEE0000000001XAA', Name: 'Epic One', Health__c: 'On Track', Epic_Health_Comments__c: '' },
      { Id: 'a3QEE0000000002XAA', Name: 'Epic Two', Health__c: 'At Risk', Epic_Health_Comments__c: '' },
      { Id: 'a3QEE0000000003XAA', Name: 'Epic Three', Health__c: 'Completed', Epic_Health_Comments__c: '' },
    ],
    work: [
      { Id: 'a07EE0000000001XAA', Name: 'W-1', Subject__c: 'Ship it', Status__c: 'Closed', Epic__c: 'a3QEE0000000001XAA', Closed_On__c: '2026-11-20T10:00:00Z' },
      { Id: 'a07EE0000000002XAA', Name: 'W-2', Subject__c: 'Later', Status__c: 'New', Epic__c: 'a3QEE0000000002XAA' },
    ],
    hist: [{ ParentId: 'a07EE0000000001XAA', CreatedDate: '2026-11-20T10:00:00Z', OldValue: 'In Progress', NewValue: 'Closed' }],
  });
  const r = await more.evidence({ sf, store: {}, planner: planner(plan()) }, { team: 'Team One', teamId: TEAM }, '2026-11');
  assert.ok(calls.every(q => /^SELECT /.test(q)));
  assert.ok(calls.some(q => /ADM_Work__History.*CreatedDate >= 2026-11-01T00:00:00Z AND CreatedDate < 2026-12-01T00:00:00Z/.test(q)));
  const by = n => r.epics.find(e => e.name === n);
  assert.equal(r.epics.length, 3, 'foreign epics skipped');
  assert.equal(by('Epic One').canDraft, true); assert.equal(by('Epic One').workInMonth[0].changes[0].to, 'Closed'); assert.ok(by('Epic One').workInMonth[0].link.includes('/ADM_Work__c/'));
  assert.equal(by('Epic Two').nudge, true); assert.equal(by('Epic Two').canDraft, false); assert.equal(by('Epic Two').otherWork, 1);
  assert.equal(by('Epic Three').needsUpdate, false, 'Completed epics need no update');
  assert.match(r.rules, /Closed is not Released/);
  await assert.rejects(more.evidence({ sf, store: {}, planner: planner(plan()) }, { teamId: TEAM }, '2026-13'), /YYYY-MM/);
});

test('digest: per-team counts, high first, GUS links, says nothing was changed', () => {
  const t = more.digest({ generatedAt: '2026-12-07T09:00:00Z', teams: [
    { team: 'Quiet', findings: [] },
    { team: 'Busy', counts: { high: 1 }, findings: [{ rule: 'gus-stuck', severity: 'high', what: 'Epic stuck', epic: { link: 'https://gus.lightning.force.com/lightning/r/ADM_Epic__c/a3QEE0000000001XAA/view' } }, { rule: 'ws-no-days', severity: 'low', what: 'No days' }] },
    { team: 'Broken', error: 'no plan' } ] });
  assert.match(t, /2026-12-07/); assert.match(t, /nothing was changed/);
  assert.ok(t.indexOf('Busy') < t.indexOf('Quiet'));
  assert.match(t, /Busy\*: 2 findings \(1 high\)/); assert.match(t, /<https:\/\/gus\.lightning\.force\.com\/[^|]+\|GUS>/);
  assert.match(t, /Quiet\*: all checks pass/); assert.match(t, /Broken\*: could not be checked/);
});

test('readout: wraps exec-slides evidence, suggests issues from at-risk wins, flags wins without a saved summary', async () => {
  const xs = { async source(ctx, b) { assert.deepEqual(b, { teamId: TEAM, wins: '266', plans: '268' }); return {
    winsEpics: [{ id: 'a3QEE0000000001XAA', name: 'Good', health: 'On Track', ai: { headline: 'x' } }, { id: 'a3QEE0000000002XAA', name: 'Shaky', health: 'At Risk', pathToGreen: 'Needs a second region', ai: null }],
    planEpics: [{ rank: 1, gusId: 'a3QEE0000000003XAA', name: 'Next' }] }; } };
  const r = await more.readout({}, { team: 'Team One', teamId: TEAM }, '266', '268', xs);
  assert.deepEqual(r.formats, { v1: 'r266-268', v2: 'v2-r266-268' });
  assert.deepEqual(r.suggestedIssues.map(i => [i.epic, i.why]), [['Shaky', 'Needs a second region']]);
  assert.deepEqual(r.noApprovedSummary.map(i => i.epic), ['Shaky']);
  assert.ok(r.planEpics[0].link.endsWith('/ADM_Epic__c/a3QEE0000000003XAA/view'));
});

test('riq.js knows every command', () => {
  assert.deepEqual(require('../scripts/riq').CMDS, ['teams', 'plan', 'hygiene', 'onboard', 'evidence', 'capacity', 'digest', 'readout']);
});

test('schedule: hygiene daily, digest on Mondays, evidence once in the first days of a month; nothing repeats in its period', () => {
  const { due } = require('../scripts/riq-schedule');
  const at = d => Date.parse(d + 'T07:30:00Z'), jobs = (d, s) => due(at(d), s).map(j => j.job + ':' + j.period);
  assert.deepEqual(jobs('2027-02-01', {}), ['hygiene:2027-02-01', 'digest:2027-02-01', 'evidence:2027-01'], 'Monday Feb 1');
  assert.deepEqual(jobs('2027-02-01', { hygiene: '2027-02-01', digest: '2027-02-01', evidence: '2027-01' }), []);
  assert.deepEqual(jobs('2026-12-07', {}), ['hygiene:2026-12-07', 'digest:2026-12-07'], 'Monday Dec 7: past the evidence window');
  assert.deepEqual(jobs('2026-12-09', { digest: '2026-12-07', evidence: '2026-11' }), ['hygiene:2026-12-09'], 'Wednesday: hygiene only');
  assert.deepEqual(jobs('2026-12-14', { evidence: '2026-11' }), ['hygiene:2026-12-14', 'digest:2026-12-14']);
  assert.deepEqual(jobs('2027-01-02', { digest: '2026-12-28' }), ['hygiene:2027-01-02', 'evidence:2026-12'], 'year boundary');
  assert.deepEqual(jobs('2026-12-05', { evidence: '2026-10' }), ['hygiene:2026-12-05', 'evidence:2026-11'], 'missed month catches up by the 5th');
  assert.deepEqual(jobs('2026-12-20', { evidence: '2026-10' }), ['hygiene:2026-12-20'], 'too late in the month: wait for the next one');
});

test('agent-skills package: six portable skills, no personal paths, installer and zip present', () => {
  const fs = require('fs'), path = require('path'), A = path.join(__dirname, '..', 'agent-skills');
  const skills = fs.readdirSync(path.join(A, 'skills')).filter(n => n.startsWith('releaseiq-')).sort();
  assert.deepEqual(skills, ['releaseiq-ask', 'releaseiq-exec-readout', 'releaseiq-hygiene', 'releaseiq-monthly-review', 'releaseiq-onboard', 'releaseiq-plan']);
  for (const s of skills) {
    const t = fs.readFileSync(path.join(A, 'skills', s, 'SKILL.md'), 'utf8');
    assert.match(t, new RegExp('^---\\nname: ' + s + '\\n'), s + ' has front matter');
    assert.match(t, /cd "\$\{RELEASEIQ_HOME:-\$HOME\/ReleaseIQ\}"/, s + ' uses RELEASEIQ_HOME');
    assert.doesNotMatch(t, /\/Users\/|Desktop|AI - TPM/, s + ' has no personal path');
  }
  for (const f of ['install.sh', 'build-zip.sh', 'README.md', 'launchd/riq-agents-daily.plist.template']) assert.ok(fs.existsSync(path.join(A, f)), f);
  assert.ok(fs.statSync(path.join(A, 'install.sh')).mode & 0o100, 'installer is executable');
  const z = path.join(__dirname, '..', 'releases', 'releaseiq-skills');
  assert.ok(fs.existsSync(path.join(z, 'releaseiq-skills.zip')) && /^[0-9a-f]{64}  releaseiq-skills\.zip\n$/.test(fs.readFileSync(path.join(z, 'SHA256SUMS'), 'utf8')));
  const { execFileSync } = require('child_process'), zip = path.join(z, 'releaseiq-skills.zip');
  const list = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.ok(list.includes('ReleaseIQ/backend/plan.js') && list.includes('ReleaseIQ/scripts/riq.js'), 'the tool is packaged');
  assert.ok(!list.some(f => /backend\/(avatars|index|slack-direct|pagerduty|post)\.js$|\.private\.|\/\.local\//.test(f)), 'only the modules the tool loads, nothing private');
  assert.ok(list.includes('ReleaseIQ/backend/review-policy.js'), 'modules required inside functions are packaged too');
  for (const f of ['agent-skills/install.sh', 'agent-skills/build-zip.sh', 'scripts/riq.js', 'scripts/riq-schedule.js', ...fs.readdirSync(path.join(__dirname, '..', 'scripts', 'lib')).map(f => 'scripts/lib/' + f), ...list.filter(f => /^ReleaseIQ\/backend\/.+\.js$/.test(f) && !/teams\.config/.test(f)).map(f => f.slice(10)), ...skills.map(s => `agent-skills/skills/${s}/SKILL.md`)])
    assert.equal(execFileSync('unzip', ['-p', zip, 'ReleaseIQ/' + f], { encoding: 'utf8' }), fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), f + ' in the zip is current: rerun agent-skills/build-zip.sh');
});
