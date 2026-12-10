'use strict';
/* MUST: the team roster (hub-people) answers well inside the GUS Apps 25 s limit even when Slack is slow, and a person with
   no Slack photo is not looked up again on every call (user, 10 Dec 2026: 504s on Expand all, r115.26). */
const test = require('node:test'), assert = require('node:assert/strict');
const hub = require('../backend/hub'), cfg = require('../backend/teams.config');

const N = 20, ids = Array.from({ length: N }, (_, i) => '005EE00000P' + String(i).padStart(4, '0') + 'AAA');
const sf = { query: async soql => /FROM ADM_Scrum_Team_Member__c/.test(soql) ? { records: ids.map(id => ({ Member_Name__c: id })) }
  : /FROM User WHERE IsActive = true AND Id IN/.test(soql) ? { records: ids.map((id, i) => ({ Id: id, Name: 'Person ' + i, Title: '', Email: 'nobody' + i + '@example.invalid' })) }
  : { records: [] } };

test('a 20-person roster with a slow Slack that finds no photos answers in about 3 s, and the next call skips those lookups', async () => {
  const g = cfg.TEAMS.find(e => !(e.excludeMembersOf && [].concat(e.excludeMembersOf).length)) || cfg.TEAMS[0];
  (hub._avatarCache||new Map()).clear();
  let calls = 0;
  const slack = { resolveIdentity: () => { calls++; return new Promise(r => setTimeout(() => r(null), 2800)); } };
  const t0 = Date.now(), d = await hub.getPeople(sf, slack, g.key, null), ms = Date.now() - t0;
  assert.ok(d.people.length >= N, 'every member is listed (' + d.people.length + ')');
  assert.ok(ms < 4500, 'lookups run at once under one limit, not in batches (' + ms + ' ms)');
  assert.equal(calls, N);
  const t1 = Date.now(); await hub.getPeople(sf, slack, g.key, null);
  assert.equal(calls, N, 'a person with no photo is remembered, not looked up again');
  assert.ok(Date.now() - t1 < 1000);
  (hub._avatarCache||new Map()).clear();
});
