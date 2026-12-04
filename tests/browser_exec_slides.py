"""Executive Slides browser flow (good-to-have; run on any Executive Slides change: `python3 tests/browser_exec_slides.py`).
Fixture server only (never production); the GUS evidence (xs-source) is synthetic. Checks:
  1. the page shows no Release Health metrics / release epics table, and no "Open in GUS" / V2MOM bar (that bar is Planner + Review only)
  2. Generate drafts the slides on the readout template (title, team slides, Thank you) and saves them for everyone straight away
  3. long panel text shrinks to fit; an edit + Save survives leaving and reopening the page
  4. Download PowerPoint gives a widescreen .pptx built from the template parts: every part parses, every relationship resolves,
     the edited text, the panel headers and the template pictures are in it
  5. leaving the page while presenting ends the presentation (Present works again)
Exits non-zero on the first failure."""
import io, json, os, re, socket, subprocess, tempfile, threading, zipfile, posixpath
from pathlib import Path
from xml.etree import ElementTree as ET
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

def check(ok, what):
    print(('PASS ' if ok else 'FAIL ') + what)
    if not ok: raise SystemExit(1)

def src(team):
    return {'teamId': team, 'wins': '266', 'plans': '268', 'winReleases': ['T 266'], 'planReleases': ['T 268'], 'planError': '', 'summaryNote': '',
            'winsEpics': [{'id': 'a3QEE00000000%02dAAA' % i, 'name': '[T 266] Win epic %d' % i, 'health': 'Completed' if i % 2 else 'On Track', 'priority': '', 'project': '', 'release': 'T 266',
                           'update': 'Shipped capability %d to all regions. It depends on the partner team for rollout.' % i, 'pathToGreen': '',
                           'ai': {'headline': 'Capability %d is live in every region with lower latency.' % i, 'accomplishments': ['did %d' % i], 'inProgress': [], 'planForward': [], 'learnings': [], 'generatedAt': ''}}
                          for i in range(1, 7)],
            'planEpics': [{'rank': i, 'id': 'p%d' % i, 'gusId': '', 'name': 'Plan epic %d' % i, 'smartGoal': 'Deliver outcome %d by the release.' % i, 'priority': '', 'line': 'ATL', 'outcome': '', 'project': '', 'release': 'T 268'} for i in range(1, 5)]}

