'use strict';
/**
 * The team's plan edit journal (the VegaCache delta model). Every save from a planner is one small ContentVersion row
 * (or a few, for a big edit) under its own title, written without any revision check, so saves from many people never clash or wait for each other.
 * Readers replay the edits in server-time order on top of the last full copy of the plan. A background fold (compact) writes them into the
 * full copy now and then and deletes the folded rows.
 *
 * Row: Title CFSMonthlyReview_v1_settings_pedit-<teamId>, Description "cfse1:<editId>.<at36>:<i>:<n>:<gzip-base64 part>".
 * Edit: {id, at (server ms), cid (browser tab), by {id,name}, ops}.
 */
const { gzipSync, gunzipSync } = require('zlib');
const { applyOps } = require('./plan-ops');

const SF_ID = /^[a-zA-Z0-9]{15,18}$/;
const OPS = new Set(['ea', 'ed', 'ef', 'wa', 'wd', 'wf', 'wo', 'eo', 'dl', 'rs', 'ri', 'ro', 'rp', 'rk']);
// An edit's rows are all written within one request (25 s host limit), so anything stamped more than this long ago is complete in storage.
const SETTLE_MS = 30000;
const MAX_OPS = 600, MAX_BYTES = 400000, PART = 850;
const jid = teamId => { if (!SF_ID.test(String(teamId || ''))) throw new Error('Unknown team'); return 'pedit-' + teamId; };
const soqlTime = ms => new Date(Math.max(0, ms)).toISOString().replace(/\.\d{3}Z$/, 'Z');
const text = (v, n) => String(v == null ? '' : v).slice(0, n);

/** Shape check only (the plan read through cleanPlan sanitises every value). */
function checkOps(ops) {
  if (!Array.isArray(ops) || !ops.length) throw new Error('Nothing to save.');
  if (ops.length > MAX_OPS) throw new Error('This change is too large to save at once.');
  for (const op of ops) {
    if (!op || typeof op !== 'object' || Array.isArray(op) || !OPS.has(op.o)) throw new Error('Invalid plan edit.');
    for (const k of ['e', 'w', 'k', 's']) if (op[k] != null && (typeof op[k] !== 'string' || op[k].length > 80 || /^(__proto__|constructor|prototype)$/.test(op[k]))) throw new Error('Invalid plan edit.');
    if (op.id != null && typeof op.id !== 'string' && typeof op.id !== 'number') throw new Error('Invalid plan edit.');
  }
  if (JSON.stringify(ops).length > MAX_BYTES) throw new Error('This change is too large to save at once.');
}

/** Append one edit. `id` comes from the browser, so a retried request is recognised and replayed once. */
async function append(store, teamId, edit, by) {
  const id = String(edit && edit.id || ''), cid = text(edit && edit.cid, 40);
  if (!/^[a-z0-9]{8,32}$/.test(id)) throw new Error('Invalid plan edit.');
  checkOps(edit.ops);
  const at = Date.now(), doc = { id, at, cid, by: by ? { id: text(by.id, 18), name: text(by.name, 80) } : null, ops: edit.ops };
  const title = store.title('settings', jid(teamId)), key = id + '.' + at.toString(36);
  const parts = gzipSync(Buffer.from(JSON.stringify(doc))).toString('base64').match(new RegExp('.{1,' + PART + '}', 'g')) || [];
  if (parts.length > 400) throw new Error('This change is too large to save at once.');
  for (let i = 0; i < parts.length; i += 8) {
    const done = await Promise.allSettled(parts.slice(i, i + 8).map((p, j) => store.createVersion({ Title: title, PathOnClient: `${title}-${key}-${i + j}.txt`, VersionData: Buffer.from(key).toString('base64'), Description: `cfse1:${key}:${i + j}:${parts.length}:${p}` })));
    const bad = done.find(r => r.status === 'rejected'); if (bad) throw bad.reason;
  }
  return { id, at };
}

