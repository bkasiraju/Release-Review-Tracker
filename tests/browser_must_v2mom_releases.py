"""MUST (user, 15 Dec 2026): "When multiple teams are selected, releases can be multiple and all previous and current releases must be selected.
User must be able to tick or untick if any releases are not needed/correct and based on this the V2MOM updates must be generated."
V2MOM Updates with several teams: the Release field is a checklist (#v2-rels-btn / #v2-rels-pop) of every release of those teams; previous and
current releases are ticked, a future release (all its review months after the review month) is not. Ticking and unticking changes the epics in
scope at once, and Generate sends only the ticked releases. One team keeps the single Release select. Fixture backend only."""
import copy, json, os, socket, subprocess, sys, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent
fails = []
def check(ok, what):
    print(('PASS ' if ok else 'FAIL ') + what)
    if not ok: fails.append(what)
seed = json.loads(subprocess.check_output(['node', '-e', 'process.stdout.write(JSON.stringify(require("./scripts/fixture").seed()))'], cwd=ROOT))
k0 = next(k for k in seed['docs'] if k.startswith('release:')); base = seed['docs'].pop(k0); eps = base['epicIds']
RELS = [('11111111-1111-4111-8111-111111111111', 'Release 266 · CFS', ['2026-09', '2026-10', '2026-11'], eps[0:2]),
        ('22222222-2222-4222-8222-222222222222', 'Release 268 · CFS', ['2026-12', '2027-01', '2027-02'], eps[2:4]),
        ('33333333-3333-4333-8333-333333333333', 'MQ 268 Planned Release', ['2026-11', '2026-12'], eps[4:5]),
        ('44444444-4444-4444-8444-444444444444', 'Release 270 · CFS', ['2027-03', '2027-04'], eps[5:6])]
for i, (rid, name, months, ids) in enumerate(RELS):
    r = copy.deepcopy(base); r.update(id=rid, name=name, months=months, epicIds=ids, inputLinks='\n'.join(ids), updatedAt='2026-12-0%dT00:00:00Z' % (i + 1)); seed['docs']['release:' + rid] = r
