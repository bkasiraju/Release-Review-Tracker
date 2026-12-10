'use strict';
/* MUST: the daily plan backup (scripts/plan-backup.js) is the way back after a bad change removes plan rows (10 Dec 2026).
   The repo is public, so the backup must be unreadable without the key and its index must carry no names. */
const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('crypto');
const B = require('../scripts/plan-backup'), { applyOps } = require('../backend/plan-ops');
const key = crypto.randomBytes(32);
const plan = () => ({ epics: [
  { id: 'e1', name: 'Secret epic name', workstreams: [{ id: 'w1', name: 'Alpha', storyId: 'a07EE00000S0001AAA', engNames: ['Engineer Name'], days: 2 }, { id: 'w2', name: 'Beta', days: 1 }, { id: 'w3', name: 'Gamma', days: 3 }] },
  { id: 'e2', name: 'Other', workstreams: [{ id: 'w4', name: 'Delta', days: 1 }], subs: [{ id: 'w5', name: 'Hidden child', storyId: 'a07EE00000S0005AAA' }] }] });
const snap = () => ({ format: B.FORMAT, date: '2026-12-10', capturedAt: '2026-12-10T07:10:00Z', teams: [{ teamId: 'a00B0000000w4ZhIAI', team: 'Team name', revision: 'r1', plan: plan() }, { teamId: 'a00B0000000xxxxIAI', team: 'Failed team', error: 'x' }] });

test('seal / unseal round-trip; the sealed text shows no plan content and fails with the wrong key or if altered', () => {
  const s = snap(), sealed = B.seal(s, key);
  assert.deepEqual(B.unseal(sealed, key), s);
  for (const w of ['Secret epic name', 'Engineer Name', 'Team name', 'Alpha']) assert.ok(!sealed.includes(w), w + ' must not be readable');
  assert.throws(() => B.unseal(sealed, crypto.randomBytes(32)));
  const o = JSON.parse(sealed), d = Buffer.from(o.data, 'base64'); d[0] ^= 1; o.data = d.toString('base64');
  assert.throws(() => B.unseal(JSON.stringify(o), key), 'a changed backup file is refused');
});
test('the public index holds ids, counts and hashes only (no names), and the fingerprint changes with the data', () => {
  const s = snap(), sealed = B.seal(s, key), e = B.indexEntry(s, key, 'plan-backups/2026-12-10.enc', sealed), txt = JSON.stringify(e);
  for (const w of ['Secret epic name', 'Engineer Name', 'Team name', 'Failed team', 'Alpha']) assert.ok(!txt.includes(w), w + ' must not be in INDEX.json');
  assert.deepEqual(e.teams, [{ teamId: 'a00B0000000w4ZhIAI', captured: true, epics: 2, rows: 4 }, { teamId: 'a00B0000000xxxxIAI', captured: false }]);
  assert.equal(e.sha256, crypto.createHash('sha256').update(sealed).digest('hex'));
  const s2 = snap(); s2.teams[0].plan.epics[0].workstreams[0].days = 5;
  assert.equal(B.fingerprint(snap(), key), B.fingerprint(snap(), key)); assert.notEqual(B.fingerprint(s2, key), B.fingerprint(snap(), key));
});
test('restoreOps puts back only the missing rows, in the backup order, never duplicates a story and never re-adds a hidden child row', () => {
  const bak = plan(); bak.epics[1].workstreams.push({ id: 'w5', name: 'Hidden child', storyId: 'a07EE00000S0005AAA' }, { id: 'w6', name: 'Was here', days: 1 });
  const cur = plan(); cur.epics[0].workstreams = [cur.epics[0].workstreams[2], { id: 'wX', name: 'Alpha copy', storyId: 'a07EE00000S0001AAA' }];   // w2 lost, w1 re-added as another row
  cur.epics[1].workstreams = [];
  const { ops, rep } = B.restoreOps(cur, bak);
  assert.deepEqual(rep, { add: 3, epics: 2, skippedDup: 1, goneEpics: 0, hidden: 1 });
  const after = applyOps(JSON.parse(JSON.stringify(cur)), ops);
  assert.deepEqual(after.epics[0].workstreams.map(w => w.id), ['wX', 'w2', 'w3']);
  assert.deepEqual(after.epics[1].workstreams.map(w => w.id), ['w4', 'w6'], 'the hidden child w5 stays hidden');
  assert.deepEqual(after.epics[1].subs.map(w => w.id), ['w5']);
  assert.deepEqual(B.restoreOps(plan(), plan()).ops, [], 'nothing to do when nothing is missing');
});
test('restoreOps keeps a live row that is not in the backup where it is (a row added after the backup is never moved or dropped)', () => {
  const bak = plan(), cur = plan();
  cur.epics[0].workstreams = [{ id: 'wN', name: 'Added after the backup', days: 1 }, cur.epics[0].workstreams[0], cur.epics[0].workstreams[2]];   // w2 lost, wN new at the top
  const { ops, rep } = B.restoreOps(cur, bak);
  assert.equal(rep.add, 1);
  const after = applyOps(JSON.parse(JSON.stringify(cur)), ops);
  assert.deepEqual(after.epics[0].workstreams.map(w => w.id), ['wN', 'w1', 'w2', 'w3'], 'wN keeps its place; w2 goes back between w1 and w3');
});
