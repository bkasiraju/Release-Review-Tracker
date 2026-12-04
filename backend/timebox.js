'use strict';
/** p, or `late` after ms (an Error is thrown, anything else is returned). The timer is always cleared, so finished requests leave nothing running. */
function timebox(p, ms, late) {
  let t;
  const limit = new Promise((res, rej) => { t = setTimeout(() => (late instanceof Error ? rej(late) : res(late)), ms); });
  return Promise.race([Promise.resolve(p), limit]).finally(() => clearTimeout(t));
}
module.exports = { timebox };