with tempfile.TemporaryDirectory() as tmp:
    data = Path(tmp) / 'd.json'
    data.write_text(subprocess.check_output(['node', '-e', 'process.stdout.write(JSON.stringify(require("./scripts/fixture").seed()))'], cwd=ROOT).decode())
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]
    srv = subprocess.Popen(['node', 'server.js', '--fixture'], cwd=ROOT, env={**os.environ, 'PORT': str(port), 'CFS_FIXTURE_FILE': str(data)}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        srv.stdout.readline()
        threading.Thread(target=lambda: [None for _ in srv.stdout], daemon=True).start()
        with sync_playwright() as p:
            browser = p.chromium.launch(); errors = []
            page = browser.new_context(viewport={'width': 1400, 'height': 1000}, accept_downloads=True).new_page()
            page.on('pageerror', lambda e: errors.append(str(e)))
            def route(r):
                d = json.loads(r.request.post_data or '{}')
                if d.get('action') == 'xs-source':
                    r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': src(d['teamId'])}))
                else:
                    r.continue_()
            page.route('**/*handler*', route)
            page.goto(f'http://127.0.0.1:{port}/'); page.wait_for_function('window.Hub && Hub.teams && Hub.teams.length', timeout=20000)
            bar = "(()=>{const e=document.getElementById('gus-links');return !!e&&!e.hidden&&e.offsetParent!==null;})()"
            hid = "(()=>{const e=document.getElementById('gus-links');return !e||e.hidden;})()"
            seen = {}
            for pid in ('home', 'sprints', 'audit', 'plan', 'epics'):
                page.evaluate("Hub.go('%s')" % pid); page.wait_for_timeout(500); seen[pid] = page.evaluate(hid)
            check(seen['home'] and seen['sprints'] and seen['audit'] and not seen['plan'] and not seen['epics'], 'Open in GUS / V2MOM bar is kept for Planning + Review only %s' % seen)
            page.evaluate("Hub.go('xslides')"); page.wait_for_function('!RI_XS.busy', timeout=15000); page.wait_for_timeout(300)
            check(not page.evaluate(bar) and page.evaluate(hid), 'no Open in GUS / V2MOM bar on Executive Slides')
            check(page.evaluate("['overview-panel','table-card'].every(id=>{const e=document.getElementById(id);return !e||e.offsetParent===null;})"), 'no Release Health metrics or release epics table on Executive Slides')

            page.evaluate("RI_XS.teams=Hub.teams.slice(0,2).map(t=>t.Id)")
            page.click('#xs-gen'); page.wait_for_function("!RI_XS.busy && RI_XS.deck && !RI_XS.dirty && RI_XS.revision && /Saved/.test(document.getElementById('xs-saved').textContent)", timeout=30000)
            check('Saved' in page.inner_text('#xs-status') and 'Saved' in page.inner_text('#xs-saved'), 'Generate saves the deck straight away: ' + page.inner_text('#xs-status')[:160])
            check(page.evaluate("document.querySelectorAll('#xs-deck .xs-slide').length") == 4 and page.evaluate("!!document.querySelector('.xs-thanks')"), 'title + 2 team slides + Thank you')
            page.wait_for_function("[...document.querySelectorAll('.xs-team .xs-art img')].every(i=>i.complete&&i.naturalWidth>0)", timeout=10000)
            check(page.evaluate("(()=>{const r=document.querySelector('.xs-team').getBoundingClientRect();return Math.abs(r.width/r.height-16/9)<0.01;})()"), 'widescreen 16:9 slides with the template pictures')
            check(page.evaluate("RI_XS.deck.slides[0].title")=='CFS Teams' and '266 Release Readout' in page.evaluate("RI_XS.deck.slides[0].subtitle"), 'title slide follows the template wording')

            page.evaluate("""(()=>{const n=document.querySelector('.xs-slide[data-xi="1"] [data-xf="wins"]');n.innerHTML='<ul>'+Array.from({length:14},(_,i)=>'<li><b>Item '+i+'</b>: a long line of text that keeps going so that the panel overflows its box</li>').join('')+'</ul>';n.dispatchEvent(new Event('input',{bubbles:true}));})()""")
            page.wait_for_timeout(400)
            k = float(page.evaluate("document.querySelector('.xs-slide[data-xi=\"1\"] [data-p=\"wins\"]').dataset.k"))
            fits = page.evaluate("(()=>{const n=document.querySelector('.xs-slide[data-xi=\"1\"] [data-p=\"wins\"]');return n.scrollHeight<=n.clientHeight+1&&!n.classList.contains('xs-over');})()")
            check(k < 1.4 and fits, 'long panel text shrinks to fit (14pt start, now %.0fpt) and is not cut off' % (k * 10))
            page.evaluate("""(()=>{const n=document.querySelector('.xs-slide[data-xi="1"] [data-xf="wins"]');n.innerHTML='<ul><li><b>Edited lead</b>: EDITED-TEXT &amp; more</li></ul>';n.dispatchEvent(new Event('input',{bubbles:true}));})()""")
            page.click('#xs-save'); page.wait_for_function('!RI_XS.busy && !RI_XS.dirty', timeout=15000)
            page.evaluate("Hub.go('home')"); page.wait_for_timeout(300); page.evaluate("RI_XS.deck=null"); page.evaluate("Hub.go('xslides')"); page.wait_for_function('!RI_XS.busy && RI_XS.deck', timeout=15000)
            check('EDITED-TEXT' in page.inner_text('#xs-deck'), 'edit + Save survives leaving and reopening the page')

            with page.expect_download(timeout=30000) as dl:
                page.click('#xs-ppt')
            blob = Path(dl.value.path()).read_bytes(); name = dl.value.suggested_filename
            check(name.endswith('.pptx') and '266' in name, 'PowerPoint download: ' + name)
            z = zipfile.ZipFile(io.BytesIO(blob)); names = set(z.namelist())
            for n in names:
                if n.endswith('.xml') or n.endswith('.rels'):
                    ET.fromstring(z.read(n))
            missing = []
            for n in [n for n in names if n.endswith('.rels')]:
                base = posixpath.dirname(posixpath.dirname(n))
                for r in ET.fromstring(z.read(n)):
                    if r.get('TargetMode') == 'External': continue
                    t = posixpath.normpath(posixpath.join(base, r.get('Target')))
                    if t not in names: missing.append(n + ' -> ' + t)
            check(not missing, 'every part parses and every relationship resolves ' + ', '.join(missing[:3]))
            pres = z.read('ppt/presentation.xml').decode()
            check('cx="12192000"' in pres and 'cy="6858000"' in pres, 'widescreen 13.333 x 7.5 in slide size')
            slides = sorted(n for n in names if re.match(r'ppt/slides/slide\d+\.xml$', n))
            check(len(slides) == 4, '4 slides in the file (title, 2 teams, Thank you)')
            s2 = z.read('ppt/slides/slide2.xml').decode()
            check('EDITED-TEXT &amp; more' in s2 and 'Dependencies - ' in s2 and '266 Wins' in s2 and '268 Plans' in s2 and '{{' not in s2, 'team slide carries the edited text and the template headers')
            check('Thank you' in z.read('ppt/slides/slide4.xml').decode() and 'CFS Teams' in z.read('ppt/slides/slide1.xml').decode(), 'title and Thank you slides')
            check(sum(1 for n in names if n.startswith('ppt/media/xs-image')) >= 10 and 'ppt/slideMasters/slideMaster1.xml' in names, 'template master and pictures packaged')
            ct = z.read('[Content_Types].xml').decode()
            check(all(('/' + n) in ct for n in slides), 'content types list every slide')

            page.click('#xs-show'); page.wait_for_timeout(300)
            check(page.evaluate('RI_XS.present') == 0, 'Present starts')
            page.evaluate("Hub.go('home')"); page.wait_for_timeout(300); page.evaluate("Hub.go('xslides')"); page.wait_for_function('!RI_XS.busy', timeout=15000)
            check(page.evaluate('RI_XS.present') == -1 and not page.is_disabled('#xs-show'), 'leaving the page while presenting ends it; Present works again')
            page.click('#xs-show'); page.wait_for_timeout(200)
            check(page.evaluate('RI_XS.present') == 0, 'Present runs again after coming back')
            page.keyboard.press('Escape'); page.wait_for_timeout(200)
            check(not errors, 'no page errors ' + '; '.join(errors[:3]))
            Path(tmp, 'out.pptx').write_bytes(blob)
            if os.environ.get('XS_KEEP_PPTX'):
                Path(os.environ['XS_KEEP_PPTX']).write_bytes(blob)
            browser.close()
    finally:
        srv.kill()
