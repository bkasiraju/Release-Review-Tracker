"""MUST browser flow (run before every deploy: `node scripts/test.js browser`).
Starts its own fixture server (never production) with GUS writes mocked, then checks the paths that lose data or confuse users if broken:
  1. the Hub and the planner load with no page errors
  2. an epic edit is saved to ReleaseIQ and sent to GUS within 2 s
  3. an edit GUS refuses shows a red mark with Retry, and Retry sends it again
  4. an edit made in GUS is offered by Pull from GUS, is offered again after Cancel, is NOT applied by the automatic pull after Cancel,
     and is saved to ReleaseIQ when applied
  5. epics and workstreams the user reorders keep that order after saving, a reload, a teammate's edit, and in Epic review
  6. expanded groups and epics in Epic review stay open when a teammate's edit arrives
  7. Prev/Next in the full screen epic view walks the epics of an outcome, then shows the next outcome before its epics
  8. Outcome rows show the count of priority epics (no BTL pill); BTL untags an epic from its GUS planned release and ABL tags it again; the Suggestions inbox opens, and Dismiss hides an item
Exits non-zero on the first failure."""
import json, os, re, socket, subprocess, sys, tempfile, threading, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0)); return s.getsockname()[1]

def check(ok, what):
    print(('PASS ' if ok else 'FAIL ') + what)
    if not ok: raise SystemExit(1)

