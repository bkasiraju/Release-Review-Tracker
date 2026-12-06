'use strict';
// Per-user default team, kept in the app's settings journal. Only used when the browser blocks localStorage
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

async function getPref(sf, store) {
  const doc = await store.get('settings', await userKey(sf));
  const t = doc && doc.defaultTeam;
  let planView = null; try { planView = cleanView(doc && doc.planView); } catch (_) { /* a bad saved value is ignored */ }
  return { defaultTeam: t === 'all' || SF_ID.test(String(t || '')) ? t : null, planView };
}

/** Saves the default team, or (when `planView` is given, an object or null) only the default planner view; the other setting is kept. */
async function setPref(sf, store, defaultTeam, planView) {
  const viewOnly = planView !== undefined;
  if (!viewOnly && defaultTeam !== null && defaultTeam !== 'all' && !SF_ID.test(String(defaultTeam))) throw new Error('Unknown team');
  const view = viewOnly ? cleanView(planView) : undefined;
  const key = await userKey(sf), cur = await store.get('settings', key);
  const next = { defaultTeam: cur && cur.defaultTeam || '', planView: cur && cur.planView || null };
  if (viewOnly) next.planView = view; else next.defaultTeam = defaultTeam || '';
  await store.put('settings', key, next, cur ? cur.revision : null);
  return { defaultTeam: next.defaultTeam || null, planView: next.planView || null };
}

module.exports = { getPref, setPref };
