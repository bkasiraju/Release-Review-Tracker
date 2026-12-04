#!/usr/bin/env node
'use strict';
/* Tiered test runner (see tests/tiers.json and docs/TESTING.md).
 *   node scripts/test.js            MUST unit tests + unit tests of the files you changed. Every one must pass.  (pre-commit, ~1-2 s)
 *   node scripts/test.js browser    MUST browser flow on a fixture server (before every deploy, ~30 s; needs Playwright)
 *   node scripts/test.js full       Every unit test. Fails only on failures not listed in tests/known-failures.txt.
 *   node scripts/test.js full --update-known   Rewrite tests/known-failures.txt from this run (after fixing or accepting failures).
 */
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), TESTS = path.join(ROOT, 'tests');
const tiers = JSON.parse(fs.readFileSync(path.join(TESTS, 'tiers.json'), 'utf8'));
const KNOWN = path.join(TESTS, 'known-failures.txt');
const mode = process.argv[2] || 'must', allUnit = fs.readdirSync(TESTS).filter(f => f.endsWith('.test.js')).sort();

function changedFiles() {
  // -z: paths are not quoted, and a rename is "new\0old" (the entry after a rename status is its old path).
  const r = spawnSync('git', ['status', '--porcelain', '-z', '--untracked-files=all'], { cwd: ROOT, encoding: 'utf8' });
  if (r.status) return [];
  const out = [], parts = r.stdout.split('\0');
  for (let i = 0; i < parts.length; i++) { const l = parts[i]; if (!l) continue; out.push(l.slice(3)); if (/^[RC]/.test(l)) i++; }
  return out;
}
/** Unit test files that load a changed backend/public module or are themselves changed. */
function affected(files) {
  const mods = files.filter(f => /^(backend|public)\/[^/]+\.js$/.test(f)).map(f => path.basename(f, '.js'));
  const own = files.filter(f => /^tests\/[^/]+\.test\.js$/.test(f)).map(f => path.basename(f));
  const re = mods.length ? new RegExp(`(backend|public)/(${mods.map(m => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(\\.js)?['"]`) : null;
  return allUnit.filter(t => own.includes(t) || (re && re.test(fs.readFileSync(path.join(TESTS, t), 'utf8'))));
}
function run(files) {
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files.map(f => path.join('tests', f))], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
  const out = r.stdout || '', failed = [...out.matchAll(/^not ok \d+ - (.+)$/gm)].map(m => m[1].trim()).filter(n => !/^tests\//.test(n));
  const num = k => Number((out.match(new RegExp(`^# ${k} (\\d+)`, 'm')) || [])[1] || 0);
  return { failed: [...new Set(failed)], pass: num('pass'), fail: num('fail'), out, code: r.status };
}
const t0 = Date.now(), secs = () => ((Date.now() - t0) / 1000).toFixed(1) + ' s';

if (mode === 'must') {
  // MUST files: every test must pass. Good-to-have files that test what you changed: a failure blocks unless it is already listed as known.
  const known = fs.existsSync(KNOWN) ? new Set(fs.readFileSync(KNOWN, 'utf8').split('\n').filter(Boolean)) : new Set();
  const extra = affected(changedFiles()).filter(f => !tiers.must.unit.includes(f));
  const m = run(tiers.must.unit), a = extra.length ? run(extra) : { failed: [], pass: 0, fail: 0, code: 0 };
  const aNew = a.failed.filter(n => !known.has(n)), aOld = a.failed.filter(n => known.has(n));
  if (a.code && !a.failed.length) aNew.push('changed-file test run crashed (exit ' + a.code + ')');
  console.log(`MUST: ${tiers.must.unit.length} files - ${m.pass} passed, ${m.fail} failed`);
  if (extra.length) console.log(`Changed-file tests: ${extra.join(', ')} - ${a.pass} passed, ${a.fail} failed (${aOld.length} already known)`);
  m.failed.forEach(n => console.log('  FAIL ' + n));
  aNew.forEach(n => console.log('  NEW FAIL ' + n));
  aOld.forEach(n => console.log('  known  ' + n));
  if ((m.fail || m.code) && !m.failed.length) console.log(m.out.slice(-3000));
  console.log((m.fail || m.code || aNew.length ? 'BLOCKED' : 'OK') + ' in ' + secs());
  if (m.fail || m.code || aNew.length) process.exit(1);
} else if (mode === 'full') {
  const r = run(allUnit), known = fs.existsSync(KNOWN) ? fs.readFileSync(KNOWN, 'utf8').split('\n').filter(Boolean) : [];
  const fresh = r.failed.filter(n => !known.includes(n)), fixed = known.filter(n => !r.failed.includes(n));
  console.log(`FULL: ${allUnit.length} files - ${r.pass} passed, ${r.fail} failed (${r.fail - fresh.length} already known) in ${secs()}`);
  fresh.forEach(n => console.log('  NEW FAIL ' + n));
  if (fixed.length) console.log(`  ${fixed.length} known failure(s) now pass; run with --update-known to drop them:\n` + fixed.map(n => '    ' + n).join('\n'));
  if (process.argv.includes('--update-known')) { fs.writeFileSync(KNOWN, r.failed.sort().join('\n') + '\n'); console.log('tests/known-failures.txt updated (' + r.failed.length + ').'); }
  else if (fresh.length) process.exit(1);
} else if (mode === 'browser') {
  const fails = [];
  for (const f of tiers.must.browser) {
    const r = spawnSync('python3', [path.join('tests', f)], { cwd: ROOT, stdio: 'inherit', timeout: 240000 });
    if (r.status !== 0) fails.push(f);
  }
  console.log(`MUST browser: ${tiers.must.browser.length - fails.length}/${tiers.must.browser.length} passed in ${secs()}`);
  if (fails.length) { console.log('  FAIL ' + fails.join(', ')); process.exit(1); }
} else { console.error('Usage: node scripts/test.js [must|browser|full [--update-known]]'); process.exit(2); }
