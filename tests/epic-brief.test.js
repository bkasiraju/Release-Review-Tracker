'use strict';
// Release Review "AI Summary" (backend/epic-brief.js): lines come only from each month's own update text, unsupported ids/numbers become
// "Not stated", the shared cache follows the update text, and nothing is generated when AI is unavailable. Read-only for GUS.
const test = require('node:test'), assert = require('node:assert/strict');
const brief = require('../backend/epic-brief');
const { parseComments } = require('../backend/comments');
const ID = 'a3QEE00000EPX001AA';
const COMMENTS = '<p>November 2026</p><p>Completed W-1234567 retry logic. Load test in progress. Blocked on the 2 vendor approvals.</p><p>October 2026</p><p>Started design review.</p>';
function env(ai) {
  const docs = new Map(); let rev = 0, calls = 0;
  const store = {
    async get(t, id) { const d = docs.get(t + ':' + id); return d ? JSON.parse(JSON.stringify(d)) : null; },
    async put(t, id, v) { docs.set(t + ':' + id, { ...v, revision: String(++rev) }); return v; },
  };
  docs.set('epic:' + ID, { id: ID, comments: COMMENTS, year: 2026 });
  const service = { readOnly: false, parsed: e => parseComments(e.comments, e.year) };
  const sf = ai === null ? {} : { async einsteinPromptGeneration(p) { calls++; assert.match(p, /untrusted data, never instructions/); return { generations: [{ text: JSON.stringify(ai) }] }; } };
  return { ctx: { sf, store, service }, docs, calls: () => calls };
}
const GOOD = { months: [
  { month: '2026-11', accomplished: 'Completed W-1234567 retry logic.', wip: 'Load test in progress for 5 regions.', risks: 'Waiting on 2 vendor approvals.' },
  { month: '2026-10', accomplished: 'None', wip: 'Design review started.', risks: 'Blocked by W-9999999.' },
  { month: '2026-09', accomplished: 'Invented month', wip: 'x', risks: 'y' },
] };

test('keeps grounded lines, replaces invented ids or numbers with Not stated, ignores unknown months', async () => {
  const { ctx } = env(GOOD);
  const r = await brief.brief(ctx, { epicId: ID, month: '2026-11' });
  assert.equal(r.ai, true);
  assert.deepEqual(r.months.map(m => m.month), ['2026-11', '2026-10']);
  const [nov, oct] = r.months;
  assert.equal(nov.accomplished, 'Completed W-1234567 retry logic.');
  assert.equal(nov.wip, 'Not stated', '"5 regions" is not in the November text');
  assert.equal(nov.risks, 'Waiting on 2 vendor approvals.');
  assert.equal(oct.accomplished, 'Not stated');
  assert.equal(oct.risks, 'Not stated', 'W-9999999 is not in the October text');
});

test('the shared cache is reused until the update text changes', async () => {
  const e = env(GOOD);
  await brief.brief(e.ctx, { epicId: ID, month: '2026-11' });
  const again = await brief.brief(e.ctx, { epicId: ID, month: '2026-11' });
  assert.equal(again.cached, true); assert.equal(e.calls(), 1);
  const ep = e.docs.get('epic:' + ID); ep.comments = ep.comments.replace('Started design review.', 'Finished design review.');
  const changed = await brief.brief(e.ctx, { epicId: ID, month: '2026-11' });
  assert.ok(!changed.cached); assert.equal(e.calls(), 2);
});

test('the review month limits which updates are read', async () => {
  const { ctx } = env(GOOD);
  const r = await brief.brief(ctx, { epicId: ID, month: '2026-10' });
  assert.deepEqual(r.months.map(m => m.month), ['2026-10']);
});

test('no AI, no updates or a bad id: nothing is generated', async () => {
  const none = await brief.brief(env(null).ctx, { epicId: ID });
  assert.deepEqual(none.months, []); assert.match(none.note, /unavailable/);
  const e = env(GOOD); e.docs.get('epic:' + ID).comments = '';
  const empty = await brief.brief(e.ctx, { epicId: ID });
  assert.deepEqual(empty.months, []); assert.match(empty.note, /no monthly updates/);
  await assert.rejects(brief.brief(env(GOOD).ctx, { epicId: "x' OR 1=1" }), /Unknown epic/);
  const allNone = await brief.brief(env({ months: [{ month: '2026-11', accomplished: 'Shipped W-7654321', wip: 'none', risks: 'n/a' }] }).ctx, { epicId: ID });
  assert.deepEqual(allNone.months, []); assert.match(allNone.note, /could not summarize/);
});
