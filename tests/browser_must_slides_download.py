"""MUST (user, 14 Dec 2026): "Provide option to download slides (both v1 and v2) as google slides/pptx format as user to select the format n download".
Download opens a format dialog: PowerPoint (.pptx) and Google Slides for V1 and V2, plus HTML for V2. Checks every file: each XML part parses,
every relationship resolves, the V2 .pptx has one slide per V2 slide with all of its text, the logo picture and shapes inside the slide;
the Google Slides file is the same .pptx, named for Google Slides, with a link to open Google Slides; Escape cancels the dialog.
Fixture backend only; the GUS evidence (xs-source) is synthetic."""
import io, json, os, posixpath, re, socket, subprocess, sys, tempfile, threading, zipfile
from pathlib import Path
from xml.etree import ElementTree as ET
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent
fails = []
def check(ok, what):
    print(('PASS ' if ok else 'FAIL ') + what)
    if not ok: fails.append(what)
def src(team):
    return {'teamId': team, 'wins': '266', 'plans': '268', 'winReleases': ['T 266'], 'planReleases': ['T 268'], 'planError': '', 'summaryNote': '', 'workNote': '', 'planFrom': 'plan', 'complete': True, 'fp': '',
            'winsEpics': [{'id': 'a3QEE00000000%02dAAA' % i, 'name': 'Win epic %d' % i, 'health': 'Completed', 'priority': '', 'project': '', 'release': 'T 266',
                           'update': 'Shipped capability %d to all regions with lower latency for every tenant.' % i, 'pathToGreen': '', 'goal': '', 'work': None,
                           'ai': {'headline': 'Capability %d is live in every region with lower latency.' % i, 'accomplishments': ['The team rolled out capability %d to every region.' % i], 'inProgress': [], 'planForward': [], 'learnings': [], 'generatedAt': ''}} for i in range(1, 5)],
            'planEpics': [{'rank': i, 'id': 'p%d' % i, 'gusId': '', 'name': 'Plan epic %d' % i, 'smartGoal': 'Deliver outcome %d by the release for every tenant.' % i, 'priority': '', 'line': 'ATL', 'outcome': '', 'project': '', 'release': 'T 268'} for i in range(1, 4)]}
A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'
def parts(blob):
    z = zipfile.ZipFile(io.BytesIO(blob)); names = set(z.namelist()); bad = []
    for n in names:
        if n.endswith('.xml') or n.endswith('.rels'):
            try: ET.fromstring(z.read(n))
            except Exception as e: bad.append(f'{n}: {e}')
    for n in [x for x in names if x.endswith('.rels')]:
        base = posixpath.dirname(posixpath.dirname(n))
        for r in ET.fromstring(z.read(n)):
            if r.get('TargetMode') == 'External': continue
            t = posixpath.normpath(posixpath.join(base, r.get('Target'))).lstrip('/')
            if t not in names: bad.append(f'{n} -> {t} missing')
    return z, names, bad