with tempfile.TemporaryDirectory() as tmp:
    data = Path(tmp) / 'd.json'; data.write_text(json.dumps(seed))
    with socket.socket() as s: s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]
    srv = subprocess.Popen(['node', 'server.js', '--fixture'], cwd=ROOT, env={**os.environ, 'PORT': str(port), 'CFS_FIXTURE_FILE': str(data)}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        srv.stdout.readline()
        with sync_playwright() as p:
            b = p.chromium.launch(); pg = b.new_context(viewport={'width': 1600, 'height': 1000}).new_page(); errs, plans = [], []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.on('request', lambda r: plans.append(json.loads(r.post_data or '{}')) if r.method == 'POST' and 'executive-plan' in (r.post_data or '') else None)
            pg.add_init_script("localStorage.setItem('ri.reviewMonth','2026-12');window.AppletAI={isAvailable:()=>true,complete:async()=>({text:'Reliability validation is progressing for every region.'})};")
            pg.goto(f'http://127.0.0.1:{port}/#/status'); pg.wait_for_function('window.Hub && Hub.teams && Hub.teams.length>=2', timeout=20000)
            pg.wait_for_selector('#v2-release option', state='attached', timeout=20000)
            ids = pg.evaluate("Hub.teams.filter(t=>t.Id!=='all').slice(0,3).map(t=>t.Id)")
            pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids)); pg.wait_for_timeout(400)
            revSel = pg.evaluate("[...document.querySelectorAll('#release-select option:checked')].map(o=>o.value)")
            check(pg.is_visible('#v2-rels-btn') and pg.is_hidden('#v2-release'), 'several teams: the Release field is a checklist, not the single select')
            check(pg.inner_text('#v2-rels-btn').strip() == '3 of 4 releases', f'previous and current releases are ticked by default ({pg.inner_text("#v2-rels-btn")!r})')
            st = pg.inner_text('#executive-status')
            check('5 epics are planned' in st and '270' not in st, f'the epics of the ticked releases are in scope ({st[:120]!r})')
            pg.click('#v2-rels-btn'); pg.wait_for_selector('#v2-rels-pop:not(.hidden)')
            rows = pg.evaluate("[...document.querySelectorAll('#v2-rels-pop .v2-rels-opt')].map(l=>[l.querySelector('span').textContent,l.querySelector('input').checked,!!l.querySelector('em')])")
            want = {'Release 266 · CFS': (True, False), 'Release 268 · CFS': (True, False), 'MQ 268 Planned Release': (True, False), 'Release 270 · CFS': (False, True)}
            check(len(rows) == 4 and all(want.get(n) == (c, f) for n, c, f in rows), f'every release of the teams is listed; only the future one is unticked and marked Future ({rows})')
            check(pg.evaluate("document.activeElement && document.activeElement.matches('#v2-rels-pop input')"), 'opening the list moves focus to the first release')
            pg.uncheck('#v2-rels-pop input[data-v2rel="11111111-1111-4111-8111-111111111111"]'); pg.wait_for_timeout(300)
            st = pg.inner_text('#executive-status')
            check(pg.inner_text('#v2-rels-btn').strip() == '2 of 4 releases' and '3 epics are planned' in st and '266' not in st, f'unticking a release takes its epics out at once ({st[:120]!r})')
            check(pg.is_visible('#v2-rels-pop'), 'the list stays open while ticking')
            pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
            check(pg.is_hidden('#v2-rels-pop') and pg.evaluate("document.activeElement.id") == 'v2-rels-btn', 'Escape closes the list and returns focus to the button')
            plans.clear()
            # r115.38: tick a release the moment Generate starts: the run keeps the set it started with and the list is locked
            pg.evaluate("""(()=>{const b=document.getElementById('v2-rels-btn');window.__lk=[];new MutationObserver(()=>__lk.push(b.disabled)).observe(b,{attributes:true});
              document.getElementById('generate-executive').click();const i=document.querySelector('#v2-rels-pop input[data-v2rel="11111111-1111-4111-8111-111111111111"]');i.checked=true;i.dispatchEvent(new Event('change',{bubbles:true}));window.__lbl=b.textContent.trim();window.__box=document.querySelector('#v2-rels-pop input[data-v2rel="11111111-1111-4111-8111-111111111111"]').checked;})()""")
            pg.wait_for_function("!document.querySelector('#generate-executive').disabled && document.querySelector('#method-summary .v2u')", timeout=60000)
            sent = {x for q in plans for x in (q.get('releaseIds') or [])}
            check(plans and sent == {'22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'}, f'Generate consolidates only the ticked releases ({sorted(sent)})')
            lk = pg.evaluate("[__lk.includes(true), document.getElementById('v2-rels-btn').disabled, __lbl, document.getElementById('v2-rels-btn').textContent.trim(), __box, document.querySelector('#v2-rels-pop input[data-v2rel=\"11111111-1111-4111-8111-111111111111\"]').checked]")
            check(lk[0] and not lk[1] and lk[2] == '2 of 4 releases' and lk[3] == '2 of 4 releases' and lk[4] is False and lk[5] is False, f'a tick during Generate is ignored, its box is reset and the list is locked until it ends ({lk})')
            pg.click('#v2-rels-btn'); pg.click('#v2-rels-pop [data-v2rels="all"]'); pg.wait_for_timeout(300)
            check(pg.inner_text('#v2-rels-btn').strip() == 'All 4 releases' and '6 epics are planned' in pg.inner_text('#executive-status'), 'Select all ticks the future release too')
            pg.click('#v2-rels-pop [data-v2rels="none"]'); pg.wait_for_timeout(300)
            check(pg.inner_text('#v2-rels-btn').strip() == 'Select releases', 'Clear all unticks every release')
            pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
            # the same [data-do] button an epic drawer shows; app.js is wrapped, so drive it through the page's click delegation
            n0 = len(errs)
            ok0 = pg.evaluate("(()=>{const b=document.createElement('button');b.dataset.do='edit-mapping';b.dataset.id=%s;document.getElementById('executive-panel').appendChild(b);b.click();b.remove();return true;})()" % json.dumps(eps[0])); pg.wait_for_timeout(400)
            ok0 = (len(errs) == n0 and pg.evaluate("!!document.querySelector('.drawer-body')")) or errs[n0:]
            check(ok0 is True, f'no release ticked: the mapping editor still opens for an epic ({ok0})')
            pg.click('.drawer [data-do="close"]'); pg.wait_for_selector('#overlay', state='hidden', timeout=5000); pg.click('#v2-rels-btn')
            pg.mouse.click(5, 5); pg.wait_for_timeout(150); check(pg.is_hidden('#v2-rels-pop'), 'a click outside closes the list')
            pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids[0])); pg.wait_for_timeout(400)
            check(pg.is_hidden('#v2-relf') and pg.is_visible('#v2-release'), 'one team: the single Release select comes back')
            pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids)); pg.wait_for_timeout(400)
            check(pg.inner_text('#v2-rels-btn').strip() == '3 of 4 releases', 'a new team scope starts again from previous and current releases')
            pg.evaluate("Hub.go('epics')"); pg.wait_for_timeout(600)
            now = pg.evaluate("[...document.querySelectorAll('#release-select option:checked')].map(o=>o.value)")
            check(pg.is_hidden('#executive-panel') and pg.is_visible('#table-card') and now == revSel, f'the Review page keeps its own release selection ({revSel} -> {now})')
            check(not errs, f'no page errors ({errs[:1]})')
            b.close()
    finally:
        srv.kill()
sys.exit(1 if fails else 0)
