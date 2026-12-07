'use strict';
// V2MOM → HRP V2 tracker hand-off (backend/hrp-updates.js): owner groups and the review/confirm store. Nothing is written to GUS.
const test = require('node:test'), assert = require('node:assert/strict');
const H = require('../backend/hrp-updates');

function memStore() {
  const rows = new Map(); let rev = 0;
  return {
    rows,
    async get(type, id) { const r = rows.get(type + ':' + id); return r ? JSON.parse(JSON.stringify(r)) : null; },
    async getMany(type, ids) { const m = new Map(); for (const id of ids) { const r = rows.get(type + ':' + id); if (r) m.set(id, JSON.parse(JSON.stringify(r))); } return m; },
    async put(type, id, value, expected) {
      const cur = rows.get(type + ':' + id);
      if ((cur ? cur.revision : null) !== expected) throw Error('conflict');
      const saved = { ...value, revision: require('crypto').randomUUID() }; rev++; rows.set(type + ':' + id, saved); return JSON.parse(JSON.stringify(saved));
    }
  };
}

test('owner groups: saved with revision, a team can be in only one group, every group needs a team', async () => {
  const s = memStore();
  assert.deepEqual(await H.ownersGet(s), { groups: [], revision: null });
  const saved = await H.ownersSave(s, { revision: null, groups: [{ id: 'a', label: 'Caching', teams: ['VegaCache', 'Caching Services'], owner: 'Owner One' }] });
  assert.equal(saved.groups[0].owner, 'Owner One'); assert.deepEqual(saved.groups[0].teams, ['VegaCache', 'Caching Services']);
  await assert.rejects(H.ownersSave(s, { revision: null, groups: [] }), /changed in another window/);
  await assert.rejects(H.ownersSave(s, { revision: saved.revision, groups: [{ teams: ['MQ'] }, { teams: ['mq'] }] }), /only one group/);
  await assert.rejects(H.ownersSave(s, { revision: saved.revision, groups: [{ label: 'x', teams: [] }] }), /at least one team/);
});

test('updates: draft then confirm records who and when; stale revisions are refused; get returns only asked keys', async () => {
  const s = memStore(), key = '1.2.4|g:a', month = '2026-12';
  const item = { status: 'draft', text: 'Static stability validation is in progress for AZ failover.', measureCode: '1.2.4', teams: ['VegaCache'], owner: 'Owner One', epicIds: ['a0B000000000001AAA', 'bad id'] };
  const d = await H.updateSave(s, { month, key, revision: null, item }, 'Reviewer');
  assert.equal(d.item.status, 'draft'); assert.equal(d.item.confirmedBy, ''); assert.deepEqual(d.item.epicIds, ['a0B000000000001AAA']);
  await assert.rejects(H.updateSave(s, { month, key, revision: null, item }, 'Reviewer'), /changed by someone else/);
  const c = await H.updateSave(s, { month, key, revision: d.item.revision, item: { ...item, status: 'confirmed' } }, 'Reviewer');
  assert.equal(c.item.status, 'confirmed'); assert.equal(c.item.confirmedBy, 'Reviewer'); assert.ok(c.item.confirmedAt);
  const got = await H.updatesGet(s, { month, keys: [key, 'other|t:MQ'] });
  assert.deepEqual(Object.keys(got.items), [key]); assert.equal(got.items[key].status, 'confirmed');
  assert.deepEqual((await H.updatesGet(s, { month: '2026-11', keys: [key] })).items, {});
});

test('updates: confirming needs real text; HRP code must look like 1.2.4', async () => {
  const s = memStore();
  await assert.rejects(H.updateSave(s, { month: '2026-12', key: 'k', revision: null, item: { status: 'confirmed', text: 'ok' } }, ''), /Write the update/);
  await assert.rejects(H.updateSave(s, { month: '2026-12', key: 'k', revision: null, item: { status: 'draft', text: 'x', measureCode: '=cmd' } }, ''), /Invalid HRP measure code/);
  await assert.rejects(H.updatesGet(s, { month: 'Dec', keys: [] }), /valid year and month/);
  const item = { status: 'confirmed', text: 'Static stability validation is in progress.', measureCode: '1.2.4' };
  await assert.rejects(H.updateSave(s, { month: '2026-12', key: 'k', revision: null, item }, ''), /Could not confirm who you are/);
  assert.equal((await H.updateSave(s, { month: '2026-12', key: 'k', revision: null, item: { ...item, status: 'draft' } }, '')).item.status, 'draft');
});
