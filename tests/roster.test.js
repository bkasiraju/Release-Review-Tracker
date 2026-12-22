'use strict';
/* MUST (r115.40, user 22 Dec 2026): the Team Hub roster setting hides people on the Team Hub card only. Shared per team group, user ids only,
   revision-checked; a bad group, a bad id or a stale revision is refused; hub-people carries the saved list. */
const test = require('node:test'), assert = require('node:assert/strict');
const hub = require('../backend/hub'), cfg = require('../backend/teams.config');
const G = cfg.TEAMS[0].key, U1 = '005xx0000000001AAA', U2 = '005xx0000000002';
const mem = () => { const m = new Map(); let n = 0; return { m, get: async (_, k) => m.get(k) || null, put: async (_, k, v, rev) => { const cur = m.get(k); if ((cur ? cur.revision : null) !== (rev == null ? null : rev)) throw Error('conflict'); const r = { ...v, revision: 'v' + (++n) }; m.set(k, r); return r; } }; };
test('saves ids only (15 characters), records who saved it, and checks the revision', async () => {
  const s = mem();
  const r = await hub.rosterSave(s, { group: G, hidden: [U1, U2, U1], revision: null }, 'Someone');
  assert.deepEqual(r.hidden, [U1.slice(0, 15), U2]); assert.equal(r.hiddenBy, 'Someone'); assert.ok(r.hiddenRev);
  await assert.rejects(hub.rosterSave(s, { group: G, hidden: [], revision: null }, ''), /changed in another window/);
  const r2 = await hub.rosterSave(s, { group: G, hidden: [], revision: r.hiddenRev }, ''); assert.deepEqual(r2.hidden, []);
});
test('refuses an unknown group, a bad id or too many people', async () => {
  const s = mem();
  for (const g of ['', 'no-such-group', "x' OR '1'='1", '../settings']) await assert.rejects(hub.rosterSave(s, { group: g, hidden: [], revision: null }, ''), /Unknown team group/, g);
  for (const bad of [["x' OR '1'='1"], ['a1Bxx0000000001AAA'], [{}]]) await assert.rejects(hub.rosterSave(s, { group: G, hidden: bad, revision: null }, ''), /Invalid user id/);
  await assert.rejects(hub.rosterSave(s, { group: G, hidden: 'x', revision: null }, ''), /up to 300/);
  await assert.rejects(hub.rosterSave(s, { group: G, hidden: Array(301).fill(U1), revision: null }, ''), /up to 300/);
});
test('hub-people returns the saved hidden list with the full roster (the card filters, the data stays complete)', async () => {
  const s = mem(); await hub.rosterSave(s, { group: G, hidden: [U2], revision: null }, 'Someone');
  const sf = { query: async q => /ADM_Scrum_Team_Member__c/.test(q) ? { records: [{ Member_Name__c: U1 }, { Member_Name__c: U2 + 'AAA' }] } : /FROM User WHERE IsActive = true AND Id IN/.test(q) ? { records: [{ Id: U1, Name: 'A', Email: '' }, { Id: U2 + 'AAA', Name: 'B', Email: '' }] } : { records: [] } };
  const d = await hub.getPeople(sf, null, G, s);
  assert.ok(d.people.some(p => p.id === U2 + 'AAA'), 'the hidden person is still in the data');
  assert.deepEqual(d.hidden, [U2]); assert.equal(d.hiddenBy, 'Someone');
  const d2 = await hub.getPeople(sf, null, G, { get: async () => { throw Error('down'); }, put: async () => ({}) });
  assert.deepEqual(d2.hidden, [], 'a failed setting read shows everyone');
});
test('a roster save is in the audit log (Team settings, who and how many, no names)', () => {
  const audit = require('../backend/audit');
  assert.ok(audit.audited('hub-roster-save') && audit.AREAS.includes('Team settings'));
  const d = audit.describe('hub-roster-save', { group: G, teamId: 'a00xx0000000001AAA', hidden: [U2] }, { hidden: [U2] });
  assert.equal(d.area, 'Team settings'); assert.match(d.summary, /1 hidden on the card/); assert.ok(!d.summary.includes(U2), 'ids are not in the summary');
  assert.match(audit.describe('hub-roster-save', { group: G }, { hidden: [] }).summary, /everyone shows/);
});