def norm(t): return re.sub(r'\s+', ' ', t).strip().lower()
with tempfile.TemporaryDirectory() as tmp:
    data = Path(tmp) / 'd.json'
    data.write_text(subprocess.check_output(['node', '-e', 'process.stdout.write(JSON.stringify(require("./scripts/fixture").seed()))'], cwd=ROOT).decode())
    with socket.socket() as s: s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]
    srv = subprocess.Popen(['node', 'server.js', '--fixture'], cwd=ROOT, env={**os.environ, 'PORT': str(port), 'CFS_FIXTURE_FILE': str(data)}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        srv.stdout.readline(); threading.Thread(target=lambda: [None for _ in srv.stdout], daemon=True).start()
        with sync_playwright() as p:
            b = p.chromium.launch(); pg = b.new_context(viewport={'width': 1400, 'height': 1000}, accept_downloads=True).new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            def route(r):
                d = json.loads(r.request.post_data or '{}')
                if d.get('action') == 'xs-source': r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': src(d['teamId'])})); return
                r.continue_()
            pg.route('**/*handler*', route); pg.route('https://avatars.slack-edge.com/**', lambda r: r.abort())
            pg.goto(f'http://127.0.0.1:{port}/'); pg.wait_for_function('window.Hub && Hub.teams && Hub.teams.length', timeout=20000)
            pg.evaluate("window.AppletAI={isAvailable:()=>false}")   # drafts from the GUS evidence, no AI
            pg.evaluate("Hub.go('xslides')"); pg.wait_for_function('window.RI_XS && !RI_XS.busy', timeout=15000)
            pg.evaluate("Hub.setTeam(%s)" % json.dumps([pg.evaluate("Hub.teams[0].Id")])); pg.wait_for_function('!RI_XS.busy', timeout=15000)
            NOTES = 'Customer Alpha (Sev 1): Jobs slowed after a traffic spike. Retries piled duplicates on the queue.\nStabilized: Capacity reserved; retry removed\nNext: Move the jobs to a dedicated cluster\nBottom line: retries on a stalled queue multiply the backlog.'
            def gen(ver):
                pg.click('#xs-gen'); pg.wait_for_selector('.xs-pick', timeout=5000); pg.check(f'.xs-pick input[value="{ver}"]')
                if ver == 'v2': pg.fill('#xs-pk-n', NOTES)   # the Recent issue slide (the gradient one) comes from these notes
                pg.click('[data-pk="1"]')
                try: pg.wait_for_selector('.hub-confirm-ov [data-hc="1"]', timeout=1200); pg.click('.hub-confirm-ov [data-hc="1"]')
                except Exception: pass
                pg.wait_for_function("!RI_XS.busy && RI_XS.deck && RI_XS.deck.format===%s" % json.dumps(ver), timeout=30000); pg.wait_for_timeout(300)
            def dl(fmt):
                pg.click('#xs-dl'); pg.wait_for_selector('.xs-dlg', timeout=5000)
                with pg.expect_download(timeout=40000) as d:
                    pg.check(f'.xs-dlg input[value="{fmt}"]'); pg.click('.xs-dlg [data-dl="1"]')
                pg.wait_for_function("!document.querySelector('#xs-dl').disabled", timeout=40000)
                return Path(d.value.path()).read_bytes(), d.value.suggested_filename
            gen('v1')
            pg.click('#xs-dl'); pg.wait_for_selector('.xs-dlg', timeout=5000)
            opts = pg.evaluate("[...document.querySelectorAll('.xs-dlg input[name=xs-dl]')].map(i=>i.value)")
            check(opts == ['pptx', 'gslides'], f'V1: Download asks for the format: PowerPoint or Google Slides ({opts})')
            pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
            check(not pg.query_selector('.xs-dlg'), 'Escape closes the format dialog without a download')
            blob, name = dl('pptx'); z, names, bad = parts(blob)
            check(name.endswith('.pptx') and 'Google' not in name and not bad and 'ppt/slides/slide2.xml' in names, f'V1 PowerPoint: {name}, every part parses and resolves ({bad[:2]})')
            gblob, gname = dl('gslides'); _, gnames, gbad = parts(gblob)
            link = pg.evaluate("(()=>{const a=document.querySelector('#xs-status a.xs-gs-link');return a?[a.href,a.target,a.rel]:null})()")
            check(gname.endswith('-Google-Slides.pptx') and not gbad and gnames == names, f'V1 Google Slides: {gname}, the same slides as the .pptx')
            check(bool(link) and link[0].startswith('https://docs.google.com/presentation/') and link[1] == '_blank' and 'noopener' in link[2] and 'Upload' in pg.inner_text('#xs-status'), f'V1 Google Slides: the status says how to upload it and links to Google Slides ({link})')
            gen('v2')
            pg.click('#xs-dl'); pg.wait_for_selector('.xs-dlg', timeout=5000)
            opts = pg.evaluate("[...document.querySelectorAll('.xs-dlg input[name=xs-dl]')].map(i=>i.value)"); pg.keyboard.press('Escape')
            check(opts == ['pptx', 'gslides', 'html'], f'V2: Download offers PowerPoint, Google Slides and HTML ({opts})')
            n2 = pg.evaluate("document.querySelectorAll('#xs-deck .xs-slide').length")
            texts = pg.evaluate("[...document.querySelectorAll('#xs-deck .xs-slide')].map(s=>[...s.querySelectorAll('h1,b,.x2-bt,[data-xf]')].map(n=>n.innerText).join(' \\n '))")
            blob, name = dl('pptx'); z, names, bad = parts(blob)
            sl = sorted([n for n in names if re.fullmatch(r'ppt/slides/slide\d+\.xml', n)], key=lambda n: int(re.findall(r'\d+', n)[0]))
            check(name.endswith('.pptx') and not bad and len(sl) == n2, f'V2 PowerPoint: {name}, {len(sl)} slides for {n2} V2 slides, every part parses and resolves ({bad[:2]})')
            miss, out, empty = [], [], []
            for i, n in enumerate(sl):
                x = ET.fromstring(z.read(n)); t = norm(' '.join(e.text or '' for e in x.iter(A + 't')))
                if len(x.findall('.//' + A + 'off')) < 3: empty.append(n)
                for w in re.findall(r'[A-Za-z0-9]{3,}', texts[i] if i < len(texts) else ''):
                    if w.lower() not in t: miss.append(f'{n}:{w}')
                for off, ext in zip(x.iter(A + 'off'), x.iter(A + 'ext')):
                    X, Y, CX, CY = int(off.get('x')), int(off.get('y')), int(ext.get('cx')), int(ext.get('cy'))
                    if X < -12700 or Y < -12700 or X + CX > 12192000 * 1.06 or Y + CY > 6858000 * 1.03: out.append(f'{n}:{X},{Y},{CX},{CY}')
            check(not miss, f'V2 PowerPoint: all slide text is in editable text boxes ({miss[:5]})')
            check(not empty and not out, f'V2 PowerPoint: every slide has its shapes, all inside the widescreen slide ({empty[:2]} {out[:3]})')
            check(any(n.startswith('ppt/media/') and n.endswith('.png') for n in names) and b'<p:pic>' in z.read(sl[0]), 'V2 PowerPoint: the logo picture is embedded')
            check(b'roundRect' in b''.join(z.read(n) for n in sl) and b'gradFill' in b''.join(z.read(n) for n in sl), 'V2 PowerPoint: rounded cards and the gradient issue background are kept')
            gblob, gname = dl('gslides'); _, _, gbad = parts(gblob)
            check(gname.endswith('-Google-Slides.pptx') and not gbad and pg.query_selector('#xs-status a.xs-gs-link'), f'V2 Google Slides: {gname}, with the link to Google Slides')
            hblob, hname = dl('html')
            check(hname.endswith('.html') and hblob.count(b'<section class="xs-slide') == n2, f'V2 HTML still downloads: {hname}')
            if os.environ.get('XS_KEEP_PPTX'): Path(os.environ['XS_KEEP_PPTX']).write_bytes(blob)
            check(not errs, f'no page errors ({errs[:1]})')
            b.close()
    finally:
        srv.kill()
sys.exit(1 if fails else 0)
