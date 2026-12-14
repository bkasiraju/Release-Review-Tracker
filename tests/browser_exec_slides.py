"""Executive Slides browser flow (good-to-have; run on any Executive Slides change: `python3 tests/browser_exec_slides.py`).
Fixture server only (never production); the GUS evidence (xs-source) is synthetic. Checks:
  1. the page shows no Release Health metrics / release epics table, and no "Open in GUS" / V2MOM bar (that bar is Planner + Review only)
  2. Generate drafts the slides on the readout template (title, team slides, Thank you) and saves them for everyone straight away
  3. long panel text shrinks to fit; an edit + Save survives leaving and reopening the page
  4. Download PowerPoint gives a widescreen .pptx built from the template parts: every part parses, every relationship resolves,
     the edited text, the panel headers and the template pictures are in it
  5. leaving the page while presenting ends the presentation (Present works again)
  6. V2 executive review: Generate asks for the format, V2 drafts title / accomplishments / recent issue (from the typed notes) / priorities
     with a flagship, saves, edits persist, Download HTML is a standalone read-only deck, and the V1 deck is kept separately
  7. a save that fails after the page re-rendered mid-save does not leave the slides and controls locked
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
                if d.get('action') == 'xs-save' and fail_save:
                    fail_save.pop(); page.wait_for_timeout(800); r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': False, 'error': 'This record changed. Reload and try again.'}))
                elif d.get('action') == 'xs-source':
                    r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': src(d['teamId'])}))
                else:
                    r.continue_()
            fail_save = []
            page.route('**/*handler*', route)
            page.goto(f'http://127.0.0.1:{port}/'); page.wait_for_function('window.Hub && Hub.teams && Hub.teams.length', timeout=20000)
            bar = "(()=>{const e=document.getElementById('gus-links');return !!e&&!e.hidden&&e.offsetParent!==null;})()"
            hid = "(()=>{const e=document.getElementById('gus-links');return !e||e.hidden;})()"
            def pick_fmt(f):   # Download opens the format dialog (r115.36)
                page.click('#xs-dl'); page.wait_for_selector('.xs-dlg'); page.check(f'.xs-dlg input[value="{f}"]'); page.click('.xs-dlg [data-dl="1"]')
            seen = {}
            for pid in ('home', 'sprints', 'audit', 'plan', 'epics'):
                page.evaluate("Hub.go('%s')" % pid); page.wait_for_timeout(500); seen[pid] = page.evaluate(hid)
            check(seen['home'] and seen['sprints'] and seen['audit'] and not seen['plan'] and not seen['epics'], 'Open in GUS / V2MOM bar is kept for Planning + Review only %s' % seen)
            page.evaluate("Hub.go('xslides')"); page.wait_for_function('!RI_XS.busy', timeout=15000); page.wait_for_timeout(300)
            check(not page.evaluate(bar) and page.evaluate(hid), 'no Open in GUS / V2MOM bar on Executive Slides')
            check(page.evaluate("['overview-panel','table-card'].every(id=>{const e=document.getElementById(id);return !e||e.offsetParent===null;})"), 'no Release Health metrics or release epics table on Executive Slides')

            # r115.18: the teams follow the TEAM picker, and each team has its own saved deck
            one = page.evaluate("Hub.teams[0].Id")
            page.evaluate("Hub.setTeam(Hub.teams[0].Id)"); page.wait_for_function('!RI_XS.busy', timeout=15000)
            check(page.evaluate("JSON.stringify(RI_XS.teams)") == '["%s"]' % one and page.evaluate("Hub.teams[0].Name") in page.inner_text('.xs-teams summary'), 'Executive Slides teams follow the TEAM picker (one team picked -> only that team)')
            page.evaluate("Hub.setTeam(Hub.teams[1].Id)"); page.wait_for_function('!RI_XS.busy', timeout=15000)
            check(page.evaluate("JSON.stringify(RI_XS.teams)") == '["%s"]' % page.evaluate("Hub.teams[1].Id") and page.evaluate("RI_XS.scope") == page.evaluate("Hub.teams[1].Id"), 'switching team switches the slide teams and the saved deck')
            page.evaluate("Hub.setTeam('all')"); page.wait_for_function('!RI_XS.busy', timeout=15000)
            check(page.evaluate("RI_XS.scope") == 'all', 'All teams keeps the combined readout deck (original deck id)')
            page.evaluate("RI_XS.teams=Hub.teams.slice(0,2).map(t=>t.Id)")
            page.click('#xs-gen'); page.wait_for_selector('.xs-pick', timeout=5000)
            check(page.is_checked('.xs-pick input[value="v1"]') and page.is_hidden('.xs-pk-notes'), 'Generate asks for the format (V1 preselected, no issue notes for V1)')
            page.click('[data-pk="1"]'); page.wait_for_function("!RI_XS.busy && RI_XS.deck && !RI_XS.dirty && RI_XS.revision && /Saved/.test(document.getElementById('xs-saved').textContent)", timeout=30000)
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
            def risk_k(items, words):
                t = ' '.join('word' for _ in range(words))
                page.evaluate("""([n,t])=>{const li=(k)=>'<ul>'+Array.from({length:n},(_,i)=>'<li><b>Item '+i+'</b>: '+t+'</li>').join('')+'</ul>';
                  const d=document.querySelector('.xs-slide[data-xi="1"] [data-xf="deps"]'),r=document.querySelector('.xs-slide[data-xi="1"] [data-xf="risks"]');
                  d.innerHTML=li();r.innerHTML=li();d.dispatchEvent(new Event('input',{bubbles:true}));}""", [items, t])
                page.wait_for_timeout(400)
                return float(page.evaluate("document.querySelector('.xs-slide[data-xi=\"1\"] [data-p=\"risk\"]').dataset.k"))
            k_short, k_long = risk_k(2, 14), risk_k(3, 32)
            check(k_short >= 1.2 and k_short > k_long, 'Dependencies and Risks: 2+2 short items stay at %.0fpt (long 3+3 items shrink to %.0fpt)' % (k_short * 10, k_long * 10))
            page.evaluate("""(()=>{const n=document.querySelector('.xs-slide[data-xi="1"] [data-xf="wins"]');n.innerHTML='<ul><li><b>Edited lead</b>: EDITED-TEXT &amp; more</li></ul>';n.dispatchEvent(new Event('input',{bubbles:true}));})()""")
            page.click('#xs-save'); page.wait_for_function('!RI_XS.busy && !RI_XS.dirty', timeout=15000)
            page.evaluate("Hub.go('home')"); page.wait_for_timeout(300); page.evaluate("RI_XS.deck=null"); page.evaluate("Hub.go('xslides')"); page.wait_for_function('!RI_XS.busy && RI_XS.deck', timeout=15000)
            check('EDITED-TEXT' in page.inner_text('#xs-deck'), 'edit + Save survives leaving and reopening the page')

            with page.expect_download(timeout=30000) as dl:
                pick_fmt('pptx')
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

            # ---- V2 executive review ----
            notes = 'Customer Alpha (Sev 1): Jobs slowed after a traffic spike. Retries piled duplicates on the queue. Processing fell behind for hours.\nStabilized: Capacity reserved; retry removed\nNext: Move the jobs to a dedicated cluster\nBottom line: retries on a stalled queue multiply the backlog.'
            page.click('#xs-gen'); page.wait_for_selector('.xs-pick', timeout=5000)
            page.check('.xs-pick input[value="v2"]'); check(page.is_visible('#xs-pk-n'), 'V2 asks for optional recent-issue notes')
            page.fill('#xs-pk-n', notes); page.click('[data-pk="1"]')
            page.wait_for_function("!RI_XS.busy && RI_XS.ver==='v2' && RI_XS.deck && RI_XS.deck.format==='v2' && !RI_XS.dirty && /Saved/.test(document.getElementById('xs-saved').textContent)", timeout=30000)
            kinds = page.evaluate("RI_XS.deck.slides.map(s=>s.kind)")
            check(kinds[0] == 'x2title' and kinds.count('x2issue') == 1 and kinds.count('x2cards') >= 4, 'V2 deck: title, accomplishments, recent issue, priorities %s' % kinds)
            check(page.evaluate("document.querySelectorAll('#xs-deck .x2-use').length") == len(kinds) and page.evaluate("/^AI: /.test(document.querySelector('#xs-deck .x2-use').textContent)") and page.evaluate("RI_XS.deck.usage && typeof RI_XS.deck.usage.calls==='number'"), 'every V2 slide footer shows the rough AI usage and cost')
            check(page.evaluate("document.querySelectorAll('#xs-deck .xs-slide.x2').length") == len(kinds) and not page.evaluate("!!document.querySelector('.xs-thanks')"), 'V2 slides rendered in the executive review layout')
            check(page.evaluate("!!document.querySelector('.x2-card.flag')") and 'Plan epic 1' in page.inner_text('.x2-card.flag'), 'priorities lead with the top-ranked plan epic as the flagship')
            iss = page.inner_text('.x2-issue').lower()
            check('customer alpha' in iss and 'capacity reserved' in iss and 'dedicated cluster' in iss and 'multiply the backlog' in iss, 'recent issue slide built from the notes only')
            ix = page.evaluate("RI_XS.deck.slides.find(s=>s.kind==='x2issue')")
            check(ix['headline'] == 'Jobs slowed after a traffic spike.' and 'duplicates' in ix['steps'][0]['p'] and 'behind' in ix['steps'][1]['p'] and not ix['steps'][0]['h'],
                  'issue headline is the first sentence; the next sentences fill the steps %s' % [s['p'][:30] for s in ix['steps']])
            check('Win epic' in page.inner_text('.x2-cards') and page.evaluate("RI_XS.deck.slides[0].agenda.length") == 3, 'accomplishment cards from GUS, agenda lists 3 sections')
            check(page.evaluate("[...document.querySelectorAll('.x2-card.xs-fit')].every(n=>!n.classList.contains('xs-over'))"), 'every V2 card fits its box')
            page.evaluate("(()=>{const n=document.querySelector('.x2-cards [data-xf=\"cards.0.body\"]');n.innerHTML='<ul><li>V2-EDIT &amp; more</li></ul>';n.dispatchEvent(new Event('input',{bubbles:true}));})()")
            page.click('#xs-save'); page.wait_for_function('!RI_XS.busy && !RI_XS.dirty', timeout=15000)
            page.evaluate("Hub.go('home')"); page.wait_for_timeout(300); page.evaluate("RI_XS.deck=null"); page.evaluate("Hub.go('xslides')"); page.wait_for_function('!RI_XS.busy && RI_XS.deck', timeout=15000)
            check('V2-EDIT' in page.inner_text('#xs-deck') and page.evaluate("RI_XS.deck.notes").startswith('Customer Alpha'), 'V2 edit + Save survives reopening; the notes are kept for the next Generate')
            page.screenshot(path=str(Path(tmp) / 'v2.png'))
            if os.environ.get('XS_KEEP_SHOTS'):
                for j in range(min(len(kinds), 8)):
                    page.locator('#xs-deck .xs-slide').nth(j).screenshot(path=os.path.join(os.environ['XS_KEEP_SHOTS'], 'v2-%d.png' % j))
            with page.expect_download(timeout=15000) as dl:
                pick_fmt('html')
            html = Path(dl.value.path()).read_text(); hname = dl.value.suggested_filename
            check(hname.endswith('.html') and html.count('<section class="xs-slide') == len(kinds) and 'contenteditable' not in html and html.count('<script') == 1 and 'V2-EDIT &amp; more' in html, 'Download HTML: standalone deck, %d slides, read-only, our one script' % len(kinds))
            if os.environ.get('XS_KEEP_HTML'):
                Path(os.environ['XS_KEEP_HTML']).write_text(html)
            # AI path with a mocked AppletAI that misbehaves: priorities out of order, invented stats, a customer and numbers not in the notes
            ai = page.evaluate("""async (notes)=>{const keep=window.AppletAI;window.AppletAI={complete:async(k,o)=>({text:JSON.stringify(/recent issue/.test(o.systemPromptOverride)?
              {issues:[{kicker:'Customer Beta · Sev 2',headline:'Jobs slowed after a traffic spike.',steps:[{e:'📈',h:'Spike',p:'Traffic rose 40% in 5 minutes.'},{e:'⚙️',h:'Retries',p:'Retries piled duplicates on the queue.'}],stabilized:[{text:'Capacity reserved'}],next:[{text:'Move it in 2 weeks'}],lesson:'Retries multiply the backlog.'}]}:
              {wins:[{theme:'W',cards:[{title:'Win A',stat:{v:'6',l:'regions'},bullets:[{text:'a'}]},{title:'Win B',stat:{v:'2026',l:'launches'},bullets:[{text:'b'}]}]}],
               priorities:[{theme:'P',cards:[{rank:3,epic:'Plan epic 3',title:'Steady delivery',bullets:[{text:'x'}]},{rank:1,epic:'Plan epic 1',title:'Faster rollout',stat:{v:'3x',l:'faster failover'},bullets:[{text:'y'}]},{rank:9,epic:'Plan epic 9',title:'Bogus',bullets:[{text:'q'}]},{rank:2,epic:'plan  EPIC 2',title:'Launch',bullets:[{text:'z'}]},{rank:4,epic:'Plan epic 3',title:'Again',bullets:[{text:'w'}]}]}]})})};
              try{const r=await RI_XS_V2().draft(Hub.teams.slice(0,1),notes,true,()=>{});return r;}finally{window.AppletAI=keep;}}""", notes)
            sl = ai['slides']; cards = lambda k: [c for x in sl if x['kind'] == 'x2cards' and k in x['title'] for c in x['cards']]
            pc, wc, ii = cards('Priorities'), cards('Accomplishments'), next(x for x in sl if x['kind'] == 'x2issue')
            check([c['title'] for c in pc] == ['Plan epic 1', 'Plan epic 2', 'Plan epic 3'] and 'y' in pc[0]['body'] and pc[0]['tone'] == 'flag' and ai['priFb'] == 0 and all('epic' not in c for c in pc + wc) and not pc[0]['statV'] and all('rank' not in c for c in pc + wc),
                  'AI priorities are put back in plan order with the plan epic names, unknown ranks and a card about another epic dropped, rank 1 is the flagship, ungrounded stat dropped %s' % [c['title'] for c in pc])
            check(wc[0]['statV'] == '6' and wc[1]['statV'] == '', 'AI stats are kept only when the GUS evidence has them (6 regions kept, 2026 launches dropped)')
            check(ii['kicker'] == '' and [x['p'] for x in ii['steps'] if x['p']] == ['Retries piled duplicates on the queue.'] and '2 weeks' not in ii['next'] and 'Capacity reserved' in ii['fix'],
                  'AI issue text is checked against the notes: unnamed customer, 40%% / 5 minutes / 2 weeks dropped %s' % ii['steps'])
            # a rank-1 card written about another epic must not become the flagship: the plan-order draft is used instead
            mis = page.evaluate("""async ()=>{const keep=window.AppletAI;window.AppletAI={complete:async(k,o)=>({text:JSON.stringify({wins:[],priorities:[{theme:'P',cards:[{rank:1,epic:'Plan epic 3',title:'Delivery',bullets:[{text:'about three'}]},{rank:2,epic:'Plan epic 2',title:'Launch',bullets:[{text:'z'}]}]}]})})};
              try{return await RI_XS_V2().draft(Hub.teams.slice(0,1),'',true,()=>{});}finally{window.AppletAI=keep;}}""")
            mp = [c for x in mis['slides'] if x['kind'] == 'x2cards' and 'Priorities' in x['title'] for c in x['cards']]
            check(mp and mp[0]['title'] == 'Plan epic 1' and 'about three' not in mp[0]['body'] and len(mp) == 4 and mis['priFb'] == 1, 'a misranked AI flagship falls back to the plan-order draft %s' % [c['title'] for c in mp])
            longer = html.replace('V2-EDIT &amp; more', 'V2-EDIT ' + ' '.join('a long sentence that keeps going, item %d.' % n for n in range(40)), 1)
            page.set_content(longer); page.wait_for_timeout(500)
            over = page.evaluate("[...document.querySelectorAll('.xs-slide')].map((x,i)=>{x.classList.add('on');const bad=[...x.querySelectorAll('.xs-fit')].filter(n=>n.scrollHeight>n.clientHeight+1).length;x.classList.remove('on');return bad;})")
            k = page.evaluate("(()=>{const n=[...document.querySelectorAll('.x2-card')].find(c=>c.textContent.includes('V2-EDIT'));return parseFloat(n.style.getPropertyValue('--k'));})()")
            check(sum(over) == 0 and k < 1, 'the exported HTML shrinks long card text to fit on open (k=%.2f) %s' % (k, over))
            page.goto(f'http://127.0.0.1:{port}/'); page.wait_for_function('window.Hub && Hub.teams && Hub.teams.length', timeout=20000)
            page.evaluate("Hub.setTeam('all')"); page.evaluate("Hub.go('xslides')"); page.wait_for_function('!RI_XS.busy && RI_XS.deck', timeout=15000)  # the decks above were saved for All teams
            page.click('[data-xv="v1"]'); page.wait_for_function("!RI_XS.busy && RI_XS.ver==='v1' && RI_XS.deck", timeout=15000)
            check(page.evaluate("RI_XS.deck.format") == 'v1' and 'EDITED-TEXT' in page.inner_text('#xs-deck') and page.is_visible('#xs-dl'), 'V1 deck is kept separately; switching back shows it with Download')
            # a save that fails after the page was re-rendered while saving must not leave the controls locked
            page.evaluate("(()=>{const n=document.querySelector('#xs-deck [data-xf]');n.textContent='LOCK-TEST';n.dispatchEvent(new Event('input',{bubbles:true}));})()")
            fail_save.append(1); page.evaluate("document.getElementById('xs-save').click()"); page.wait_for_timeout(100)
            page.evaluate("Hub.go('home')"); page.evaluate("Hub.go('xslides')"); page.wait_for_function('!RI_XS.busy', timeout=15000); page.wait_for_timeout(300)
            check(page.evaluate("!document.getElementById('xs-deck').inert && !document.getElementById('xs-gen').disabled && !document.getElementById('xs-save').disabled && ![...document.querySelectorAll('[data-xv],.xs-rel')].some(n=>n.disabled)"),
                  'a save that fails after a re-render leaves the slides and controls usable')
            check(not errors, 'no page errors ' + '; '.join(errors[:3]))
            Path(tmp, 'out.pptx').write_bytes(blob)
            if os.environ.get('XS_KEEP_PPTX'):
                Path(os.environ['XS_KEEP_PPTX']).write_bytes(blob)
            browser.close()
    finally:
        srv.kill()