/** Complete edits stamped after `afterMs`, oldest first (server time, then id). Rows are matched by CreatedDate with a wide margin for clock drift. */
// oldest: rows oldest first (fold and full reads); otherwise newest first (an open planner's poll). When the row limit is hit, `safe` is the
// latest edit time that is certainly complete in what was read: callers never move the cursor past it, so no edit is skipped.
async function read(store, teamId, afterMs, oldest) {
  const title = store.title('settings', jid(teamId)), after = Number(afterMs) || 0;
  const where = `Title = '${title}'` + (after > 0 ? ` AND CreatedDate >= ${soqlTime(after - 10 * 60000)}` : '');
  const res = await store.sf.query(`SELECT Id, ContentDocumentId, Description, CreatedDate FROM ContentVersion WHERE ${where} ORDER BY CreatedDate ${oldest ? 'ASC, Id ASC' : 'DESC, Id DESC'} LIMIT 2000`);
  const rows = (res && res.records) || [], sets = new Map();
  for (const r of rows) {
    const m = String(r.Description || '').match(/^cfse1:([a-z0-9]{8,32})\.([a-z0-9]{1,12}):(\d+):(\d+):(.+)$/s); if (!m) continue;
    const k = m[1] + '.' + m[2]; if (!sets.has(k)) sets.set(k, { id: m[1], n: Number(m[4]), parts: [], docs: [] });
    const s = sets.get(k); s.parts[Number(m[3])] = m[5]; if (SF_ID.test(String(r.ContentDocumentId || ''))) s.docs.push(r.ContentDocumentId);
  }
  const byId = new Map();
  for (const s of sets.values()) {
    if (!(s.n >= 1 && s.n <= 400) || Array.from({ length: s.n }, (_, i) => s.parts[i]).some(p => !p)) continue; // still being written, or a failed write
    let e; try { e = JSON.parse(gunzipSync(Buffer.from(s.parts.join(''), 'base64'), { maxOutputLength: 4000000 }).toString('utf8')); } catch (_) { continue; }
    if (!e || e.id !== s.id || !Number.isFinite(e.at) || !Array.isArray(e.ops)) continue;
    e.docs = s.docs; const prev = byId.get(e.id);
    if (prev) { prev.docs.push(...e.docs); if (e.at < prev.at) { e.docs = prev.docs; byId.set(e.id, e); } } else byId.set(e.id, e); // a retried request: the first copy counts
  }
  const edits = [...byId.values()].filter(e => e.at > after).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  const full = rows.length >= 2000;
  let safe = Infinity;
  if (full) { const last = Date.parse(rows[rows.length - 1].CreatedDate) || 0; safe = oldest ? last - SETTLE_MS - 60000 : 0; } // newest first: nothing older is certain
  return { edits: full ? edits.filter(e => e.at <= safe) : edits, full, safe };
}

/** The plan with every unfolded edit applied, for getPlan. */
async function replay(store, teamId, plan) {
  const cur = Number(plan && plan.editCur) || 0, t = Date.now();
  let j = { edits: [], safe: Infinity }, failed = false;
  try { j = await read(store, teamId, cur, true); } catch (_) { failed = true; /* the full copy still loads; server writers refuse to save it (see getPlan strict) */ }
  const out = applyOps(JSON.parse(JSON.stringify(plan || {})), j.edits.flatMap(e => e.ops));
  const recent = j.edits.filter(e => e.at > t - 120000).map(e => e.id);
  return { plan: out, edits: j.edits.length, recent, oldest: j.edits.length ? j.edits[0].at : 0, readAt: t, safe: j.safe, failed };
}

/** Delete the rows of folded edits (best effort, about 6 s). */
async function remove(store, docs) {
  const sf = store.sf, t0 = Date.now(); let n = 0;
  for (let i = 0; i < docs.length && Date.now() - t0 < 6000; i += 100) {
    const ids = docs.slice(i, i + 100);
    if (typeof sf.request === 'function') { try { await sf.request({ method: 'DELETE', url: '/services/data/v62.0/composite/sobjects?allOrNone=false&ids=' + ids.join(',') }); n += ids.length; continue; } catch (_) { /* one at a time below */ } }
    if (typeof sf.delete !== 'function') break;
    for (let k = 0; k < ids.length && Date.now() - t0 < 6000; k += 8) n += (await Promise.allSettled(ids.slice(k, k + 8).map(d => sf.delete('ContentDocument', d)))).filter(r => r.status === 'fulfilled').length;
  }
  return n;
}

module.exports = { append, read, replay, remove, checkOps, SETTLE_MS, jid };
