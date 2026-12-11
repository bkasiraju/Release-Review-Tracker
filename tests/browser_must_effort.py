"""MUST (r115.29, user 10 Dec 2026): "dashboard epic level effort must be saved to epic level in GUS".
A drift-epic suggestion where only the planned effort differs offers "Save effort to GUS" as its primary action. Approving it sends that
epic, with the dashboard's planned effort, through the normal epic sync (plan-sync-epics), and sends nothing for epics the person did not approve.
Fixture backend only; GUS is mocked."""
import json, os, socket, subprocess, sys, tempfile, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent
def free_port():
    with socket.socket() as s: s.bind(('127.0.0.1', 0)); return s.getsockname()[1]
fails = []
def check(ok, what):
    print(('PASS ' if ok else 'FAIL ') + what)
    if not ok: fails.append(what)
with tempfile.TemporaryDirectory() as tmp:
    data = Path(tmp) / 'd.json'
    data.write_text(subprocess.check_output(['node', '-e', 'process.stdout.write(JSON.stringify(require("./scripts/fixture").seed()))'], cwd=ROOT).decode())
    port = free_port(); base = f'http://127.0.0.1:{port}'
    srv = subprocess.Popen(['node', 'server.js', '--fixture'], cwd=ROOT, env={**os.environ, 'PORT': str(port), 'CFS_FIXTURE_FILE': str(data)}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        srv.stdout.readline(); threading.Thread(target=lambda: [None for _ in srv.stdout], daemon=True).start()
        with sync_playwright() as p:
            b = p.chromium.launch(); pg = b.new_context(viewport={'width': 1500, 'height': 900}).new_page(); errs = []; sent = []; on = {}; down = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            def route(r):
                d = json.loads(r.request.post_data or '{}'); a = d.get('action')
                if a == 'suggest-list' and on:
                    ev = lambda **k: {'key': k['key'], 'rule': 'drift-epic', 'severity': 'high', 'what': 'differs from GUS', 'epic': {'id': k['e'], 'name': k['n'], 'gusId': k['g'], 'link': ''}, 'workstream': None, 'evidence': k['ev'], 'proposal': {'action': 'Open Pull from GUS / Save to GUS'}}
                    fs = [ev(key='k-eff', e='ee1', n='Effort epic', g='a3QEE00000EFF001AA', ev={'plannedEffort': {'dashboard': 5, 'gus': 0, 'dashboardWithBtl': 6, 'toGus': 6}}),
                          ev(key='k-mix', e='ee2', n='Mixed epic', g='a3QEE00000EFF002AA', ev={'plannedEffort': {'dashboard': 2, 'gus': 0}, 'name': {'dashboard': 'Mixed epic', 'gus': 'Old name'}})]
                    r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': {'month': '2026-12', 'findings': fs, 'counts': {}, 'hidden': 0, 'hiddenList': [], 'skipped': []}})); return
                if a == 'plan-sync-epics' and down: r.abort(); return   # GUS unreachable: the doc edit below stays pending
                if a == 'plan-sync-epics':
                    items = d.get('epics') or []; sent.extend(items)
                    r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': {'results': [{'gusId': x['gusId'], 'ok': True} for x in items]}})); return
                if a in ('plan-sync-workstreams', 'plan-refresh-epics', 'plan-gus-epics', 'plan-child-parents'):
                    r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': {'results': [], 'epics': [], 'parents': {}}})); return
                r.continue_()
            pg.route('**/*handler*', route); pg.route('https://avatars.slack-edge.com/**', lambda r: r.abort())
            pg.goto(base + '/#/plan'); pg.wait_for_timeout(1500); pg.evaluate("Hub.go('plan')"); pg.wait_for_selector('.pl-grid', timeout=15000)
            pg.evaluate("""async()=>{const t=Hub.team.Id,g=await Hub.call('plan-get',{teamId:t}),pl=g.plan;if(!pl.projects.length)pl.projects=[{id:'p1',name:'M1: Baseline'}];const pid=pl.projects[0].id;
              pl.epics=[{id:'ee1',gusId:'a3QEE00000EFF001AA',projectId:pid,name:'Effort epic',line:'ABL',workstreams:[{id:'ew1',name:'A',days:2,line:"ABL"},{id:'ew2',name:'B',days:3,line:"ABL"},{id:'ew5',name:'Later',days:1,line:"BTL"}],subs:[{id:'ek1',name:'Child',days:1,line:"ABL",storyId:'a07EE00000KID01AAA'},{id:'ek2',name:'BTL child',days:4,line:"BTL",storyId:'a07EE00000KID02AAA'}]},
                        {id:'ee2',gusId:'a3QEE00000EFF002AA',projectId:pid,name:'Mixed epic',line:'ABL',workstreams:[{id:'ew3',name:'C',days:2,line:"ABL"}]},
                        {id:'ee3',gusId:'a3QEE00000EFF003AA',projectId:pid,name:'Other epic',line:'ABL',workstreams:[{id:'ew4',name:'D',days:7,line:"ABL"}]}];
              await Hub.call('plan-save',{teamId:t,plan:pl,revision:g.revision});}""")
            on['x'] = 1
            pg.reload(); pg.wait_for_timeout(1500); pg.evaluate("Hub.go('plan')"); pg.wait_for_selector('.pl-grid'); pg.wait_for_timeout(2500); sent.clear()
            # an edit to another field that has not reached GUS yet (GUS unreachable): Save effort must not drop it (review r115.29)
            pg.evaluate("document.querySelectorAll('.pl-caret[aria-expanded=false]').forEach(b=>b.click())"); pg.wait_for_timeout(600)   # open the collapsed project
            down.append(1); doc = 'https://docs.google.com/document/d/EFFdoc/edit'
            pg.click('tr[data-e="ee1"] button.pl-doc.no[data-doc]'); pg.fill('.pl-docpop input', doc); pg.click('.pl-docpop [data-ok]'); pg.wait_for_selector('tr[data-e="ee1"] a.pl-doc.ok', timeout=5000); pg.wait_for_timeout(1500)
            down.clear(); sent.clear()
            pg.click('#pl-inbox'); pg.wait_for_selector('.pl-modal.pl-inbx [data-sg-item="k-eff"]', timeout=15000)
            btn = pg.evaluate("""()=>{const q=k=>[...document.querySelectorAll(`.pl-modal.pl-inbx [data-sg-item="${k}"] [data-sg-do]`)].map(b=>b.dataset.sgDo+'|'+b.textContent.trim());return {eff:q('k-eff'),mix:q('k-mix')}}""")
            check(btn['eff'][:1] == ['effort|Save effort to GUS'] and any(x.startswith('effort|') for x in btn['mix']) and not btn['mix'][0].startswith('effort|'),
                  f'only-effort drift offers "Save effort to GUS" first; a card where other fields differ too keeps its first action and offers it second ({btn})')
            pg.click('.pl-modal.pl-inbx [data-sg-item="k-eff"] [data-sg-do="effort"]')
            for _ in range(40):   # the card text is "<tick>Done: ..."; the tick is an icon, so it is removed before comparing
                pg.wait_for_timeout(500); st = pg.evaluate("(document.querySelector('.pl-modal.pl-inbx [data-sg-item=\"k-eff\"] .pl-sg-st')||{}).textContent||''")
                if any(m in st for m in ('Done', 'GUS did not', 'It is not', 'Could not', 'A Save')): break
            st = pg.evaluate("(document.querySelector('.pl-modal.pl-inbx [data-sg-item=\"k-eff\"] .pl-sg-st')||{}).textContent||''")
            ids = [x.get('gusId') for x in sent]; got = next((x for x in sent if x.get('gusId') == 'a3QEE00000EFF001AA'), {})
            card = pg.evaluate("(document.querySelector('.pl-modal.pl-inbx [data-sg-item=\"k-eff\"]')||{}).textContent||''")
            check('6 with child items' in card, f'the card shows what Save to GUS sends when it differs from the ABL total ({card[:200]!r})')
            check('Done: GUS planned effort is now 6' in st and ids == ['a3QEE00000EFF001AA'] and got.get('effort') == 6 and got.get('doc') == doc,
                  f'approving sends only that epic, with the effort the epic sync always sends (6: ABL workstreams 5 + ABL child 1; the BTL workstream and BTL child are not counted, user 11 Dec 2026) and the doc link edit that had not reached GUS yet, and says Done ({st!r}; sent {ids}; effort {got.get("effort")}; doc {got.get("doc")})')
            check(not errs, f'no page errors ({errs[:1]})')
            b.close()
    finally:
        srv.kill()
sys.exit(1 if fails else 0)
