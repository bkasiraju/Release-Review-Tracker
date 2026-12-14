"""MUST (user, 13 Dec 2026): "When I select all 6 teams ... and click Generate Slides, no content appears", and "if there are no monthly
updates, can the AI summarised updates based on epic and work items and status ... summarise the updates for the slides per team".
With several teams picked, Generate gives every team its own slide. An epic with no monthly update and no saved AI summary is summarised
from its GUS work items and their status (V1 and V2, no-AI draft). A team with no matching release says so instead of an empty bullet.
Fixture backend only; the GUS evidence (xs-source) is mocked."""
import json, os, socket, subprocess, sys, tempfile, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent
fails = []
def check(ok, what):
    print(('PASS ' if ok else 'FAIL ') + what)
    if not ok: fails.append(what)
def src(team, kind):
    base = {'teamId': team, 'wins': '266', 'plans': '268', 'planError': '', 'summaryNote': '', 'workNote': ''}
    if kind == 'quiet':   # "266 - CARE" style release, epics with work items only
        w = {'total': 3, 'closed': 1, 'inProgress': 1, 'closedTitles': ['Ship the cache tier'], 'openTitles': ['Tune connection limits']}
        return {**base, 'winReleases': ['266 - CARE'], 'planReleases': ['268 - CARE'],
                'winsEpics': [{'id': 'a3QEE00000QUI01AAA', 'name': 'Quiet epic', 'health': 'On Track', 'priority': '', 'project': '', 'release': '266 - CARE', 'update': '', 'pathToGreen': '', 'ai': None, 'work': w},
                              {'id': 'a3QEE00000QUI02AAA', 'name': 'Silent epic', 'health': 'Not Started', 'priority': '', 'project': '', 'release': '266 - CARE', 'update': '', 'pathToGreen': '', 'ai': None, 'work': {'total': 2, 'closed': 0, 'inProgress': 0, 'closedTitles': [], 'openTitles': []}}],
                'planEpics': [{'rank': 1, 'id': 'p1', 'gusId': '', 'name': 'Care plan epic', 'smartGoal': 'Deliver the next tier.', 'priority': '', 'line': 'ATL', 'outcome': '', 'project': '', 'release': '268 - CARE'}]}
    if kind == 'none':
        return {**base, 'winReleases': [], 'planReleases': [], 'winsEpics': [], 'planEpics': []}
    return {**base, 'winReleases': ['T 266'], 'planReleases': ['T 268'],
            'winsEpics': [{'id': 'a3QEE00000UPD01AAA', 'name': 'Updated epic', 'health': 'Completed', 'priority': '', 'project': '', 'release': 'T 266', 'update': 'Shipped the queue upgrade to all regions.', 'pathToGreen': '', 'ai': None, 'work': None}],
            'planEpics': [{'rank': 1, 'id': 'p2', 'gusId': '', 'name': 'Team plan epic', 'smartGoal': 'Deliver outcome.', 'priority': '', 'line': 'ATL', 'outcome': '', 'project': '', 'release': 'T 268'}]}
