'use strict';
/* MUST: the team roster (hub-people) answers well inside the GUS Apps 25 s limit even when Slack is slow, sends at most 10 Slack
   lookups at a time, and remembers a person with no Slack photo, but never a Slack error (user, 10 Dec 2026: 504s on Expand all, r115.26). */
const test = require('node:test'), assert = require('node:assert/strict');
const hub = require('../backend/hub'), cfg = require('../backend/teams.config');
const cache = hub.__test.avatarCache;

const N = 20, ids = Array.from({ length: N }, (_, i) => '005EE00000P' + String(i).padStart(4, '0') + 'AAA');
const sf = { query: async soql => /FROM ADM_Scrum_Team_Member__c/.test(soql) ? { records: ids.map(id => ({ Member_Name__c: id })) }
  : /FROM User WHERE IsActive = true AND Id IN/.test(soql) ? { records: ids.map((id, i) => ({ Id: id, Name: 'Person ' + i, Title: '', Email: 'nobody' + i + '@example.invalid' })) }
  : { records: [] } };
const g = (cfg.TEAMS.find(e => !(e.excludeMembersOf && [].concat(e.excludeMembersOf).length)) || cfg.TEAMS[0]).key;

test('a 20-person roster with a slow Slack that finds no photos answers in about 3 s, 10 lookups at a time, and the next call skips those lookups', async () => {
  cache.clear();
  let calls = 0, open = 0, peak = 0;
  const slack = { resolveIdentity: () => { calls++; open++; peak = Math.max(peak, open); return new Promise(r => setTimeout(() => { open--; r(null); }, 1200)); } };
  const t0 = Date.now(), d = await hub.getPeople(sf, slack, g, null), ms = Date.now() - t0;
  assert.ok(d.people.length >= N, 'every member is listed (' + d.people.length + ')');
  assert.ok(ms < 4500, 'one limit for the whole roster (' + ms + ' ms)');
  assert.ok(peak <= 10, 'at most 10 Slack lookups at once (' + peak + ')');
  assert.equal(calls, N);
  const t1 = Date.now(); await hub.getPeople(sf, slack, g, null);
  assert.equal(calls, N, 'a person with no photo is remembered, not looked up again');
  assert.ok(Date.now() - t1 < 1000);
  // a photo saved in the shared store beats a remembered miss
  const store = { get: async () => ({ map: { 'nobody0@example.invalid': 'https://example.invalid/p0.png' }, revision: 'r' }), put: async () => ({}) };
  const d2 = await hub.getPeople(sf, slack, g, store);
  assert.equal(d2.people.find(p => p.id === ids[0]).avatar, 'https://example.invalid/p0.png');
  cache.clear();
});

test('a Slack error or rate limit is not remembered as "no photo": the next call tries again', async () => {
  cache.clear();
  let calls = 0;
  const slack = { resolveIdentity: async () => { calls++; throw Object.assign(new Error('ratelimited'), { status: 429 }); } };
  await hub.getPeople(sf, slack, g, null); const first = calls;
  await hub.getPeople(sf, slack, g, null);
  assert.equal(first, N); assert.equal(calls, 2 * N);
  cache.clear();
});
