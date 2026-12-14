"""MUST (user, 13 Dec 2026): "If same teams users generate multiple copies of slides ... fetch the deltas everytime you generate the slides,
basically dont generate same slides for every user as it's wastage of tokens have some kind of TTL or cache so that fresh updates are included".
Every Generate reads the GUS evidence again (xs-source). A team whose evidence fingerprint did not change reuses its last AI draft (no AI
call); a team whose evidence changed is written again; "Write fresh with AI" rewrites every team; V1 and V2 keep separate drafts.
Fixture backend only; xs-source and the draft cache are mocked (the backend rules are in tests/exec-slides.test.js)."""
import json, os, socket, subprocess, sys, tempfile, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent
fails = []
def check(ok, what):
    print(('PASS ' if ok else 'FAIL ') + what)
    if not ok: fails.append(what)
def src(team, fp):
    return {'teamId': team, 'wins': '266', 'plans': '268', 'planError': '', 'summaryNote': '', 'workNote': '', 'planFrom': 'plan', 'complete': True, 'fp': fp,
            'winReleases': ['T 266'], 'planReleases': ['T 268'],
            'winsEpics': [{'id': 'a3QEE00000UPD01AAA', 'name': 'Updated epic', 'health': 'Completed', 'priority': '', 'project': '', 'release': 'T 266', 'update': 'Shipped the queue upgrade to all regions. Message delivery for every tenant now runs on the new queue with no downtime. All four work items are DONE, including the rollout.', 'pathToGreen': '', 'goal': '', 'ai': None, 'work': None}],
            'planEpics': [{'rank': 1, 'id': 'p2', 'gusId': '', 'name': 'Team plan epic', 'smartGoal': 'Deliver outcome.', 'priority': '', 'line': 'ATL', 'outcome': '', 'project': '', 'release': 'T 268'},
                          {'rank': 2, 'id': 'p3', 'gusId': '', 'name': 'Bare plan epic', 'smartGoal': '', 'priority': '', 'line': 'ATL', 'outcome': '', 'project': '', 'release': 'T 268', 'ws': ['Investigate platform limits', 'Review the async API']}]}
V1 = {'wins': [{'lead': 'Faster queue', 'text': 'The queue upgrade now runs in all regions.'}], 'plans': [{'lead': 'Next tier', 'text': 'Deliver outcome.'}], 'dependencies': [], 'risks': []}
V2 = {'wins': [{'theme': 'Platform', 'cards': [{'icon': '🚀', 'epic': 'Updated epic', 'title': 'Queue upgrade', 'tag': '', 'stat': {'v': '', 'l': ''}, 'bullets': [{'ic': '🚀', 'text': 'Shipped the queue upgrade to all regions, thanks @jdoe.'}]}]}], 'priorities': [{'theme': 'Next', 'cards': [{'icon': '🎯', 'rank': 1, 'epic': 'Team plan epic', 'title': 'Team plan epic', 'tag': '', 'stat': {'v': '', 'l': ''}, 'bullets': [{'ic': '🎯', 'text': 'This epic covers delivering the outcome the plan describes for every tenant next release across all regions, partner orgs and sandboxes with qualified findings…'}]},
    {'icon': '🎯', 'rank': 2, 'epic': 'Bare plan epic', 'title': 'Bare plan epic', 'tag': '', 'stat': {'v': '', 'l': ''}, 'bullets': []}]}]}