with tempfile.TemporaryDirectory() as tmp:
    data = Path(tmp) / 'd.json'
    data.write_text(subprocess.check_output(['node', '-e', 'process.stdout.write(JSON.stringify(require("./scripts/fixture").seed()))'], cwd=ROOT).decode())
    port = free_port(); base = f'http://127.0.0.1:{port}'
    srv = subprocess.Popen(['node', 'server.js', '--fixture'], cwd=ROOT, env={**os.environ, 'PORT': str(port), 'CFS_FIXTURE_FILE': str(data)}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        srv.stdout.readline()
        threading.Thread(target=lambda: [None for _ in srv.stdout], daemon=True).start()   # keep draining so a chatty server never blocks
        with sync_playwright() as p:
            browser = p.chromium.launch(); errors = []; sent = []; gus = {}; refuse = set(); pulls = []; groles = {}; grel = {}; gdoc = {}; hold = []; payloads = []; commits = []; gws = {}; gst = {}; gpar = {}; parq = []
            page = browser.new_context(viewport={'width': 1500, 'height': 900}).new_page()
            page.on('pageerror', lambda e: errors.append(str(e)))
            def route(r):
                d = json.loads(r.request.post_data or '{}'); a = d.get('action')
                if a in ('plan-sync-epics', 'plan-sync-workstreams') and hold: r.abort(); return   # GUS unreachable
                if a in ('plan-sync-epics', 'plan-sync-workstreams'):
                    items = d.get('epics') or d.get('items') or []; sent.append((time.time(), a, [x.get('gusId') for x in items])); payloads.extend((a, x) for x in items)
                    r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': {'results': [({'gusId': x['gusId'], 'ok': False, 'err': 'FIELD_CUSTOM_VALIDATION_EXCEPTION: refused by MUST test'} if x['gusId'] in refuse else {'gusId': x['gusId'], 'ok': True}) for x in items]}}))
                elif a == 'plan-commit' and d.get('confirm') is False and commits is not None:   # Save to GUS review: one BTL epic still in a GUS release (review r111)
                    commits.append(d.get('only') or [])
                    item = {'delta': ['Below the line (BTL): removed from planned release Team 268 in GUS'], 'epicId': 'ex2', 'name': 'Epic 2', 'project': 'M1: Baseline', 'release': '', 'priority': 0, 'effort': 0, 'action': 'update', 'untag': True, 'problems': [], 'warnings': [], 'line': 'BTL', 'status': '', 'theme': '', 'gusId': 'a3QEE00000EPX002AA'}
                    r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': {'preview': {'items': [item] if 'ex2' in (d.get('only') or ['ex2']) else [], 'blockers': [], 'counts': {}}}}))
                elif a == 'plan-child-parents':   # r115.29: read-only parent lookup when the Child items switch turns on
                    parq.append(d.get('ids') or []); r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': {'parents': {k: v for k, v in gpar.items() if k in (d.get('ids') or [])}}}))
                elif a == 'plan-gus-epics': r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': {'epics': []}}))
                elif a == 'plan-refresh-epics' and gus:
                    pulls.append(time.time())
                    eps = [{'id': i, 'name': n, 'projectId': '', 'releaseId': grel.get(i, ''), 'releaseName': 'Team 268' if grel.get(i) else '', 'leadId': '', 'roles': groles.get(i, {}), 'priority': None, 'smartGoal': '', 'descriptionHtml': '', 'gf': {}, **({'docUrl': gdoc[i]} if i in gdoc else {})} for i, n in gus.items() if i in (d.get('ids') or [])]
                    r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': {'epics': eps, 'projects': [], 'projectsError': '', 'foreignProjects': [], 'workstreams': gws, 'stories': gst, 'wsOk': False, 'storiesOk': False}}))
                else: r.continue_()
            page.route('**/*handler*', route)
            page.route('https://avatars.slack-edge.com/**', lambda r: r.abort())   # hermetic: a slow Slack image host must not hold up page load (seen 10 Dec 2026)

            page.goto(base + '/#/plan'); page.wait_for_timeout(1500); page.evaluate("Hub.go('plan')")
            page.wait_for_selector('.pl-grid', timeout=15000)
            check(not errors, 'Hub and planner load with no page errors')
            # user, 14 Dec 2026: opening and closing Engineer bandwidth left the plan table shorter (a refit while the panel was open kept its height)
            page.set_viewport_size({'width': 1500, 'height': 1500}); page.evaluate("dispatchEvent(new Event('resize'))"); page.wait_for_timeout(500)
            gh = "Math.round(document.querySelector('.pl-grid-wrap').getBoundingClientRect().height)"; h0 = page.evaluate(gh)
            page.click('[data-fold="eng"]'); page.wait_for_timeout(400); page.evaluate("dispatchEvent(new Event('resize'))"); page.wait_for_timeout(400); h1 = page.evaluate(gh)
            page.click('[data-fold="eng"]'); page.wait_for_timeout(500); h2 = page.evaluate(gh)
            page.evaluate("dispatchEvent(new Event('resize'))"); page.wait_for_timeout(500); h3 = page.evaluate(gh)   # the full height a plain refit gives (the first fit runs before the content below the table has loaded)
            check(h1 < h2 and abs(h2 - h3) <= 2, f'closing Engineer bandwidth gives the plan table its full height back (open {h1} -> closed {h2}, full {h3})')
            page.set_viewport_size({'width': 1500, 'height': 900}); page.evaluate("dispatchEvent(new Event('resize'))"); page.wait_for_timeout(400)
            check(page.evaluate("(()=>{const w=document.querySelector('.pl-grid-wrap');return !w||(parseFloat(getComputedStyle(w,'::after').height)||0)<2&&(parseFloat(getComputedStyle(w).paddingBottom)||0)<2})()"), 'no empty space after the last grid row')

            page.evaluate("""async()=>{const t=Hub.team.Id,g=await Hub.call('plan-get',{teamId:t}),pl=g.plan;if(!pl.projects.length)pl.projects=[{id:'p1',name:'M1: Baseline'}];const pid=pl.projects[0].id;pl.extraEng=[{id:'005EE00000ENG01AAA',name:'Test Engineer'}];
              pl.epics=[1,2,3].map(i=>({id:'ex'+i,gusId:'a3QEE00000EPX00'+i+'AA',projectId:pid,name:'Epic '+i,line:'ABL',...(i===3?{releaseId:'a2REE00000REL268AA',releaseName:'Team 268'}:{}),outcome:i<3?'Outcome A':'Outcome B',
                workstreams:[{id:'wx'+i,gusId:'a07EE00000WSX00'+i+'A',name:'WS '+i,days:2,gb:{name:'WS '+i,assigneeId:'',days:2}}].concat(i===1?[{id:'wy1',name:'WS 1b',days:1}]:[]).concat(i===3?[{id:'ws3s',storyId:'a07EE00000STY03AA',wi:true,name:'GUS story edited ++',days:1,gf:{bname:'GUS story',bdays:'1',bowner:'',bstatus:''}}]:[]).concat(i===2?[{id:'wz2',gusId:'a07EE00000WSZ002A',name:'From GUS no baseline',days:1},{id:'wz3',gusId:'a07EE00000WSW03AA',name:'From GUS no baseline 2',days:1}]:[])}));
              await Hub.call('plan-save',{teamId:t,plan:pl,revision:g.revision});}""")
            page.reload(); page.wait_for_timeout(1500); page.evaluate("Hub.go('plan')"); page.wait_for_selector('.pl-grid'); page.wait_for_timeout(1500)
            # Team picker: hovering a short form shows the full team name, and search matches the full name (user, 8 Dec 2026).
            tt = page.evaluate("""()=>{const s=document.getElementById('hub-team'),b=s&&s.nextElementSibling&&s.nextElementSibling.querySelector('.cs-btn');if(!b)return null;b.click();const r=[...document.querySelectorAll('.cs.open li[data-i]')].map(l=>[l.querySelector('.cs-t').firstChild.textContent,l.dataset.tooltip||l.title||'']);b.click();return r;}""")
            check(bool(tt) and all(f for s_,f in tt if s_ in ('MQ','MAPS')) and dict(tt).get('MQ')=='Message Queue', f'Team picker shows the full team name on hover ({tt})')
            # Workstream column search shows only the matching workstreams, even in a folded epic (user, 8 Dec 2026).
            page.evaluate("document.querySelectorAll('.pl-grid tbody tr.pl-g-proj [aria-expanded=false]').forEach(b=>b.click())"); page.wait_for_timeout(600)
            page.fill('.pl-cf[data-cf="ws"]', 'ws 1b'); page.wait_for_timeout(900)
            wsr = page.evaluate("[...document.querySelectorAll('.pl-grid tbody td.c-ws[data-w]')].map(t=>t.dataset.w)")
            check(wsr == ['wy1'], f'Workstream search lists only the matching workstream ({wsr})')
            # Workstreams show a fixed "WS:" label and work items their plain title; "WS:" in the Workstream search lists workstreams only, "WI:" work items only (user, 10 Dec 2026, r115.22).
            page.click('[data-cf-clear]'); page.wait_for_timeout(900)
            page.evaluate("document.querySelectorAll('.pl-caret[aria-expanded=false]').forEach(b=>b.click())"); page.wait_for_timeout(400)
            def wsearch(v):
                page.fill('.pl-cf[data-cf="ws"]', v); page.wait_for_timeout(900)
                return page.evaluate("[...document.querySelectorAll('.pl-grid tbody td.c-ws[data-w]')].map(t=>t.dataset.w+(t.querySelector('.pl-wsk')?'+WS':''))")
            s_ws, s_wi, s_wi2 = wsearch('WS:'), wsearch('WI:'), wsearch('wi: gus story')
            lab = [('wx1+WS' in s_ws), ('ws3s+WS' in s_wi)]; s_ws = [x.replace('+WS', '') for x in s_ws]
            check(lab == [True, False] and 'wx1' in s_ws and 'ws3s' not in s_ws and s_wi == ['ws3s'] and s_wi2 == ['ws3s'], f'"WS:" labels workstreams only; "WS:" / "WI:" in the Workstream search filter by kind ({lab} / {s_ws} / {s_wi} / {s_wi2})')
            # every work item row pulled from GUS shows a WI: chip, every workstream a WS: chip, each with its own hover text (user, 10 Dec 2026, r115.25)
            kc = []
            for v in ('WI:', 'WS:'):
                page.fill('.pl-cf[data-cf="ws"]', v); page.wait_for_timeout(900)
                kc += page.evaluate("""()=>[...document.querySelectorAll('.pl-grid .pl-wsw:not(.pl-kidw)')].map(n=>{const i=n.querySelector('input[data-f=name]'),k=n.querySelector('.pl-wsk,.pl-wik');if(i&&i.value==='Planned in GUS')return null;return [i&&/^Work item/.test(i.getAttribute('aria-label')||'')?'WI':'WS',k?k.textContent:'',k?(k.title||k.dataset.tooltip||'').slice(0,4):'']}).filter(Boolean)""")
            check(kc and any(r[0]=='WI' for r in kc) and all(r[1]==r[0]+':' and r[2]==r[0]+': ' for r in kc), f'work items show WI:, workstreams WS:, each chip explains itself on hover ({kc})')
            page.click('[data-cf-clear]'); page.wait_for_timeout(900)
            page.evaluate("document.querySelectorAll('.pl-caret[aria-expanded=false]').forEach(b=>b.click())"); page.wait_for_timeout(400)
            # ABL epic rows are mint, BTL epic rows amber; switching the line recolours the row at once (r110)
            def line_bg(v):
                page.locator(f'tr[data-e="ex3"]:not([data-wr]) [data-line="{v}"]').first.click(); page.wait_for_timeout(400); page.mouse.move(2, 2); page.wait_for_timeout(150)
                return page.evaluate("getComputedStyle(document.querySelector('tr[data-e=\"ex3\"]:not([data-wr]) td.c-name')).backgroundColor")
            was = 'BTL' if 'btl' in page.evaluate("document.querySelector('tr[data-e=\"ex3\"]:not([data-wr])').className") else 'ABL'
            b1, a1 = line_bg('BTL'), line_bg('ABL'); b2 = line_bg('BTL')
            if was == 'ABL': line_bg('ABL')
            # Flipping ATL/BTL keeps the grid where it was (user, 10 Dec 2026: in the full-tab planner the grid scrolls inside .pl-grid-wrap and jumped to the top).
            page.add_style_tag(content='body.mustshort .pl-grid-wrap{height:90px!important;max-height:90px!important;overflow:auto!important}')
            pos = lambda: page.evaluate("(()=>{const w=document.querySelector('.pl-grid-wrap');return [Math.round(scrollY),w?Math.round(w.scrollTop):-1];})()")
            def flip_at(v):
                page.evaluate("(()=>{const w=document.querySelector('.pl-grid-wrap');document.body.classList.add('mustshort');w.scrollTop=40;w.dispatchEvent(new Event('scroll'));})()"); page.wait_for_timeout(500)
                b = pos(); page.evaluate(f"(()=>{{const b=document.querySelector('tr[data-e=\"ex3\"]:not([data-wr]) [data-line=\"{v}\"]');b.click();}})()"); page.wait_for_timeout(600)
                return b, pos()
            cur = 'BTL' if 'btl' in page.evaluate("document.querySelector('tr[data-e=\"ex3\"]:not([data-wr])').className") else 'ABL'
            other = 'BTL' if cur == 'ABL' else 'ABL'
            f1, f2 = flip_at(other), flip_at(cur)
            page.evaluate("document.body.classList.remove('mustshort')"); page.wait_for_timeout(300)
            check(f1[0][1] > 0 and f1[0] == f1[1] and f2[0] == f2[1], f'flipping ATL/BTL keeps the grid scroll position ({f1} / {f2})')
            check(b1 == b2 == 'rgb(253, 243, 225)' and a1 == 'rgb(227, 244, 238)', f'BTL epic row is amber, ABL is green, and it follows the switch ({b1} / {a1} / {b2})')
            # BTL takes the epic out of its planned release in GUS; ABL again puts it back (the dashboard keeps the release) (r111)
            def settle():   # the colour checks above toggle quickly; let their GUS sync finish so the snapshot matches the row
                last = -1
                for _ in range(60):
                    page.wait_for_timeout(250)
                    if len(payloads) == last and page.evaluate("!document.querySelector('#pl-commit[aria-busy]')"): return
                    last = len(payloads)
            def rel_sent(v):
                n = len(payloads); page.locator(f'tr[data-e="ex3"]:not([data-wr]) [data-line="{v}"]').first.click()
                for _ in range(40):
                    page.wait_for_timeout(150)
                    got = [x for a, x in payloads[n:] if a == 'plan-sync-epics' and x.get('gusId') == 'a3QEE00000EPX003AA' and 'releaseId' in x]
                    if got: return got[-1]['releaseId']
                return None
            settle()
            if 'btl' in page.evaluate("document.querySelector('tr[data-e=\"ex3\"]:not([data-wr])').className"): rel_sent('ABL'); settle()
            r_btl = rel_sent('BTL'); settle(); r_abl = rel_sent('ABL'); settle()
            check(r_btl == '' and r_abl == 'a2REE00000REL268AA', f'BTL untags the epic from its GUS planned release and ABL tags it again ({r_btl!r} / {r_abl!r})')
            # Every grouped view starts collapsed the first time it is shown (r110)
            page.evaluate("""()=>{document.activeElement&&document.activeElement.blur();const s=document.querySelector('select[data-v="group"]');s.value='outcome';s.dispatchEvent(new Event('change',{bubbles:true}));}"""); page.wait_for_timeout(500)
            gr = page.evaluate("[document.querySelectorAll('.pl-grid tr.pl-g-pri').length, document.querySelectorAll('.pl-grid tbody tr[data-e]').length]")
            check(gr[0] >= 2 and gr[1] == 0, f'Group by Outcome starts collapsed ({gr[0]} groups, {gr[1]} epic rows shown)')
            # Outcome rows: no BTL days pill; the count of priority (ABL) epics instead (r111)
            pills = page.evaluate("[...document.querySelectorAll('.pl-grid tr.pl-g-out .pl-gsum')].map(g=>[g.querySelectorAll('i.btl').length,(g.querySelector('i.pri')||{}).textContent||''])")
            check(pills and all(b == 0 and t.endswith(' priority') for b, t in pills), f'outcome rows show the priority epic count and no BTL pill ({pills[:3]})')
            # Collapse all folds every group again after the user opened them (review r110)
            page.evaluate("document.querySelectorAll('.pl-grid .pl-caret[aria-expanded=false]').forEach(b=>b.click())"); page.wait_for_timeout(400)
            opened = page.evaluate("document.querySelectorAll('.pl-grid tbody tr[data-e]').length")
            # Outcome view epic rows: the action icons sit on their own line below the title, never over it, even when the Workstream column is wide (r112)
            wsw0 = page.evaluate("document.querySelector('.pl-grid-wrap').style.getPropertyValue('--wsw')")
            for wsw in ('0px', '900px'):
                page.evaluate(f"document.querySelector('.pl-grid-wrap').style.setProperty('--wsw','{wsw}')"); page.wait_for_timeout(150)
                ic = page.evaluate("""(()=>[...document.querySelectorAll('.pl-grid tr[data-e]:not([data-wr]) .pl-nmw:has(>.pl-brk)')].map(n=>{const t=n.querySelector(':scope>.pl-goalin,:scope>input[data-f=name]').getBoundingClientRect();
                  const b=[...n.querySelectorAll('.pl-acts button')].filter(x=>x.getBoundingClientRect().width>4).map(x=>x.getBoundingClientRect());return b.length>0&&b.every(x=>x.top>=t.bottom-0.5)&&b.slice(1).every((x,i)=>x.left-b[i].right<=8)}))()""")
                check(ic and all(ic), f'outcome view: epic icons sit below the title with small gaps, Workstream column {wsw} ({ic})')
            # the technical document icon is one of those icons, on the same line as +WS, never on a line of its own (user, 10 Dec 2026, r115.24)
            dl = page.evaluate("""(()=>[...document.querySelectorAll('.pl-grid tr[data-e]:not([data-wr]) .pl-nmw:has(>.pl-brk)')].map(n=>{const d=n.querySelector('.pl-doc'),s=n.querySelector('.pl-acts .pl-sg'),a=n.querySelector('.pl-addws');
              if(!d||!s||!a)return 'missing';const t=x=>x.getBoundingClientRect(),m=x=>t(x).top+t(x).height/2;return !!d.closest('.pl-acts')&&Math.abs(m(d)-m(s))<4&&Math.abs(m(a)-m(s))<4}))()""")
            check(dl and all(x is True for x in dl), f'outcome view: the document icon sits in the icon line with +WS ({dl})')
            page.evaluate("v=>document.querySelector('.pl-grid-wrap').style.setProperty('--wsw',v)", wsw0)
            # the outcome title and its GUS link never run over the next column, also when the user moved a column between Epic Name and Workstream (user, 10 Dec 2026, r115.26)
            ovl_js = """(()=>[...document.querySelectorAll('.pl-grid tr[data-e]:not([data-wr]):not([data-kid])')].filter(tr=>tr.querySelector('.pl-nmw:has(>.pl-brk)')).map(tr=>{const r=x=>x?x.getBoundingClientRect().right:0,t=tr.querySelector('.pl-nmw>.pl-goalin,.pl-nmw>input[data-f=name]'),o=tr.querySelector('.pl-og1'),
              nx=[...tr.children].find(td=>!/\\bc-(name|ws|project)\\b/.test(td.className));return nx?Math.round(Math.max(r(t),r(o))-nx.getBoundingClientRect().left):null}).filter(x=>x!==null))()"""
            def col_move(k, d):
                page.evaluate("document.querySelector('[data-cols-toggle]').click()"); page.wait_for_timeout(250)
                page.evaluate(f"document.querySelector('[data-colmv=\"{k}\"][data-d=\"{d}\"]').click()"); page.wait_for_timeout(250)
                page.evaluate("document.querySelector('[data-cols-done]').click()"); page.wait_for_timeout(500)
            wsw_js = "(()=>{const w=document.querySelector('.pl-grid-wrap'),c=[...document.querySelectorAll('.pl-grid tr[data-e]>td.c-name+td.c-ws')].find(x=>x.colSpan===1);return [w.style.getPropertyValue('--wsw'),(c?Math.round(c.getBoundingClientRect().width):0)+'px']})()"
            ov0 = page.evaluate(ovl_js); w0 = page.evaluate(wsw_js); col_move('theme', -1); ov1 = page.evaluate(ovl_js); w1 = page.evaluate(wsw_js)
            hd = page.evaluate("[...document.querySelectorAll('.pl-grid thead th')].slice(0,3).map(t=>t.className)")
            col_move('theme', 1); w2 = page.evaluate(wsw_js)
            check(ov0 and ov1 and max(ov0 + ov1) <= 1 and 'c-theme' in hd[1], f'outcome view: the title and GUS link stay left of the next column, Theme before Workstream too ({hd}; overrun {max(ov0 + ov1 or [0])}px)')
            check(w0[0] == w0[1] != '0px' and w1 == ['0px', '0px'] and w2 == w0, f'outcome view: the title widens by the Workstream cell next to it only, re-measured after a column move ({w0} {w1} {w2})')
            page.evaluate("document.querySelector('[data-fold-all=\"1\"]').click()"); page.wait_for_timeout(400)
            after = page.evaluate("document.querySelectorAll('.pl-grid tbody tr[data-e]').length")
            check(opened > 0 and after == 0, f'Collapse all folds the outcome groups again ({opened} -> {after} epic rows)')
            page.evaluate("""()=>{const s=document.querySelector('select[data-v="group"]');s.value='project';s.dispatchEvent(new Event('change',{bubbles:true}));}"""); page.wait_for_timeout(400)
            page.evaluate("document.querySelectorAll('.pl-caret[aria-expanded=false]').forEach(b=>b.click())"); page.wait_for_timeout(400)

            page.wait_for_timeout(1200)  # let the line-switch saves settle
            sent.clear(); t0 = time.time()
            page.evaluate("""()=>{const i=document.querySelector('tr[data-e="ex1"] [data-f="name"]');i.focus();i.value='Renamed by MUST test';i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));i.blur();}""")
            for _ in range(20):
                page.wait_for_timeout(100)
                if any(a == 'plan-sync-epics' and 'a3QEE00000EPX001AA' in ids for _, a, ids in sent): break
            hit = [t for t, a, ids in sent if a == 'plan-sync-epics' and 'a3QEE00000EPX001AA' in ids]
            check(bool(hit) and hit[0] - t0 <= 2.0, f'epic edit sent to GUS within 2 s ({round(hit[0]-t0,2) if hit else "never"} s)')
            saved = page.evaluate("async()=>(await Hub.call('plan-get',{teamId:Hub.team.Id})).plan.epics.find(e=>e.id==='ex1').name")
            check(saved == 'Renamed by MUST test', 'epic edit saved in ReleaseIQ')

            # A save to GUS that never went out (GUS unreachable, then the tab reloads) is sent right after the reload, not lost or left for minutes.
            hold.append(1)
            page.evaluate("""()=>{const i=document.querySelector('tr[data-e="ex2"] [data-f="name"]');i.focus();i.value='Held then reloaded';i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));i.blur();}""")
            for _ in range(40):
                page.wait_for_timeout(100)
                if page.evaluate("async()=>(await Hub.call('plan-get',{teamId:Hub.team.Id})).plan.epics.find(e=>e.id==='ex2').name") == 'Held then reloaded': break
            page.reload(); hold.clear(); sent.clear(); t0 = time.time(); page.wait_for_timeout(1500); page.evaluate("Hub.go('plan')"); page.wait_for_selector('.pl-grid')
            for _ in range(80):
                page.wait_for_timeout(100)
                if any(a == 'plan-sync-epics' and 'a3QEE00000EPX002AA' in ids for _, a, ids in sent): break
            hit = [t for t, a, ids in sent if a == 'plan-sync-epics' and 'a3QEE00000EPX002AA' in ids]
            check(bool(hit) and hit[0] - t0 <= 10.0, f'an unsent GUS save is sent after the tab reloads ({round(hit[0]-t0,2) if hit else "never"} s)')
            page.evaluate("document.querySelectorAll('.pl-caret[aria-expanded=false]').forEach(b=>b.click())"); page.wait_for_timeout(400)

            # A GUS-linked workstream with no GUS baseline (added by Pull from GUS) that is renamed on the dashboard is sent to GUS, and its row is not green until GUS took it (user, 8 Dec 2026).
            for _ in range(8):
                if not page.evaluate("(()=>{const b=document.querySelector('.pl-grid .pl-caret[aria-expanded=false], .pl-grid tr.pl-g-proj [aria-expanded=false]');if(b)b.click();return !!b;})()"): break
                page.wait_for_timeout(250)
            n0 = len(payloads)
            page.evaluate("""()=>{const i=document.querySelector('td[data-w="wz2"] [data-f="name"], tr[data-wr="wz2"] [data-f="name"]');i.focus();i.value='Renamed no-baseline WS <>';i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));i.blur();}""")
            got = None
            for _ in range(60):
                page.wait_for_timeout(100)
                got = next((x for a_, x in payloads[n0:] if a_ == 'plan-sync-workstreams' and x.get('gusId') == 'a07EE00000WSZ002A'), None)
                if got: break
            check(bool(got) and got.get('name') == 'Renamed no-baseline WS <>' and 'days' not in got and 'assigneeId' not in got, f'a renamed workstream with no GUS baseline is sent to GUS (name only) ({got})')
            gbz = page.evaluate("async()=>{for(let k=0;k<30;k++){const p=(await Hub.call('plan-get',{teamId:Hub.team.Id})).plan,w=p.epics.find(e=>e.id==='ex2').workstreams.find(w=>w.id==='wz2');if(w.gb&&w.gb.name===w.name)return w.gb;await new Promise(r=>setTimeout(r,200));}return null}")
            check(bool(gbz) and gbz.get('name') == 'Renamed no-baseline WS <>', f'after GUS accepts it, its baseline is the sent name ({gbz})')
            # An owner picked in the engineers picker on a linked workstream with no baseline is sent to GUS too (owner only).
            n0 = len(payloads)
            picked = page.evaluate("""async()=>{const b=document.querySelector('td[data-w="wz3"] [data-ms="engIds"] .pl-msb');if(!b)return null;b.click();await new Promise(r=>setTimeout(r,300));const pop=document.querySelector('.pl-mspop'),i=pop&&pop.querySelector('input[type=checkbox]:not(:checked)');if(!i)return null;i.checked=true;pop.querySelector('[data-ok]').click();return i.value;}""")
            got = None
            for _ in range(60):
                page.wait_for_timeout(100)
                got = next((x for a_, x in payloads[n0:] if a_ == 'plan-sync-workstreams' and x.get('gusId') == 'a07EE00000WSW03AA'), None)
                if got: break
            check(bool(picked) and bool(got) and bool(got.get('assigneeId')) and 'name' not in got and 'days' not in got, f'an owner picked on a workstream with no GUS baseline is sent to GUS (owner only) ({picked}, {got})')
            # Every saved workstream name shows in its input after drawing (r115.12 review: a blank value would let a person overwrite the GUS title).
            shown = page.evaluate("""()=>['wx1','ws3s'].map(id=>{const i=document.querySelector('td[data-w="'+id+'"] [data-f="name"], tr[data-wr="'+id+'"] [data-f="name"]');return i?i.value:null;})""")
            check(shown == ['WS 1', 'GUS story edited ++'], f'saved workstream names show in their inputs ({shown})')
            # A workstream pulled from GUS (story link, no planner story) whose name was already edited and saved on the dashboard is sent to that GUS story (user, 8 Dec 2026).
            got = None
            for _ in range(60):
                page.wait_for_timeout(100)
                got = next((x for a_, x in payloads if a_ == 'plan-sync-workstreams' and x.get('gusId') == 'a07EE00000STY03AA'), None)
                if got: break
            check(bool(got) and got.get('name') == 'GUS story edited ++' and 'days' not in got, f'an edited workstream pulled from GUS is saved to its GUS story ({got})')
            n0 = len(payloads)
            page.evaluate("""()=>{const i=document.querySelector('td[data-w="ws3s"] [data-f="days"], tr[data-wr="ws3s"] [data-f="days"]');i.focus();i.value='3';i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));i.blur();}""")
            got = None
            for _ in range(60):
                page.wait_for_timeout(100)
                got = next((x for a_, x in payloads[n0:] if a_ == 'plan-sync-workstreams' and x.get('gusId') == 'a07EE00000STY03AA'), None)
                if got: break
            check(bool(got) and got.get('days') == 3 and 'name' not in got, f'a days edit on a workstream pulled from GUS is saved to its GUS story ({got})')
            # Epic technical document (user, 8 Dec 2026): red doc with a cross when missing, before + WS; paste the link, it turns green, opens the link, and is sent to GUS.
            n0 = len(payloads)
            red = page.evaluate("(()=>{const b=document.querySelector('tr[data-e=\"ex1\"] button.pl-doc.no[data-doc]');return !!b&&!!b.nextElementSibling&&b.nextElementSibling.matches('.pl-addws');})()")
            page.click('tr[data-e="ex1"] button.pl-doc.no[data-doc]'); page.fill('.pl-docpop input', 'https://docs.google.com/document/d/MUSTdoc/edit'); page.click('.pl-docpop [data-ok]')
            page.wait_for_selector('tr[data-e="ex1"] a.pl-doc.ok', timeout=5000)
            href = page.get_attribute('tr[data-e="ex1"] a.pl-doc.ok', 'href'); tgt = page.get_attribute('tr[data-e="ex1"] a.pl-doc.ok', 'target')
            got = None
            for _ in range(60):
                page.wait_for_timeout(100)
                got = next((x for a_, x in payloads[n0:] if a_ == 'plan-sync-epics' and x.get('gusId') == 'a3QEE00000EPX001AA' and 'doc' in x), None)
                if got: break
            check(red and href == 'https://docs.google.com/document/d/MUSTdoc/edit' and tgt == '_blank' and bool(got) and got.get('doc') == href, f'missing doc shows red before + WS; the pasted link turns green, opens in a new tab and is sent to GUS ({red}, {href}, {got})')
            # Engineer bandwidth: "Remove from Plan" chip next to the name removes the engineer from the chart and from Leaves & on-call, and the plan is saved (user, 8 Dec 2026).
            eng = '005EE00000ENG01AAA'
            vis = lambda: page.evaluate(f"(()=>{{const b=document.querySelector('[data-eng-rmc=\"{eng}\"]');return !!b&&b.getClientRects().length>0;}})()")
            if not vis(): page.evaluate("(()=>{const b=document.querySelector('[data-fold=\"eng\"]');if(b&&b.getAttribute('aria-expanded')!=='true')b.click();})()")
            page.wait_for_selector(f'[data-eng-rmc="{eng}"]', timeout=5000)
            chip = page.evaluate(f"(()=>{{const b=document.querySelector('[data-eng-rmc=\"{eng}\"]');return !!b&&b.textContent.trim()==='Remove from Plan'&&!!b.closest('.pl-eng-n');}})()")
            page.click(f'[data-eng-rmc="{eng}"]'); page.wait_for_timeout(300)
            page.click('.hub-confirm [data-hc="1"]')
            gone = False
            for _ in range(60):
                page.wait_for_timeout(100)
                gone = page.evaluate(f"""async()=>{{const g=await Hub.call('plan-get',{{teamId:Hub.team.Id}});return !document.querySelector('[data-eng-rmc="{eng}"]')&&!(g.plan.extraEng||[]).some(x=>x.id==='{eng}')&&!g.plan.people['{eng}'];}}""")
                if gone: break
            page.click('#pl-leaves'); page.wait_for_selector('.pl-leaves', timeout=5000)
            inLeaves = page.evaluate(f"!!document.querySelector('.pl-leaves-r[data-id=\"{eng}\"]')")
            page.keyboard.press('Escape'); page.evaluate("document.querySelector('.pl-modal [data-close]')&&document.querySelector('.pl-modal [data-close]').click()")
            check(chip and gone and not inLeaves, f'Remove from Plan next to an engineer removes them from the bandwidth chart and Leaves & on-call, and the plan is saved ({chip}, {gone}, {inLeaves})')
            refuse.add('a3QEE00000EPX002AA')
            page.evaluate("""()=>{const i=document.querySelector('tr[data-e="ex2"] [data-f="name"]');i.focus();i.value='Refused once';i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));i.blur();}""")
            page.wait_for_selector('tr[data-e="ex2"]:not([data-wr]) .pl-rst.bad + .pl-rst-retry', timeout=8000)
            check(True, 'a change GUS refused shows a red mark with Retry')
            refuse.clear(); sent.clear(); page.click('tr[data-e="ex2"]:not([data-wr]) .pl-rst-retry')
            page.wait_for_selector('tr[data-e="ex2"]:not([data-wr]) .pl-rst.ok', timeout=8000)
            an = page.evaluate("(()=>{const i=document.querySelector('tr[data-e=\"ex2\"]:not([data-wr]) .pl-rst.ok.fx');const r=matchMedia('(prefers-reduced-motion: reduce)').matches;return {pop:getComputedStyle(i).animationName,burst:getComputedStyle(i,'::after').animationName,row:getComputedStyle(i.closest('td')).animationName,r}})()")
            check(an['r'] or (an['pop'] == 'plrsPop' and an['burst'] == 'plrsBurst' and an['row'] == 'plrsRow'), f'a change landing in GUS pops the green check with a sparkle burst and glows its row ({an})')
            check(any('a3QEE00000EPX002AA' in ids for _, a, ids in sent) and page.locator('tr[data-e="ex2"]:not([data-wr]) .pl-rst-retry').count() == 0, 'Retry sends it to GUS again and clears the red mark')
            def pull():
                page.click('#pl-refresh-gus'); page.get_by_role('button', name='Continue').click()
                page.wait_for_selector('.pl-modal-wide [data-close]', timeout=15000); page.wait_for_timeout(300)
                return page.inner_text('.pl-modal-wide')
            gus.update({'a3QEE00000EPX001AA': 'Renamed by MUST test', 'a3QEE00000EPX002AA': 'Epic 2', 'a3QEE00000EPX003AA': 'Epic 3'})
            pull(); page.click('.pl-modal-wide [data-close]'); page.wait_for_timeout(300)   # first pull: GUS matches, baselines recorded
            gus['a3QEE00000EPX003AA'] = 'Renamed in GUS'
            groles['a3QEE00000EPX003AA'] = {'qa': {'id': '005EE00000QAX01AAA', 'name': 'QA From GUS'}}   # role keys contain '_' (role_qa)
            t = pull()
            check('Renamed in GUS' in t and 'QA From GUS' in t, 'Pull from GUS offers an edit made in GUS (name and role)')
            page.click('.pl-modal-wide [data-close]'); page.wait_for_timeout(300)
            check('Renamed in GUS' in pull(), 'the GUS edit is offered again after Cancel (not silently dropped)')
            page.click('.pl-modal-wide [data-close]'); page.wait_for_timeout(300)
            # Automatic pull (team setting) must respect the choice made in the dialog: the cancelled GUS value is not applied in the background.
            def autopull():
                n0 = len(pulls); page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
                for _ in range(60):
                    page.wait_for_timeout(500)
                    if len(pulls) > n0: break
                page.wait_for_timeout(2500); return len(pulls) > n0
            setcad = lambda v: page.evaluate("v=>{const s=document.querySelector('select[data-cad=\"pull\"]');if(!s)return false;s.value=String(v);s.dispatchEvent(new Event('change',{bubbles:true}));return true;}", v)
            # GUS still shows the generic team user as a workstream's owner while the dashboard (with a baseline) names a real engineer (r115.11 review)
            gws['a3QEE00000EPX001AA'] = []; gws['a3QEE00000EPX003AA'] = []; gws['a3QEE00000EPX002AA'] = [{'gusId': 'a07EE00000WSW03AA', 'name': 'From GUS no baseline 2', 'days': 1, 'assigneeId': '005EE00000TEAMU1AA', 'assigneeName': 'CFS Team User'}]
            check(setcad(5), 'automatic pull can be switched on'); page.wait_for_timeout(1500)
            ran = autopull()
            auto3 = page.evaluate("async()=>{const e=(await Hub.call('plan-get',{teamId:Hub.team.Id})).plan.epics.find(e=>e.id==='ex3');return [e.name,JSON.stringify((e.roles||{}).qa||null)];}")
            check(ran and auto3[0] == 'Epic 3' and 'QAX01' not in auto3[1], f'automatic pull after Cancel keeps the dashboard name and role (ran={ran}, {auto3})')
            own3 = page.evaluate("async()=>{const p=(await Hub.call('plan-get',{teamId:Hub.team.Id})).plan;let w=null;p.epics.forEach(e=>e.workstreams.forEach(x=>{if(x.id==='wz3'||x.gusId==='a07EE00000WSW03AA')w=x;}));return w?[w.engId||'',w.engName||'',w.id]:['gone',JSON.stringify(p.epics.map(e=>[e.id,e.workstreams.map(x=>x.id)]))];}")
            check(ran and own3[0] == '005EE00000ENG01AAA', f'the automatic pull never puts a GUS team user over the real dashboard owner (ran={ran}, {own3})')
            setcad(0); page.wait_for_timeout(800)
            check('Renamed in GUS' in pull(), 'the manual Pull still offers it after the automatic pull')
            row = page.locator('.pl-modal-wide tbody tr', has_text='CFS Team User')
            check(row.count() >= 1 and row.first.locator('[data-rd][value="push"]').is_checked(), f'Pull from GUS defaults a team-user owner in GUS to Dashboard -> GUS ({row.count()})')
            gws.clear(); page.click('.pl-modal-wide [data-close]'); page.wait_for_timeout(300); pull()
            page.click('[data-rapply]'); page.wait_for_timeout(2500)
            saved3 = page.evaluate("async()=>(await Hub.call('plan-get',{teamId:Hub.team.Id})).plan.epics.find(e=>e.id==='ex3').name")
            check(saved3 == 'Renamed in GUS', f'applied GUS edit is saved to ReleaseIQ ({saved3})')
            # Pull from GUS: a BTL epic GUS still has in a planned release is offered, and by default it is taken out of the release (r111)
            page.evaluate("document.querySelectorAll('.nd-overlay [data-close]').forEach(b=>b.click())"); page.wait_for_timeout(400)
            page.evaluate("document.querySelectorAll('.pl-caret[aria-expanded=false]').forEach(b=>b.click())"); page.wait_for_timeout(400)
            page.locator('tr[data-e="ex2"]:not([data-wr]) [data-line="BTL"]').first.click(); page.wait_for_timeout(1500)
            gus.update({'a3QEE00000EPX003AA': 'Renamed in GUS'}); grel['a3QEE00000EPX002AA'] = 'a2REE00000REL268AA'
            t = pull(); row = page.locator('.pl-modal-wide tbody tr', has_text='BTL epic still in it in GUS')
            check(row.count() == 1 and row.locator('[data-rd][value="push"]').is_checked(), 'Pull from GUS offers a BTL epic still in a GUS release, set to remove it from the release by default')
            page.click('.pl-modal-wide [data-close]'); page.wait_for_timeout(300); grel.clear()
            page.locator('tr[data-e="ex2"]:not([data-wr]) [data-line="ABL"]').first.click(); page.wait_for_timeout(1500)
            # Every story on the epic is a plan row (user, 10 Dec 2026, r115.22): a "WS:" story is a workstream, any other a work item; Pull never removes a row for its kind, and a new work item on the epic is offered as new.
            gst['a3QEE00000EPX003AA'] = [{'gusId': 'a07EE00000STY03AA', 'no': 'W-3', 'ws': True, 'name': 'GUS story', 'status': 'New', 'assigneeId': '', 'assigneeName': '', 'days': 1},
                                         {'gusId': 'a07EE00000STY04AA', 'no': 'W-4', 'ws': False, 'name': 'Engineer bug fix', 'status': 'New', 'assigneeId': '', 'assigneeName': '', 'days': 2}]
            t = pull(); row = page.locator('.pl-modal-wide tbody tr', has_text='New work item (GUS story)')
            ok_new = row.count() >= 1 and all('Engineer bug fix' in row.nth(i).inner_text() and row.nth(i).locator('[data-rc]').is_checked() for i in range(row.count())) and 'not a workstream' not in t   # the fixture's fake epic ids share 15 characters, so each epic sees the stories
            page.click('.pl-modal-wide [data-close]'); page.wait_for_timeout(600); gst.clear()
            kind = 'ws3s+WS' in wsearch('WS: gus story'); page.click('[data-cf-clear]'); page.wait_for_timeout(900)
            check(ok_new and kind is True, f'Pull from GUS offers other work items on the epic as new work items (never removes them), and a row follows its GUS kind (now "WS:") ({row.count()}, {kind})')
            # A story linked under a workstream in GUS (a child item) is hidden: its row leaves the grid but stays in the saved plan, a new child story is never offered,
            # and the row comes back when GUS unlinks it (user, 10 Dec 2026, r115.23).
            def sub_ids(): return page.evaluate("""async()=>{const g=await Hub.call('plan-get',{teamId:Hub.team.Id});const e=g.plan.epics.find(x=>x.id==='ex3');return [(e.workstreams||[]).map(w=>w.id),(e.subs||[]).map(w=>w.id)]}""")
            w_before = sub_ids()[0]
            gst['a3QEE00000EPX003AA'] = [{'gusId': 'a07EE00000STY03AA', 'no': 'W-3', 'ws': False, 'child': True, 'name': 'GUS story', 'status': 'New', 'assigneeId': '', 'assigneeName': '', 'days': 1},
                                         {'gusId': 'a07EE00000STY05AA', 'no': 'W-5', 'ws': False, 'child': True, 'name': 'Child task of a workstream', 'status': 'New', 'assigneeId': '', 'assigneeName': '', 'days': 2}]
            t = pull(); page.click('.pl-modal-wide [data-close]'); page.wait_for_timeout(2500)
            shown = page.locator('.pl-grid tbody td.c-ws[data-w="ws3s"]').count(); w_s = sub_ids()
            check(shown == 0 and 'ws3s' in w_s[1] and 'ws3s' not in w_s[0] and 'Child task of a workstream' not in t, f'a child story in GUS is hidden from the grid, kept in the saved plan and never offered as new ({shown}, {w_s})')
            # View > Show Workstream Childitems lists the hidden row read-only, in its own place, and is not counted (user, 10 Dec 2026, r115.24)
            parq.clear(); page.evaluate("document.querySelector('[data-kids]').click()"); page.wait_for_timeout(700)
            q0 = parq[:]
            kid = page.evaluate("""()=>{const r=[...document.querySelectorAll('.pl-grid tbody tr[data-e="ex3"]')];const k=r.find(x=>x.dataset.kid==='ws3s');return k?{i:r.indexOf(k),n:k.querySelectorAll('input,select,[data-w],[draggable]').length,lbl:!!k.querySelector('.pl-kidk'),txt:k.innerText}:null}""")
            exp = 1 + w_before.index('ws3s')
            # workstream, work item and child rows: one font (Salesforce Sans) and one size; the WS: and Child chips are Salesforce Sans too (r115.24)
            fnt = page.evaluate("""()=>{const c=x=>x&&getComputedStyle(x),q=s=>[...document.querySelectorAll(s)];const names=q('.pl-grid .pl-wsw input[data-f=name]').concat(q('.pl-grid .pl-kidn'));
              const chips=q('.pl-grid .pl-wsk').concat(q('.pl-grid .pl-wik'),q('.pl-grid .pl-kidk'));return {sizes:[...new Set(names.map(x=>c(x).fontSize+' '+c(x).fontStyle))],fams:[...new Set(names.concat(chips).map(x=>c(x).fontFamily.split(',')[0]))],n:names.length,k:chips.length}}""")
            check(fnt['n'] > 1 and fnt['k'] > 0 and len(fnt['sizes']) == 1 and fnt['fams'] == ['"Salesforce Sans"'], f'workstream, work item and child rows share one font and size, chips in Salesforce Sans ({fnt})')
            page.evaluate("document.querySelector('[data-kids]').click()"); page.wait_for_timeout(700)
            off = page.locator('.pl-grid tbody tr.pl-kid').count()
            check(q0 == [['a07EE00000STY03']] and kid is not None and kid['n'] == 0 and kid['lbl'] and kid['i'] == exp and off == 0 and sub_ids()[1] == ['ws3s'], f'Show Workstream Childitems lists the hidden child read-only in its own place and hides it again when off ({kid}, expected row {exp}, off {off}, GUS parent lookup {q0})')
            # r115.27 (user, 10 Dec 2026): a child linked to a workstream in GUS is listed under that workstream behind its + (only while the Child items switch is on),
            # and the switch sits in the toolbar just before the Edit menu (r115.28; before Full screen in r115.27), outside the View menu.
            # r115.29 (user, 10 Dec 2026): child items show under their workstream without waiting for a Pull: switching Child items on reads the parent from GUS (read-only).
            gpar['a07EE00000STY03'] = 'a07EE00000WSX00'; parq.clear()
            page.evaluate("document.querySelector('[data-kids]').click()"); page.wait_for_timeout(1200)
            lk = {'q': parq[:1], 'btn': page.locator('tr[data-e="ex3"][data-wr="wx3"] [data-kid-open]').count(), 'kid': page.locator('.pl-grid tbody tr.pl-kid').count()}
            check(lk['q'] == [['a07EE00000STY03']] and lk['btn'] == 1 and lk['kid'] == 0, f'switching Child items on reads the GUS parent and puts the + on that workstream, no Pull needed ({lk})')
            gpar.clear(); page.evaluate("document.querySelector('[data-kids]').click()"); page.wait_for_timeout(700)   # off again; the Pull below must still save the parent
            gst['a3QEE00000EPX003AA'] = [{**gst['a3QEE00000EPX003AA'][0], 'parent': 'a07EE00000WSX003A'}]
            pull(); page.click('.pl-modal-wide [data-close]'); page.wait_for_timeout(2500)
            sw = page.evaluate("""()=>{const i=document.querySelector('[data-kids]'),l=i&&i.closest('.pl-sw'),n=l&&l.nextElementSibling;return {sw:!!l&&i.getAttribute('role')==='switch',menu:!!(i&&i.closest('.tbm-m,.tbm-menu,[role=menu]')),fs:!!(n&&/^\\s*Edit/.test(n.textContent||''))}}""")
            pb0 = page.locator('tr[data-e="ex3"] [data-kid-open]').count()
            page.evaluate("document.querySelector('[data-kids]').click()"); page.wait_for_timeout(700)
            st = lambda: page.evaluate("""()=>{const r=[...document.querySelectorAll('.pl-grid tbody tr[data-e="ex3"]')],b=document.querySelector('tr[data-e="ex3"][data-wr="wx3"] [data-kid-open]');return {kid:r.findIndex(x=>x.dataset.kid==='ws3s'),par:r.findIndex(x=>x.dataset.wr==='wx3'),btn:b?b.textContent+'|'+b.getAttribute('aria-expanded'):null}}""")
            s1 = st(); page.locator('tr[data-e="ex3"][data-wr="wx3"] [data-kid-open]').click(); page.wait_for_timeout(700)
            s2 = st(); page.locator('tr[data-e="ex3"][data-wr="wx3"] [data-kid-open]').click(); page.wait_for_timeout(700)
            s3 = st(); page.evaluate("document.querySelector('[data-kids]').click()"); page.wait_for_timeout(700)
            pb1 = page.locator('tr[data-e="ex3"] [data-kid-open]').count()
            check(sw == {'sw': True, 'menu': False, 'fs': True} and pb0 == 0 and pb1 == 0 and s1['kid'] == -1 and s1['btn'] == '+|false' and s2['kid'] == s2['par'] + 1 and s2['btn'] == '−|true' and s3['kid'] == -1,
                  f'the Child items switch sits before the Edit menu; with it on, + on a workstream lists its GUS child items right under it, and - hides them ({sw}, {pb0}/{pb1}, {s1}, {s2}, {s3})')
            par = page.evaluate("async()=>((await Hub.call('plan-get',{teamId:Hub.team.Id})).plan.epics.find(e=>e.id==='ex3').subs||[]).map(x=>x.parent||'')")
            check(par == ['a07EE00000WSX00'], f'Pull saves the workstream a child item sits under in GUS ({par})')
            gst['a3QEE00000EPX003AA'] = [{**gst['a3QEE00000EPX003AA'][0], 'child': False}]
            pull(); page.click('.pl-modal-wide [data-close]'); page.wait_for_timeout(2500); gst.clear()
            w_s = sub_ids(); shown = page.locator('.pl-grid tbody td.c-ws[data-w="ws3s"]').count()
            check(shown == 1 and w_s[0] == w_before and not w_s[1], f'a hidden row comes back to its own place when GUS unlinks the story from its parent ({shown}, {w_s}, was {w_before})')
            # A document link added on the dashboard and later removed from the epic in GUS is reported in Pull from GUS; the dashboard link is kept until a person decides (user, 8 Dec 2026).
            doc1 = 'https://docs.google.com/document/d/MUSTdoc/edit'
            gdoc['a3QEE00000EPX001AA'] = doc1; pull(); page.click('.pl-modal-wide [data-close]'); page.wait_for_timeout(300)   # GUS agrees with the dashboard link
            gdoc['a3QEE00000EPX001AA'] = ''; t = pull(); row = page.locator('.pl-modal-wide tbody tr', has_text='Technical document link removed in GUS')
            gone_ok = row.count() == 1 and row.locator('[data-rd][value="push"]').count() == 1
            page.click('.pl-modal-wide [data-close]'); page.wait_for_timeout(300); gdoc.clear()
            kept = page.get_attribute('tr[data-e="ex1"] a.pl-doc.ok', 'href') if page.locator('tr[data-e="ex1"] a.pl-doc.ok').count() else None
            check(gone_ok and kept == doc1, f'a document link removed in GUS is reported in Pull from GUS and the dashboard link is kept until a person decides ({row.count()}, {kept})')
            # The saved link can be edited or removed: the pencil after the green icon opens the link dialog with Remove link; removing clears it in GUS.
            n0 = len(payloads)
            page.hover('tr[data-e="ex1"] .pl-docw'); page.click('tr[data-e="ex1"] .pl-doc-ed[data-doc]'); page.wait_for_selector('.pl-docpop [data-rm]', timeout=5000)
            val = page.input_value('.pl-docpop input'); page.click('.pl-docpop [data-rm]')
            page.wait_for_selector('tr[data-e="ex1"] button.pl-doc.no[data-doc]', timeout=5000)
            got = None
            for _ in range(60):
                page.wait_for_timeout(100)
                got = next((x for a_, x in payloads[n0:] if a_ == 'plan-sync-epics' and x.get('gusId') == 'a3QEE00000EPX001AA' and 'doc' in x), None)
                if got: break
            check(val == doc1 and bool(got) and got.get('doc') == '', f'a saved document link can be edited or removed from the dashboard, and removing it clears it in GUS ({val}, {got})')
            gus.clear()

            # Reorder: drag Epic 2 above Epic 1 (same project) and WS 1b above WS 1, as a user would with the grips.
            def drag(src, dst, after=False):
                page.evaluate("""([s,d,after])=>{const a=document.querySelector(s),b=document.querySelector(d);if(!a||!b)throw new Error('drag: missing '+(!a?s:d)+' | rows: '+[...document.querySelectorAll('.pl-grid tbody tr[data-e]')].map(t=>t.dataset.e+'/'+(t.dataset.wr||'')).join(' '));const r=b.getBoundingClientRect(),dt=new DataTransfer(),y=after?r.bottom-2:r.top+2;
                  a.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:dt}));b.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt,clientY:y}));
                  b.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt,clientY:y}));a.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer:dt}));}""", [src, dst, after])
                page.wait_for_timeout(600)
            drag('[data-egrip="ex2"]', 'tr[data-e="ex1"]')
            def expand():
                for _ in range(8):
                    if not page.evaluate("(()=>{const b=document.querySelector('.pl-grid .pl-caret[aria-expanded=false]');if(b)b.click();return !!b;})()"): break
                    page.wait_for_timeout(250)
            expand()
            drag('[data-w="wy1"] [data-grip]', 'tr[data-e="ex1"][data-wr="wx1"]')
            page.wait_for_timeout(2500)
            order = lambda: page.evaluate("async()=>{const p=(await Hub.call('plan-get',{teamId:Hub.team.Id})).plan;return [p.epics.map(e=>e.id).join(','),p.epics.find(e=>e.id==='ex1').workstreams.map(w=>w.id).join(',')];}")
            gridOrder = lambda: page.evaluate("[[...new Set([...document.querySelectorAll('.pl-grid tbody tr[data-e]')].map(t=>t.dataset.e))].join(','),[...new Set([...document.querySelectorAll('.pl-grid tbody tr[data-e=\"ex1\"][data-wr]')].map(t=>t.dataset.wr))].join(',')]")
            want = ['ex2,ex1,ex3', 'wy1,wx1']
            check(order() == want, f'reordered epics and workstreams are saved in that order ({order()})')
            page.reload(); page.wait_for_timeout(1500); page.evaluate("Hub.go('plan')"); page.wait_for_selector('.pl-grid'); page.wait_for_timeout(1500)
            expand()
            check(gridOrder() == want, f'the order is the same after a reload ({gridOrder()})')

            page.click('[data-tab="rps"]'); page.wait_for_timeout(300); page.click('[data-rv="epics"]'); page.wait_for_timeout(300)
            page.evaluate("""()=>{const s=document.querySelector('select[data-rf="group"]');s.value='outcome';s.dispatchEvent(new Event('change',{bubbles:true}));}"""); page.wait_for_timeout(300)
            page.click('details.pl-epv-grp >> nth=0 >> summary'); page.click('details.pl-epv-grp >> nth=0 >> details.pl-epv-e >> nth=1 >> summary'); page.wait_for_timeout(200)
            opened = lambda: page.evaluate("[...document.querySelectorAll('#pl-rps details[data-ok]')].filter(d=>d.open).map(d=>d.dataset.ok).sort().join(' ')")
            before = opened()
            page.evaluate("""async()=>{await Hub.call('plan-edit',{teamId:Hub.team.Id,edit:{id:'edmust'+Date.now(),cid:'teammate',ops:[{o:'ef',e:'ex2',k:'name',v:'Teammate rename'}]}});}""")
            for _ in range(15):
                page.wait_for_timeout(1000)
                if 'Teammate rename' in page.inner_text('#pl-rps'): break
            check('Teammate rename' in page.inner_text('#pl-rps'), "teammate's edit arrives in an open planner")
            check(before.count(' ') >= 1 and opened() == before, f'expanded group and epic stay open after a redraw ({before})')
            check(order() == want, f"the order is kept after a teammate's edit ({order()})")
            rv = page.evaluate("(()=>{const t=document.querySelector('#pl-rps').innerText;return [t.indexOf('Teammate rename'),t.indexOf('Renamed by MUST test')];})()")
            check(0 <= rv[0] < rv[1], f'Epic review ranks epics in the order the user set ({rv})')
            # Prev/Next in the full screen epic view: outcome overview first, then its epics, then the next outcome.
            page.evaluate("""()=>{const b=document.querySelector('[data-rps="e:ex1"]');if(!b)throw new Error('no epic opener');b.click();}"""); page.wait_for_selector('.pl-onav', timeout=5000)
            titles = []
            def step(sel):
                page.click('.pl-onav ' + sel); page.wait_for_timeout(250); titles.append(page.inner_text('#pl-mt'))
            titles.append(page.inner_text('#pl-mt'))
            for _ in range(4):
                if page.locator('.pl-onav [data-onav]:not([disabled]) >> text=/Next/').count() == 0: break
                step('button:last-child')
            check('Renamed in GUS' in titles and any(t.startswith('Outcome: Outcome B') for t in titles) and titles.index(next(t for t in titles if t.startswith('Outcome: Outcome B'))) < titles.index('Renamed in GUS'), f'Next walks epics in the outcome, then shows the next outcome before its epics ({titles})')
            page.keyboard.press('ArrowLeft'); page.wait_for_timeout(250)
            check(page.inner_text('#pl-mt').startswith('Outcome: Outcome B'), 'ArrowLeft goes back to the previous view')
            page.click('.pl-modal [data-close]'); page.wait_for_timeout(200)
            # Suggestions inbox opens with its evidence-first list (or the empty state) and closes cleanly (r111)
            page.click('#pl-inbox'); page.wait_for_selector('.pl-modal.pl-inbx .pl-sg-it, .pl-modal.pl-inbx .pl-sg-empty', timeout=15000)
            t = page.inner_text('.pl-modal.pl-inbx')
            check(page.inner_text('#pl-mt') == 'Suggestions' and 'Nothing changes until you approve it' in t, 'the Suggestions inbox opens and says nothing changes until a person approves')
            shape = page.evaluate("(()=>{const m=document.querySelector('.pl-modal.pl-inbx'),c=getComputedStyle(m),r=m.getBoundingClientRect();return [parseFloat(c.borderTopLeftRadius)||0,Math.round(r.width)]})()")
            check(shape[0] <= 16 and shape[1] >= 500, f'the Suggestions inbox is a normal dialog, not a round icon button shape (radius, width {shape})')
            sc = page.evaluate("(()=>{const b=document.querySelector('.pl-modal.pl-inbx #pl-mb');const t0=b.scrollTop;b.scrollTop=b.scrollHeight;const last=[...b.querySelectorAll('.pl-sg-it')].pop();if(!last)return [false,false,false,'no items'];const r=last.getBoundingClientRect(),br=b.getBoundingClientRect();const out=[b.scrollHeight>b.clientHeight,b.scrollTop>t0,r.bottom<=br.bottom+1,getComputedStyle(b).overflowY];b.scrollTop=0;return out})()")
            check(sc[0] and sc[1] and sc[2] and sc[3] in ('auto', 'scroll'), f'the Suggestions list scrolls inside the dialog down to the last item ({sc})')
            n0 = page.locator('.pl-modal.pl-inbx .pl-sg-l:not(.pl-sg-hid) .pl-sg-it').count()
            gt = page.evaluate("(()=>{for(const li of document.querySelectorAll('.pl-modal.pl-inbx .pl-sg-l:not(.pl-sg-hid) .pl-sg-it')){const b=li.querySelector('[data-sg-do=\"goto\"]'),c=li.querySelector('.pl-sg-chip');if(b&&c&&c.textContent==='ws-no-engineer')return b.dataset.sgKey;}return null})()")
            check(bool(gt), 'the fixture lists a ws-no-engineer suggestion with Go to row (needed by the Go to row checks)')
            if n0:
                dsel = '.pl-modal.pl-inbx .pl-sg-l:not(.pl-sg-hid) .pl-sg-it:not(:has([data-sg-do="owner"])):not(:has([data-sg-do="goto"])) [data-sg-do="dismiss"]'
                if page.locator(dsel).count() == 0: dsel = f'.pl-modal.pl-inbx .pl-sg-l:not(.pl-sg-hid) .pl-sg-it:not(:has([data-sg-do="owner"])):not([data-sg-item="{gt}"]) [data-sg-do="dismiss"]'
                dk = page.locator(dsel).first.get_attribute('data-sg-key')
                # The dialog stays open and is not repainted: a marker in the body survives, the card swipes out, then leaves (r113)
                page.evaluate("(()=>{const m=document.createElement('i');m.id='sg-keep';m.hidden=true;document.querySelector('.pl-modal.pl-inbx #pl-mb').appendChild(m);})()")
                page.locator(dsel).first.click()
                page.wait_for_selector(f'.pl-modal.pl-inbx [data-sg-item="{dk}"].pl-sg-out', timeout=10000)
                swipe = page.evaluate("k=>{const li=document.querySelector(`.pl-modal.pl-inbx [data-sg-item=\"${k}\"]`);return li?getComputedStyle(li).transform:''}", dk)
                page.wait_for_function("k=>!document.querySelector(`.pl-modal.pl-inbx .pl-sg-l:not(.pl-sg-hid) [data-sg-item=\"${k}\"]`)", arg=dk, timeout=10000); page.wait_for_timeout(200)
                st = page.evaluate("(()=>{const m=document.querySelector('.pl-modal.pl-inbx');return [!!m,!!document.querySelector('#sg-keep'),!(m&&/Checking the plan/.test(m.textContent)),m?m.querySelectorAll('.pl-sg-l:not(.pl-sg-hid) .pl-sg-it').length:-1,(m&&m.querySelector('[data-sg-do=\"hidden\"]')||{}).textContent||'']})()")
                check(swipe not in ('', 'none') and all(st[:3]) and st[3] == n0 - 1 and 'dismissed and done' in st[4], f'Dismiss swipes the card out and removes it in place: the dialog stays open, no reload or repaint ({swipe}; {st}; {n0} before)')
            ow = page.locator('.pl-modal.pl-inbx [data-sg-do="owner"]')
            if ow.count():
                ok_ = ow.first.get_attribute('data-sg-key'); ow.first.click()
                page.wait_for_selector(f'.pl-modal.pl-inbx [data-sg-item="{ok_}"] .pl-sg-st-ok', timeout=15000)
                tick = page.evaluate("k=>{const li=document.querySelector(`.pl-modal.pl-inbx [data-sg-item=\"${k}\"]`);return [!!li.querySelector('.pl-sg-tick'),li.querySelector('.pl-sg-st').textContent,!li.querySelector('[data-sg-do=\"owner\"]')]}", ok_)
                page.wait_for_function("k=>!document.querySelector(`.pl-modal.pl-inbx .pl-sg-l:not(.pl-sg-hid) [data-sg-item=\"${k}\"]`)", arg=ok_, timeout=15000)
                check(tick[0] and tick[1].startswith('Done:') and tick[2] and page.locator('.pl-modal.pl-inbx').count() == 1, f'Approve shows a tick and Done on the card, hides its buttons, then the card leaves the list with the dialog still open ({tick})')
            else:
                print('  note: the fixture has no owner suggestion; approve flow not exercised here')
            # Go to row: from a collapsed project, the row opens, is highlighted and the field the suggestion is about gets the cursor (r113)
            if gt:
                page.click('.pl-modal [data-close]'); page.wait_for_timeout(200)
                for _ in range(40):
                    if not page.evaluate("(()=>{const b=document.querySelector('[data-fold-row^=\"p:\"][aria-expanded=\"true\"]');if(b)b.click();return !!b})()"): break
                    page.wait_for_timeout(120)
                page.click('#pl-inbox'); page.wait_for_selector('.pl-modal.pl-inbx .pl-sg-it', timeout=15000)
                page.click(f'.pl-modal.pl-inbx [data-sg-do="goto"][data-sg-key="{gt}"]'); page.wait_for_timeout(500)
                g = page.evaluate("(()=>{const a=document.activeElement,tr=document.querySelector('tr.pl-goto');return [!document.querySelector('.pl-modal'),!!tr,!!(a&&a.closest&&a.closest('td.c-engs')),!!(tr&&a&&tr.contains(a)),!!document.querySelector('td.pl-goto-cell')]})()")
                check(all(g), f'Go to row opens the collapsed project, highlights the workstream row and puts the cursor in its Engineers field ({g})')
                # Grouped by outcome with every group collapsed: Go to row opens the outcome group (and its project) too
                g0 = page.evaluate("""()=>{const s=document.querySelector('select[data-v="group"]'),v=s.value;s.value='outcome';s.dispatchEvent(new Event('change',{bubbles:true}));return v;}"""); page.wait_for_timeout(500)
                for _ in range(40):
                    if not page.evaluate("(()=>{const b=document.querySelector('.pl-grid .pl-caret[aria-expanded=true]');if(b)b.click();return !!b})()"): break
                    page.wait_for_timeout(120)
                shut = page.evaluate("document.querySelectorAll('.pl-grid tbody tr[data-e]').length")
                page.click('#pl-inbox'); page.wait_for_selector('.pl-modal.pl-inbx .pl-sg-it', timeout=15000)
                page.click(f'.pl-modal.pl-inbx [data-sg-do="goto"][data-sg-key="{gt}"]'); page.wait_for_timeout(500)
                g = page.evaluate("(()=>{const a=document.activeElement,tr=document.querySelector('tr.pl-goto');return [!!tr,!!(a&&a.closest&&a.closest('td.c-engs')),!!(tr&&tr.getBoundingClientRect().height>0)]})()")
                check(shut == 0 and all(g), f'Grouped by outcome, Go to row expands the collapsed outcome and highlights the row with the cursor in the field ({shut} rows before; {g})')
                page.evaluate("v=>{const s=document.querySelector('select[data-v=\"group\"]');s.value=v;s.dispatchEvent(new Event('change',{bubbles:true}));}", g0); page.wait_for_timeout(400)
                page.keyboard.press('Escape'); page.click('#pl-inbox'); page.wait_for_selector('.pl-modal.pl-inbx .pl-sg-it, .pl-modal.pl-inbx .pl-sg-empty', timeout=15000)
            page.click('.pl-modal [data-close]'); page.wait_for_timeout(200)
            # Save to GUS review lists a BTL epic GUS still has in a release (untag item) without crashing; the preview asks for linked BTL epics too (review r111)
            page.evaluate("document.querySelector('tr[data-e=\"ex2\"]:not([data-wr]) [data-line=\"BTL\"]').click()"); page.wait_for_timeout(600)
            commits.clear(); page.click('#pl-commit')
            page.wait_for_function("(()=>{const m=document.querySelector('.nd-modal.pl-cm');return m&&!m.querySelector('.hub-loading')})()", timeout=20000); page.wait_for_timeout(300)
            t = page.evaluate("document.querySelector('.nd-modal.pl-cm').textContent")
            check(any('ex2' in o for o in commits) and 'removed from planned release' in t and not errors, f'Save to GUS review shows the BTL untag item and asks for linked BTL epics ({commits[:1]}; errors {errors[:1]})')
            page.click('.pl-modal [data-close]'); page.wait_for_timeout(200)
            page.evaluate("document.querySelector('tr[data-e=\"ex2\"]:not([data-wr]) [data-line=\"ABL\"]').click()"); page.wait_for_timeout(400)
            # About deck (r115.16): 7 slides, slide 7 loads the Journey slide with generic role characters, Present fills the screen
            page.evaluate("Hub.go('about')"); page.wait_for_selector('.abd', timeout=10000)
            check(page.locator('.abd-dot').count() == 7, 'About deck has 7 slides')
            bk = page.evaluate("(()=>{const b=document.getElementById('pl-back'),o=document.querySelector('.topbar-right .tm-open');return !!b&&b.getClientRects().length>0&&!!o&&o.getBoundingClientRect().right<=b.getBoundingClientRect().left})()")
            check(bk, 'Back to Team Hub shows on the About page, after Onboard Team')
            # r115.19: Others groups Tests, Trust Champion, Bugs and Hourglass in a flyout before About
            rl = page.evaluate("(()=>{const r=document.querySelector('.rail'),ids=[...r.querySelectorAll(':scope > .rail-button')].map(b=>b.dataset.page||b.id);return {ids,inRail:['tests','rotations','bugs','hourglass'].filter(k=>r.querySelector('[data-page='+k+']'))}})()")
            check(not rl['inRail'] and rl['ids'][-2:] == ['rail-others', 'about'], 'side rail: Others sits just before About and holds the 4 less used pages %s' % rl)
            page.mouse.move(5, 300); page.wait_for_timeout(600); page.hover('#rail-others'); page.wait_for_selector('#rail-fly:not([hidden])', timeout=3000)
            fl = page.evaluate("(()=>{const f=document.getElementById('rail-fly'),r=f.getBoundingClientRect(),o=document.getElementById('rail-others');return {n:f.querySelectorAll('[data-page]').length,txt:f.innerText.replace(/\\s+/g,' ').trim(),left:r.left>=document.querySelector('.rail').getBoundingClientRect().right-1,exp:o.getAttribute('aria-expanded')}})()")
            check(fl['n'] == 4 and fl['left'] and fl['exp'] == 'true' and all(w in fl['txt'] for w in ('Tests', 'Trust Champion', 'Bugs', 'Hourglass')), 'hovering Others shows Tests, Trust Champion, Bugs and Hourglass beside the rail %s' % fl)
            page.click('#rail-others'); page.wait_for_timeout(150)
            check(page.is_visible('#rail-fly'), 'hover then click on Others keeps the menu open')
            page.hover('#rail-fly [data-page="bugs"]'); page.wait_for_timeout(400)
            check(page.is_visible('#rail-fly'), 'moving from Others into the flyout keeps it open')
            page.click('#rail-fly [data-page="bugs"]'); page.wait_for_function("Hub.current==='bugs'", timeout=5000); page.wait_for_timeout(100)
            check(page.evaluate("document.getElementById('rail-fly').hidden && document.getElementById('rail-others').classList.contains('active')"), 'picking Bugs opens it, closes the flyout and marks Others active')
            page.focus('#rail-others'); page.keyboard.press('Enter'); page.wait_for_timeout(100)
            k1 = page.evaluate("document.activeElement && document.activeElement.dataset.page"); page.keyboard.press('ArrowDown'); k2 = page.evaluate("document.activeElement.dataset.page")
            page.keyboard.press('Escape'); page.wait_for_timeout(100)
            check(k1 == 'tests' and k2 == 'rotations' and page.evaluate("document.getElementById('rail-fly').hidden && document.activeElement.id==='rail-others'"), 'keyboard: Enter opens Others at Tests, arrows move, Esc closes back to Others (%s, %s)' % (k1, k2))
            page.mouse.move(900, 500); page.wait_for_timeout(700)
            page.evaluate("Hub.go('home')"); page.wait_for_timeout(400)
            hb = page.evaluate("(()=>{const b=document.getElementById('pl-back'),o=document.querySelector('.topbar-right .tm-open');return !!b&&b.getClientRects().length>0&&b.dataset.gen==='hub'&&b.getAttribute('href')==='/'&&b.target==='_top'&&/^Back to Hub$/.test(b.textContent.trim())&&!!o&&o.getBoundingClientRect().right<=b.getBoundingClientRect().left&&document.querySelectorAll('#pl-back').length===1})()")
            check(hb, 'Team Hub shows Back to Hub (GUS Apps home) after Onboard Team')
            page.evaluate("Hub.go('about')"); page.wait_for_selector('.abd', timeout=10000)
            check(page.evaluate("(()=>{const b=document.getElementById('pl-back');return !!b&&b.dataset.gen==='1'&&/Back to Team Hub/.test(b.textContent)&&document.querySelectorAll('#pl-back').length===1})()"), 'leaving Team Hub swaps it back to Back to Team Hub')
            page.click('.abd-dot[data-abd-go="6"]'); page.wait_for_function("(()=>{const f=document.querySelector('.abd-lu-f');try{return f&&f.getAttribute('src')&&f.contentDocument&&f.contentDocument.querySelector('#roles .role')}catch(_){return false}})()", timeout=15000)
            jt = page.evaluate("(()=>{const f=document.querySelector('.abd-lu-f'),dd=f.contentDocument;return {roles:dd.querySelectorAll('#roles .role').length,txt:dd.body.innerText,vis:!f.closest('.abd-p').hidden}})()")
            check(jt['vis'] and jt['roles'] == 4 and not re.search(r'(?i)mario|peach|luigi|\btoad\b', jt['txt']), f"slide 7 shows the Journey with 4 generic roles ({jt['roles']})")
            page.click('[data-abd-fs]'); page.wait_for_timeout(400)
            page.click('.abd-dot[data-abd-go="2"]'); page.wait_for_timeout(300)
            check(page.evaluate("[...document.querySelectorAll('.abd-p')].filter(p=>p.getClientRects().length).map(p=>p.dataset.p)") == ['2'], 'in Present only the current slide shows (no empty slide 7 frame under slide 3)')
            page.click('.abd-dot[data-abd-go="6"]'); page.wait_for_function("(()=>{const f=document.querySelector('.abd-lu-f');try{return f.contentDocument.querySelector('#roles .role')}catch(_){return false}})()", timeout=15000)
            check(page.evaluate("document.querySelector('.abd').classList.contains('abd-fs')&&document.querySelector('[data-abd-fs]').getAttribute('aria-pressed')==='true'"), 'Present puts the About deck in full screen')
            page.frame_locator('.abd-lu-f').locator('body').press('ArrowLeft'); page.wait_for_timeout(400)
            check(page.evaluate("document.querySelector('.abd-n').textContent.trim()") == '6 / 7' and page.evaluate("!document.querySelector('.abd-lu-f').getAttribute('src')"), 'an arrow key inside slide 7 moves to slide 6 and unloads the Journey')
            page.keyboard.press('Escape'); page.wait_for_timeout(300)
            check(not page.evaluate("document.querySelector('.abd').classList.contains('abd-fs')"), 'Esc ends the presentation')
            check(not errors, 'no page errors during the flow' + ('' if not errors else ': ' + errors[0][:200]))
            browser.close()
    finally:
        srv.kill()
