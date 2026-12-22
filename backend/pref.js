'use strict';
// Per-user settings (default team, default planner view, Product Tag per team), kept in the app's settings journal. Only used when the browser blocks localStorage
// (GUS Apps can serve the applet from a sandboxed frame), so the preference still survives a reload.
const SF_ID = /^[a-zA-Z0-9]{15,18}$/;

async function userKey(sf) {
  let id = sf && sf.userId;
  if (!id && sf && typeof sf.identity === 'function') { try { const w = await sf.identity(); id = w.user_id || w.userId; } catch (_) { /* optional */ } }
  if (!SF_ID.test(String(id || ''))) throw new Error('Could not identify the signed-in user.');
  return 'pref-' + id;
}

// Per-user default planner view (Group by and its Outcome options). Only known values are kept.
const VIEW_OK = { group: /^(project|outcome|priority|line|theme|wsowner|eowner|method)$/, ogrp: /^(epics|projects)$/, elabel: /^(goal|theme|name)$/ };
function cleanView(v) {
  if (!v || typeof v !== 'object') return null;
  const o = {};
  for (const k of Object.keys(VIEW_OK)) if (v[k] != null && v[k] !== '') { if (!VIEW_OK[k].test(String(v[k]))) throw new Error('Unknown view setting'); o[k] = String(v[k]); }
  return o.group ? o : null;
}

// Per-user Product Tag per team (r115.44, user 22 Dec 2026: "Keep this as user saved configuration"): { <15-char team id>: "<tag id>[,<tag id>…]" }.
// Each value is the same sorted, deduplicated list of up to 20 GUS ids as the filter; an empty value is not kept. Never shared with other users.
const TEAM15 = /^[a-zA-Z0-9]{15}$/, TAG_ID = /^[a-zA-Z0-9]{15,18}$/, TAG_MAX = 20, TEAMS_MAX = 200;
function cleanTags(v) {
  if (v == null) return {};
  if (typeof v !== 'object' || Array.isArray(v)) throw new Error('Unknown product tag setting');
  const ks = Object.keys(v); if (ks.length > TEAMS_MAX) throw new Error('Too many teams in the product tag setting');
  const o = {};
  for (const k of ks) {
    if (!TEAM15.test(k)) throw new Error('Unknown team in the product tag setting');
    const ps = String(v[k] == null ? '' : v[k]).split(',').map(x => x.trim()).filter(Boolean);
    if (!ps.length) continue;
    if (ps.length > TAG_MAX || !ps.every(x => TAG_ID.test(x))) throw new Error('Unknown product tag');
    o[k] = [...new Set(ps)].sort().join(',');
  }
  return o;
}

async function getPref(sf, store) {
  const doc = await store.get('settings', await userKey(sf));
  const t = doc && doc.defaultTeam;
  let planView = null; try { planView = cleanView(doc && doc.planView); } catch (_) { /* a bad saved value is ignored */ }
  let tags = {}; try { tags = cleanTags(doc && doc.tags); } catch (_) { /* a bad saved value is ignored */ }
  return { defaultTeam: t === 'all' || SF_ID.test(String(t || '')) ? t : null, planView, tags };
}

/** Saves one setting and keeps the others: the default team, or (when `planView` is given, an object or null) only the default planner view,
 *  or (when `tag` is given as {team, value}) only that one team's Product Tag, merged into the saved list (review r115.44: never replace
 *  the whole list from a browser copy, which could be stale or not loaded yet). */
async function setPref(sf, store, defaultTeam, planView, tag) {
  const viewOnly = planView !== undefined, tagOnly = tag !== undefined;
  if (!viewOnly && !tagOnly && defaultTeam !== null && defaultTeam !== 'all' && !SF_ID.test(String(defaultTeam))) throw new Error('Unknown team');
  const view = viewOnly ? cleanView(planView) : undefined;
  let one = null;
  if (tagOnly) { const t = String(tag && tag.team || ''); if (!TEAM15.test(t)) throw new Error('Unknown team in the product tag setting'); one = { t, v: (cleanTags({ [t]: tag.value }))[t] || '' }; }
  for (let i = 0; i < 3; i++) { // a revision clash (two tabs saving) is retried on a fresh read, so the merge never loses the other save
    const key = await userKey(sf), cur = await store.get('settings', key);
    let curTags = {}; try { curTags = cleanTags(cur && cur.tags); } catch (_) { /* dropped */ }
    const next = { defaultTeam: cur && cur.defaultTeam || '', planView: cur && cur.planView || null, tags: curTags };
    if (tagOnly) { const nt = { ...curTags }; if (one.v) nt[one.t] = one.v; else delete nt[one.t]; if (Object.keys(nt).length > TEAMS_MAX) throw new Error('Too many teams in the product tag setting'); next.tags = nt; }
    else if (viewOnly) next.planView = view; else next.defaultTeam = defaultTeam || '';
    try { await store.put('settings', key, next, cur ? cur.revision : null); }
    catch (e) { if (!tagOnly || i === 2 || !/revision|conflict|changed/i.test(String(e && e.message))) throw e; continue; }
    return { defaultTeam: next.defaultTeam || null, planView: next.planView || null, tags: next.tags };
  }
}

module.exports = { getPref, setPref };
