'use strict';
// Live GUS (SOQL) allows a field alias only on an aggregate expression ("only aggregate expressions use field aliasing"); the test backend accepts it, so check the source.
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
test('backend SOQL never aliases a plain field', () => {
  const dir = path.join(__dirname, '..', 'backend'), bad = [];
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of src.matchAll(/SELECT\s+([^`'"]*?)\s+FROM\s([^`]*)/g)) {
      if (/GROUP BY/i.test(m[2])) continue; // grouped fields may carry an alias
      for (const col of m[1].split(',')) {
        const c = col.trim();
        if (/^[A-Za-z_][\w.]*\s+[A-Za-z_]\w*$/.test(c) && !/^(toLabel|COUNT|SUM|MAX|MIN|AVG)\b/i.test(c)) bad.push(f + ': ' + c);
      }
    }
  }
  assert.deepStrictEqual(bad, []);
});
