"""Go to row on a big plan (r113 review): with 150 epics the grid keeps only on-screen rows in the DOM (WIN_MIN);
Go to row from the Suggestions inbox must still scroll to a far row, highlight it and focus its field. Fixture backend only."""
import json, os, socket, subprocess, sys, tempfile, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent
def free_port():
    with socket.socket() as s: s.bind(('127.0.0.1', 0)); return s.getsockname()[1]
with tempfile.TemporaryDirectory() as tmp:
    data = Path(tmp) / 'd.json'
    data.write_text(subprocess.check_output(['node', '-e', 'process.stdout.write(JSON.stringify(require("./scripts/fixture").seed()))'], cwd=ROOT).decode())
    port = free_port(); base = f'http://127.0.0.1:{port}'
    srv = subprocess.Popen(['node', 'server.js', '--fixture'], cwd=ROOT, env={**os.environ, 'PORT': str(port), 'CFS_FIXTURE_FILE': str(data)}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        srv.stdout.readline(); threading.Thread(target=lambda: [None for _ in srv.stdout], daemon=True).start()
        with sync_playwright() as p:
            b = p.chromium.launch(); pg = b.new_context(viewport={'width': 1500, 'height': 900}).new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            last = {}
            def route(r):
                d = json.loads(r.request.post_data or '{}'); a = d.get('action')
                if a == 'suggest-list' and last:
                    f = {'key': 'k-far', 'rule': 'ws-no-engineer', 'severity': 'medium', 'what': 'far row', 'epic': {'id': last['e'], 'name': 'Big epic 59', 'gusId': '', 'link': ''}, 'workstream': {'id': last['w'], 'name': 'WS 59.2'}, 'evidence': {'dashboard': {}}, 'proposal': {'action': 'Add an engineer'}}
                    r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': {'month': '2026-12', 'findings': [f], 'counts': {}, 'hidden': 0, 'hiddenList': [], 'skipped': []}})); return
                r.continue_()
            pg.route('**/*handler*', route)
            pg.goto(base + '/#/plan'); pg.wait_for_timeout(1500); pg.evaluate("Hub.go('plan')"); pg.wait_for_selector('.pl-grid', timeout=15000)
            pg.evaluate("""async()=>{const t=Hub.team.Id,g=await Hub.call('plan-get',{teamId:t}),pl=g.plan;if(!pl.projects.length)pl.projects=[{id:'p1',name:'M1: Baseline'}];const pid=pl.projects[0].id;
              pl.epics=Array.from({length:150},(_,n)=>({id:'big'+n,projectId:pid,name:'Big epic '+n,line:'ABL',outcome:'Outcome '+(n%3),workstreams:[0,1].map(k=>({id:'bw'+n+'_'+k,name:'WS '+n+'.'+k,days:1}))}));
              await Hub.call('plan-save',{teamId:t,plan:pl,revision:g.revision});}""")
            last['e'] = 'big149'; last['w'] = 'bw149_1'
            pg.reload(); pg.wait_for_timeout(1500); pg.evaluate("Hub.go('plan')"); pg.wait_for_selector('.pl-grid'); pg.wait_for_timeout(1500)
            pg.evaluate("document.querySelectorAll('.pl-caret[aria-expanded=false]').forEach(b=>b.click())"); pg.wait_for_timeout(600)
            pre = pg.evaluate("[document.querySelectorAll('.pl-grid tbody tr[data-ri]').length, !!document.querySelector('tr[data-wr=\"bw149_1\"], td[data-w=\"bw149_1\"]')]")
            pg.click('#pl-inbox'); pg.wait_for_selector('.pl-modal.pl-inbx [data-sg-do="goto"]', timeout=15000)
            pg.click('.pl-modal.pl-inbx [data-sg-do="goto"]'); pg.wait_for_timeout(800)
            post = pg.evaluate("(()=>{const a=document.activeElement,tr=document.querySelector('tr.pl-goto');const r=tr&&tr.getBoundingClientRect();return [!!tr,tr&&(tr.dataset.wr||''),!!(a&&a.closest&&a.closest('td.c-engs')),r?Math.round(r.top):null,innerHeight]})()")
            ok = pre[0] > 0 and not pre[1] and post[0] and post[1] == 'bw149_1' and post[2] and post[3] is not None and 0 <= post[3] <= post[4] and not errs
            print(('PASS' if ok else 'FAIL') + f' Go to row reaches a row outside the windowed grid, highlights it and focuses Engineers (before {pre}; after {post}; errors {errs[:1]})')
            b.close()
            sys.exit(0 if ok else 1)
    finally: srv.kill()