with tempfile.TemporaryDirectory() as tmp:
    data = Path(tmp) / 'd.json'
    data.write_text(subprocess.check_output(['node', '-e', 'process.stdout.write(JSON.stringify(require("./scripts/fixture").seed()))'], cwd=ROOT).decode())
    with socket.socket() as s: s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]
    srv = subprocess.Popen(['node', 'server.js', '--fixture'], cwd=ROOT, env={**os.environ, 'PORT': str(port), 'CFS_FIXTURE_FILE': str(data)}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        srv.stdout.readline(); threading.Thread(target=lambda: [None for _ in srv.stdout], daemon=True).start()
        with sync_playwright() as p:
            b = p.chromium.launch(); pg = b.new_context(viewport={'width': 1400, 'height': 1000}).new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            fps, cache, reads, puts = {}, {}, [], []
            def route(r):
                d = json.loads(r.request.post_data or '{}')
                if d.get('action') == 'xs-source':
                    t = d['teamId']; reads.append(t); out = src(t, fps[t]); c = cache.get((d.get('fmt'), t))
                    if c and c['fp'] == fps[t] and c['rv'] == d.get('rv'): out['cached'] = {'draft': c['draft'], 'at': '2026-12-13T10:00:00Z', 'by': 'Test User'}
                    r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': out})); return
                if d.get('action') == 'xs-draft-put':
                    puts.append(d); cache[(d['fmt'], d['teamId'])] = {'fp': d['fp'], 'rv': d['rv'], 'draft': d['draft']}
                    r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': {'saved': True}})); return
                r.continue_()
            pg.route('**/*handler*', route); pg.route('https://avatars.slack-edge.com/**', lambda r: r.abort())
            pg.goto(f'http://127.0.0.1:{port}/'); pg.wait_for_function('window.Hub && Hub.teams && Hub.teams.length>=2', timeout=20000)
            ids = pg.evaluate("Hub.teams.slice(0,2).map(t=>t.Id)"); A, B = ids
            for t in ids: fps[t] = 'a' * 64
            pg.evaluate("Hub.go('xslides')"); pg.wait_for_function('window.RI_XS && !RI_XS.busy', timeout=15000)
            pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids)); pg.wait_for_function('!RI_XS.busy', timeout=15000)
            pg.evaluate("""(a)=>{window._calls=0;window.AppletAI={isAvailable:()=>true,complete:async(k,o)=>{if(/one slide of an executive release readout|slides of an executive review deck/.test(o.systemPromptOverride))window._calls++;   // slide prompts only: other pages of the app make their own AI calls
              if(/wins of an executive release review/.test(o.systemPromptOverride)){window._wcalls=(window._wcalls||0)+1;return {text:JSON.stringify(window._w2||{wins:[]})};}
              return {text:JSON.stringify(/one slide of an executive release readout/.test(o.systemPromptOverride)?a[0]:(window._v2||a[1]))};}}}""", [V1, V2])
            seen = {}
            def gen(ver, fresh=False, choice='cache'):
                n0 = len(puts); seen.clear()
                pg.click('#xs-gen'); pg.wait_for_selector('.xs-pick', timeout=5000); pg.check(f'.xs-pick input[value="{ver}"]')
                if fresh: pg.check('#xs-pk-fresh')
                pg.click('[data-pk="1"]')
                try:
                    pg.wait_for_selector('.hub-confirm-ov [data-hc="1"]', timeout=1500); pg.click('.hub-confirm-ov [data-hc="1"]')
                except Exception: pass
                try:
                    pg.wait_for_selector('.xs-cache [data-cc]', timeout=4000); seen['text'] = pg.inner_text('.xs-cache')
                    seen['cf'] = pg.evaluate("document.querySelectorAll('.xs-cache tbody tr').length===document.querySelectorAll('.xs-cache tbody tr td:first-child:not(:empty)').length && !document.querySelector('.xs-cache input')")
                    if not seen.get('shot'): pg.screenshot(path=str(Path(tmp) / 'xs-cache-dialog.png')); seen['shot'] = 1
                    seen['focus'] = pg.evaluate("document.activeElement&&document.activeElement.dataset.cc")
                    if choice == 'cancel':
                        pg.keyboard.press('Escape'); pg.wait_for_function("!RI_XS.busy", timeout=10000); pg.wait_for_timeout(200)
                        return pg.evaluate('window._calls'), len(puts) - n0
                    pg.click(f'.xs-cache [data-cc="{choice}"]')
                except Exception: pass
                pg.wait_for_function("!RI_XS.busy && RI_XS.deck && !RI_XS.dirty", timeout=30000); pg.wait_for_timeout(300)
                return pg.evaluate('window._calls'), len(puts) - n0
            c1, p1 = gen('v1')
            check('text' not in seen, 'first Generate: no saved drafts, so no cache question')
            check(c1 == 2 and p1 == 2, f'first Generate: AI writes both teams and their drafts are cached (calls {c1}, cached {p1})')
            r0 = len(reads); c2, p2 = gen('v1'); txt = pg.evaluate("document.body.innerText")
            w = pg.evaluate("RI_XS.deck.slides.filter(s=>s.kind==='team').map(s=>s.wins).join(' ')")
            check(len(reads) - r0 == 2, 'every Generate reads GUS again for each team (the deltas)')
            t = seen.get('text', '')
            check('Saved slides found' in t and '2026' in t and 'Test User' in t and 'ago' in t and seen.get('focus') == 'cache' and seen.get('cf'), f'Regenerate asks: cache found, with date, time, age and who generated it; Use cached is the default ({t!r})')
            check(c2 == c1 and p2 == 0 and '2 reused' in txt and 'Faster queue' in w, f'same evidence: no AI call, the cached draft is on the slides (calls {c2 - c1}, puts {p2}, reused {"2 reused" in txt}, {w[:90]!r})')
            fps[A] = 'b' * 64; c3, p3 = gen('v1')
            t = seen.get('text', '')
            check(c3 - c2 == 1 and p3 == 1, f'a GUS change on one team rewrites that team only (calls {c3 - c2})')
            check('GUS changed' in t, 'the question names the team whose GUS changed (written again either way)')
            dk = pg.evaluate("JSON.stringify(RI_XS.deck)"); cx, _ = gen('v1', choice='cancel')
            check(cx == c3 and pg.evaluate("JSON.stringify(RI_XS.deck)") == dk and 'cancelled' in pg.evaluate("document.body.innerText"), 'Cancel on the cache question leaves the slides as they were (no AI call)')
            r1 = len(reads); cf, pf = gen('v1', choice='fresh')
            check(len(reads) - r1 == 4, f'"Fetch new updates" reads GUS once more before rewriting (reads {len(reads) - r1})')
            check(cf - c3 == 2 and pf == 2, f'"Fetch new updates and rewrite" writes every team again from GUS (calls {cf - c3})')
            c3 = cf
            c4, _ = gen('v1', fresh=True)
            check('text' not in seen, '"Write fresh with AI" ticked: no cache question')
            check(c4 - c3 == 2, f'"Write fresh with AI" rewrites every team (calls {c4 - c3})')
            c5, p5 = gen('v2')
            check(c5 - c4 == 2 and p5 == 2, f'V2 has its own drafts: first V2 Generate calls the AI (calls {c5 - c4})')
            c6, _ = gen('v2')
            check(c6 == c5 and 'Saved slides found' in seen.get('text', ''), f'V2 asks too, and Use cached makes no AI call (calls {c6 - c5})')
            body = pg.evaluate("RI_XS.deck.slides.filter(s=>s.kind==='x2cards').flatMap(s=>s.cards||[]).filter(c=>c.title==='Queue upgrade').map(c=>c.body).join(' | ')")
            check(body.count('<li') >= 2 and 'no downtime' in body, f'a one-bullet AI tile is topped up from its own epic in GUS ({body[:160]!r})')
            check('@' not in body and 'jdoe' not in body, 'no @mention or team member on a V2 tile')
            pri = pg.evaluate("RI_XS.deck.slides.filter(s=>s.kind==='x2cards'&&/Priorities/.test(s.title)).flatMap(s=>s.cards||[]).map(c=>[c.title,c.body])")
            bare = [b for t, b in pri if t == 'Bare plan epic']
            check(bare and '<li' in bare[0] and 'Planned work' in bare[0], f'a priority with no goal or outcome is never an empty tile: its workstreams are shown ({bare[:1]!r})')
            allb = pg.evaluate("RI_XS.deck.slides.filter(s=>s.kind==='x2cards').flatMap(s=>s.cards||[]).map(c=>c.body).join(' ')")
            check('…' not in allb and '...' not in allb, 'no tile text is cut off with an ellipsis')
            check('DONE' not in allb and 'work items' not in allb, f'no tile reports work-item counts or tracker status (user, 14 Dec 2026) ({allb[:160]!r})')
            pb = ' '.join(b for _, b in pri)
            check('This initiative covers' in pb and not __import__('re').search(r'\bepic\b', pb, 2), f'priority bullets are goal-driven, with no "epic" wording ({pb[:200]!r})')
            fps[A] = 'c' * 64; pg.evaluate("window._v2={wins:[],priorities:[]}"); c7, p7 = gen('v2')
            check(c7 - c6 == 1 and p7 == 0, f'a V2 reply that fails the checks is not cached (calls {c7 - c6}, cached {p7})')
            c8, _ = gen('v2'); check(c8 - c7 == 1, f'so the next Generate asks the AI again instead of reusing the fallback (calls {c8 - c7})')
            # user, 14 Dec 2026 ("I want updates like in v1"): V2 wins that fail the checks are asked again with the V1 rules, never the raw GUS summary
            fps[A] = 'd' * 64; pg.evaluate("(p)=>{window._v2={wins:[],priorities:p};window._wcalls=0;window._w2={wins:[{epic:'Updated epic',icon:'🚀',title:'Queue upgrade everywhere',bullets:[{ic:'🚀',text:'The team moved message delivery for every tenant onto the new queue with no downtime.'},{ic:'📈',text:'The queue upgrade now runs in all regions, giving every tenant the same delivery path.'}]}]}}", V2['priorities']); gen('v2')
            wb = pg.evaluate("RI_XS.deck.slides.filter(s=>s.kind==='x2cards'&&/Accomplishments/.test(s.title)).flatMap(s=>s.cards||[]).map(c=>c.title+' '+c.body).join(' | ')")
            check(pg.evaluate('window._wcalls') >= 1 and 'Queue upgrade everywhere' in wb and 'The team moved message delivery' in wb and 'DONE' not in wb, f'V2 wins that fail the checks are written again with the V1 rules, in the third person ({wb[:160]!r})')
            pg.evaluate("window._v2=null;window._w2=null")
            check(not errs, f'no page errors ({errs[:1]})')
            b.close()
    finally:
        srv.kill()
sys.exit(1 if fails else 0)