with tempfile.TemporaryDirectory() as tmp:
    data = Path(tmp) / 'd.json'
    data.write_text(subprocess.check_output(['node', '-e', 'process.stdout.write(JSON.stringify(require("./scripts/fixture").seed()))'], cwd=ROOT).decode())
    with socket.socket() as s: s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]
    srv = subprocess.Popen(['node', 'server.js', '--fixture'], cwd=ROOT, env={**os.environ, 'PORT': str(port), 'CFS_FIXTURE_FILE': str(data)}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        srv.stdout.readline(); threading.Thread(target=lambda: [None for _ in srv.stdout], daemon=True).start()
        with sync_playwright() as p:
            b = p.chromium.launch(); pg = b.new_context(viewport={'width': 1400, 'height': 1000}).new_page(); errs = []; asked = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            kinds = {}
            def route(r):
                d = json.loads(r.request.post_data or '{}')
                if d.get('action') == 'xs-source':
                    asked.append(d['teamId']); r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': src(d['teamId'], kinds.get(d['teamId'], 'upd'))})); return
                r.continue_()
            pg.route('**/*handler*', route); pg.route('https://avatars.slack-edge.com/**', lambda r: r.abort())
            pg.goto(f'http://127.0.0.1:{port}/'); pg.wait_for_function('window.Hub && Hub.teams && Hub.teams.length>=2', timeout=20000)
            ids = pg.evaluate("Hub.teams.slice(0,3).map(t=>t.Id)"); Q, N = ids[0], ids[1]; kinds[Q] = 'quiet'; kinds[N] = 'none'; U = ids[2] if len(ids) > 2 else None
            pg.evaluate("Hub.go('xslides')"); pg.wait_for_function('window.RI_XS && !RI_XS.busy', timeout=15000)
            pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids)); pg.wait_for_function('!RI_XS.busy', timeout=15000)
            check(sorted(pg.evaluate("RI_XS.teams")) == sorted(ids), 'several teams picked in the TEAM picker -> the slides use exactly those teams')
            pg.evaluate("window.AppletAI={isAvailable:()=>false,complete:async()=>{throw Error('off')}}")   # the no-AI draft: what the GUS evidence alone gives
            pg.click('#xs-gen'); pg.wait_for_selector('.xs-pick', timeout=5000); pg.click('[data-pk="1"]')
            pg.wait_for_function("!RI_XS.busy && RI_XS.deck && RI_XS.deck.slides.length>=%d" % (len(ids) + 1) + "", timeout=30000)
            sl = pg.evaluate("RI_XS.deck.slides.filter(s=>s.kind==='team').map(s=>({t:s.teamId,w:s.wins,p:s.plans}))"); by = {x['t']: x for x in sl}
            check(sorted(asked) == sorted(ids) and len(sl) == len(ids), f'every picked team gets its own slide ({len(sl)} of {len(ids)})')
            if U: check('Shipped the queue upgrade' in by[U]['w'], 'a team with monthly updates: wins from the update')
            q = by[Q]['w']
            check('Quiet epic' in q and 'Delivered Ship the cache tier.' in q and 'work items' not in q.split('Silent')[0] and 'Care plan epic' in by[Q]['p'],
                  f'an epic with no update and no AI summary is summarised from its work items and status; a "266 - CARE" release team gets content ({q[:160]!r})')
            check('⚠️ Review: Silent epic' in q and 'GUS health Not Started; no GUS update or work-item movement yet. Please review and update in GUS if required.' in q,
                  f'an epic with no evidence stays on the slide, marked for the team to review and update (user, 13 Dec 2026) ({q[-220:]!r})')
            n = by[N]
            check('No GUS release with 266 in its name for this team' in n['w'] and 'No GUS release with 268 in its name and no planner epics for it yet' in n['p'], f'a team with no matching release says why, not an empty bullet ({n["w"][:120]!r})')
            # V2 executive review: the same work-item fallback
            pg.click('#xs-gen'); pg.wait_for_selector('.xs-pick', timeout=5000); pg.check('.xs-pick input[value="v2"]'); pg.click('[data-pk="1"]')
            pg.wait_for_function("!RI_XS.busy && RI_XS.deck && RI_XS.deck.format==='v2'", timeout=30000)
            v2 = pg.evaluate("RI_XS.deck.slides.filter(s=>s.kind==='x2cards'&&s.teamId===%s).map(s=>s.cards.map(c=>c.title+' '+c.body).join(' ')).join(' ')" % json.dumps(Q))
            check('Quiet epic' in v2 and 'The team shipped the cache tier' in v2 and 'The team is now tuning connection limits' in v2, f'V2: the accomplishment card for that epic comes from its work items ({v2[:200]!r})')
            rv = pg.evaluate("RI_XS.deck.slides.filter(s=>s.kind==='x2cards'&&s.teamId===%s).flatMap(s=>s.cards).filter(c=>/Review and update in GUS/.test(c.title)).map(c=>c.title+' '+c.body).join(' ')" % json.dumps(Q))
            check('Review and update in GUS (1)' in rv and 'Silent epic' in rv and 'review and update if required' in rv, f'V2: a "Review and update in GUS" card lists the epic with no evidence ({rv[:200]!r})')
            check(not errs, f'no page errors ({errs[:1]})')
            b.close()
    finally:
        srv.kill()
sys.exit(1 if fails else 0)
